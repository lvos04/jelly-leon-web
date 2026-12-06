"""Browserproef voor de afspeelplugin `jellyLeon/playback` (S-G4-22; B03-065 webdeel 2, B03-067, JLT-41).

Aangeroepen door `web_smoke.py --afspelen afwezig|mock` (simulator, géén echte apparaten). Een zelfgemaakte testfilm
(H.264 + AAC in mp4, 60 s, gemaakt met de ffmpeg uit de serverimage) staat in een eigen bibliotheek "Films".

  mock     alleen modus fork. De browser laadt de plugin via een aangepaste `config.json` en beantwoordt E1 (advies),
           E3 (uitkomsten), E4 (feedback) en E5 (uitleg) zelf; dat is alleen lokaal en gaat nooit naar een server.
           Direct Play van de testfilm blijft hangen (de browser houdt het streamverzoek open). Gemeten wordt de hele
           terugval: van het hangende streamverzoek tot beeld via de volgende methode (E3 `ok` met `fallback_from`),
           over `--terugval-runs` pogingen per layout; `n` en `p95` (nearest rank) staan in het rapport. Een ontbrekende
           meting telt als mislukt (V-005). Verder: melding (W3) met "Details" en "Dit klopt niet" (E4-body zonder titel
           of bestandsnaam, e), OSD-label (W1), blok "Jelly Leon" in Playback Info (W2), geen terugval en geen label bij
           pauzeren en spoelen tijdens Direct Play (d), en module uit (E1 404): geen verzoek naar E3/E4/E5 (a).
  afwezig  stock-webclient of fork zonder plugin in `config.json`: de film speelt, en er gaat geen enkel verzoek naar
           `/media/v1/playback/`, zonder label en zonder melding (a).
"""

from __future__ import annotations

import json
import math
import os
import re
import time
import urllib.parse
from pathlib import Path
from typing import Any

import web_smoke

FILM_RELATIVE = Path("Jelly Leon Terugvalfilm (2026)") / "Jelly Leon Terugvalfilm (2026).mp4"
FILM_SECONDS = 60
PLUGIN_SPEC = "jellyLeon/playback/plugin"
CONFIG_GLOB = "**/web/config.json*"
PLAYBACK_API = "/media/v1/playback/"
PLAYBACK_GLOB = "**/media/v1/playback/**"
# Direct Play / Direct Stream van een video: /Videos/<id>/stream(.ext)?…; omzetten gaat via master.m3u8.
DIRECT_STREAM_RE = re.compile(r"/Videos/[^/?]+/stream(?:\.[A-Za-z0-9]+)?(?:\?|$)", re.IGNORECASE)
FALLBACK_LIMIT_MS = 12000
FALLBACK_WAIT_S = 40
TOAST_TEXT = "Direct afspelen lukte niet op dit apparaat. Jelly Leon zet het nu om en onthoudt dit voor dit soort bestanden."
LABEL = ".jlPlaybackQuality"
TOAST = ".jlFallbackToast"
VIDEO = "video.htmlvideoplayer"
# W1 "Omgezet: 1080p H.264 (software)": codec van het doel uit de upstream-TranscodingUrl (Chromium: eerste keuze AV1).
EXPECTED_LABEL = re.compile(r"^Omgezet: 1080p (H\.264|HEVC|AV1|VP9) \(software\)$")
FEEDBACK_KEYS = {"play_session_id", "aspect", "verdict"}


# ------------------------------------------------------------------------------------------ pure hulpfuncties

def p95(values: list[float]) -> float | None:
    """95e percentiel volgens nearest rank (geen interpolatie); `None` bij geen metingen (V-005)."""
    if not values:
        return None
    ordered = sorted(values)
    return ordered[max(0, math.ceil(0.95 * len(ordered)) - 1)]


def timing_check(samples_ms: list[float], expected_n: int, limit_ms: float = FALLBACK_LIMIT_MS) -> tuple[bool, str]:
    """Alle `expected_n` pogingen gemeten en p95 ≤ grens. Nul of te weinig metingen is mislukt, nooit 'weggelaten'."""
    value = p95(samples_ms)
    ok = expected_n > 0 and len(samples_ms) == expected_n and value is not None and value <= limit_ms
    shown = "geen" if value is None else f"{value:.0f} ms"
    worst = f", max {max(samples_ms):.0f} ms" if samples_ms else ""
    return ok, f"n={len(samples_ms)} van {expected_n}, p95 {shown}{worst} (grens {limit_ms:.0f} ms)"


def patch_config(raw: bytes) -> bytes:
    """`config.json` met de afspeelplugin erbij (zoals de generator van de image het later doet)."""
    data = json.loads(raw.decode("utf-8"))
    plugins = data.setdefault("plugins", [])
    if PLUGIN_SPEC not in plugins:
        plugins.append(PLUGIN_SPEC)
    return json.dumps(data).encode("utf-8")


def is_direct_stream(url: str) -> bool:
    return bool(DIRECT_STREAM_RE.search(urllib.parse.urlsplit(url).path + "?"))


def feedback_check(body: object, play_session_id: str | None, forbidden: list[str]) -> tuple[bool, str]:
    """E4 bevat precies sessie, aspect en oordeel; geen titel, bestandsnaam of pad (negatief e)."""
    if not isinstance(body, dict):
        return False, f"geen JSON-object: {body!r}"[:200]
    text = json.dumps(body, ensure_ascii=False).lower()
    leaks = [word for word in forbidden if word and word.lower() in text]
    ok = set(body) == FEEDBACK_KEYS and body.get("play_session_id") == play_session_id and not leaks
    return ok, f"velden {sorted(body)}; sessie klopt {body.get('play_session_id') == play_session_id}; gelekt {leaks or 'niets'}"


def explain_payload(play_session_id: str) -> dict:
    """E5-antwoord voor de mock: omgezet in software na een terugval uit Direct Play."""
    return {
        "play_session_id": play_session_id, "method": "Transcode", "role": "jelly_leon_web",
        "reasons": ["DirectPlayError"], "reasons_nl": ["Direct afspelen lukte niet op dit apparaat."],
        "applied_rules": [], "rules_nl": [], "outcome": "ok", "fallback_from": "DirectPlay",
        "combination": {"container": "mp4", "video_codec": "h264", "video_range": "SDR", "audio_codec": "aac",
                        "audio_channels": 2, "max_height": 1080},
        "hardware": {"acceleration": "none", "lane_role": "software", "routing": "passthrough", "work_class": "live"},
        "audio": {"action": "direct", "channels_from": 2, "channels_to": 2},
        "subtitle": {"delivery": None}, "bandwidth": {},
        "quality_label": {"code": "software_transcode", "text_nl": "Omgezet (software)"},
        "feedback_requested": False,
    }


# ------------------------------------------------------------------------------------------ server en media

def make_film(films: Path, image: str, user: str) -> Path:
    """Testfilm (testbeeld + sinus, 60 s, H.264/AAC in mp4) met de ffmpeg uit de serverimage; geen netwerk."""
    target = films / FILM_RELATIVE
    target.parent.mkdir(parents=True, exist_ok=True)
    for path in (films, target.parent):
        os.chmod(path, 0o755)
    if os.geteuid() == 0:
        os.chown(target.parent, 568, 568)
    web_smoke.docker(
        "run", "--rm", "--network", "none", "--user", user, "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
        "--entrypoint", "/usr/lib/jellyfin-ffmpeg/ffmpeg", "-v", f"{target.parent}:/out", image,
        "-hide_banner", "-loglevel", "error",
        "-f", "lavfi", "-i", f"testsrc=size=320x180:rate=25:duration={FILM_SECONDS}",
        "-f", "lavfi", "-i", f"sine=frequency=440:duration={FILM_SECONDS}",
        "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "48k",
        "-movflags", "+faststart", "-fflags", "+bitexact", f"/out/{target.name}",
    )
    os.chmod(target, 0o644)
    return target


def films_library(api, report, token: str, admin_id: str, timeout_s: float) -> str | None:
    query = urllib.parse.urlencode({"name": "Films", "collectionType": "movies", "paths": web_smoke.FILMS_PATH,
                                    "refreshLibrary": "true"})
    status, _ = api.request("POST", f"/Library/VirtualFolders?{query}", token=token, body={"LibraryOptions": {}})
    report.add("bibliotheek 'Films' met de testfilm aanmaken", status in (200, 204), f"HTTP {status}")
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        items = urllib.parse.urlencode({"Recursive": "true", "IncludeItemTypes": "Movie", "userId": admin_id})
        status, body = api.json("GET", f"/Items?{items}", token=token)
        if status == 200 and isinstance(body, dict) and body.get("Items"):
            film_id = body["Items"][0]["Id"]
            report.add("bibliotheekscan vindt de testfilm", True, f"item {film_id}")
            return film_id
        api.request("POST", "/Library/Refresh", token=token)
        time.sleep(3)
    report.add("bibliotheekscan vindt de testfilm", False, "niet gevonden")
    return None


# ------------------------------------------------------------------------------------------ browser

class Mocks:
    """Lokale antwoorden voor E1/E2/E3/E4/E5 en het vasthouden van Direct Play (alleen in de browser)."""

    def __init__(self) -> None:
        self.e1 = "aan"
        self.hang = False
        self.seen: list[dict] = []
        self.hung: list[tuple[float, Any]] = []

    def config(self, route) -> None:
        response = route.fetch()
        route.fulfill(response=response, body=patch_config(response.body()))

    def advice(self, route) -> None:
        if self.e1 == "404":
            route.fulfill(status=404, content_type="application/json", body='{"code":"not_found"}')
            return
        payload = {"device_id": "jlw-smoke-device", "advice_version": 1, "advice_active": True,
                   "role": "jelly_leon_web", "probe_requested": False, "options": {}, "rules": []}
        route.fulfill(status=200, content_type="application/json", body=json.dumps(payload))

    def probe(self, route) -> None:
        route.fulfill(status=202, content_type="application/json", body='{"status":"opgenomen"}')

    def playback(self, route) -> None:
        req = route.request
        path = urllib.parse.urlsplit(req.url).path
        try:
            body = req.post_data_json if req.method == "POST" else None
        except (ValueError, TypeError):
            body = None
        kind = "outcome" if path.endswith("/outcomes") else "feedback" if path.endswith("/feedback") else "explain"
        self.seen.append({"t": time.monotonic(), "kind": kind, "method": req.method, "path": path, "body": body,
                          "idempotency_key": req.headers.get("idempotency-key") or ""})
        if kind == "explain":
            psid = urllib.parse.unquote(path.rstrip("/").split("/")[-2])
            route.fulfill(status=200, content_type="application/json", body=json.dumps(explain_payload(psid)))
        else:
            route.fulfill(status=202, content_type="application/json", body='{"accepted":true,"rule_changes":[]}')

    def stream(self, route) -> None:
        if self.hang:
            self.hung.append((time.monotonic(), route))  # nooit beantwoord: Direct Play blijft hangen
        else:
            route.continue_()

    def release(self) -> None:
        for _, route in self.hung:
            try:
                route.abort()
            except Exception:  # noqa: BLE001 - verzoek is al weg bij het herladen
                pass
        self.hung.clear()

    def outcomes(self, outcome: str | None = None) -> list[dict]:
        return [s for s in self.seen if s["kind"] == "outcome" and isinstance(s["body"], dict)
                and (outcome is None or s["body"].get("outcome") == outcome)]

    def fallback_ok(self) -> dict | None:
        return next((s for s in self.outcomes("ok") if s["body"].get("fallback_from")), None)


def _play(page, base: str, ids: dict, film_id: str) -> None:
    page.goto(f"{base}/web/#/details?id={film_id}&serverId={ids['server_id']}", wait_until="domcontentloaded")
    page.locator("button.btnPlay:not(.hide)").first.click()


def _wait(page, condition, timeout_s: float) -> bool:
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        if condition():
            return True
        page.wait_for_timeout(200)
    return bool(condition())


def _show_osd(page) -> None:
    for x in (600, 700, 650):
        page.mouse.move(x, 400)
        page.wait_for_timeout(150)


def _position(page) -> float:
    return float(page.evaluate(f"() => document.querySelector('{VIDEO}')?.currentTime ?? -1"))


def _stop(page, mocks: Mocks | None) -> None:
    page.reload(wait_until="domcontentloaded")
    if mocks is not None:
        mocks.release()
    page.wait_for_selector("#indexPage:not(.hide)", timeout=60000)


def _context(browser, layout: str, mocks: Mocks | None, load_plugin: bool):
    context = web_smoke.new_context(browser, layout, viewport={"width": 1440, "height": 900})
    if load_plugin and mocks is not None:
        context.route(CONFIG_GLOB, mocks.config)
        context.route(web_smoke.DEVICE_ADVICE_GLOB, mocks.advice)
        context.route(web_smoke.DEVICE_PROBE_GLOB, mocks.probe)
        context.route(PLAYBACK_GLOB, mocks.playback)
        context.route(is_direct_stream, mocks.stream)
    return context


def _timing_runs(page, base, report, ids, film_id, mocks: Mocks, tag: str, runs: int, film_name: str) -> list[float]:
    samples: list[float] = []
    for attempt in range(1, runs + 1):
        mocks.seen.clear()
        mocks.hang = True
        _play(page, base, ids, film_id)
        found = _wait(page, lambda: mocks.fallback_ok() is not None and bool(mocks.hung), FALLBACK_WAIT_S)
        ok_event = mocks.fallback_ok()
        stall = mocks.outcomes("stall")
        if found and ok_event and mocks.hung:
            samples.append((ok_event["t"] - mocks.hung[0][0]) * 1000)
        if attempt == 1:
            _first_attempt_checks(page, report, mocks, tag, ok_event, stall, film_name)
        elif attempt == 2:
            _details_check(page, report, tag)
        mocks.hang = False
        _stop(page, mocks)
    return samples


def _first_attempt_checks(page, report, mocks: Mocks, tag: str, ok_event, stall, film_name: str) -> None:
    stall_body = stall[0]["body"] if stall else {}
    report.add(f"{tag} stall in Direct Play gemeld via E3 (B03-065)",
               bool(stall) and stall_body.get("method") == "DirectPlay" and stall_body.get("stall_ms", 0) >= 7000,
               f"{len(stall)} stall-melding(en); methode {stall_body.get('method')!r}, stall_ms {stall_body.get('stall_ms')!r}")
    body = ok_event["body"] if ok_event else {}
    report.add(f"{tag} terugval via de upstream-afspeelbeheerder naar omzetten, uitkomst via E3",
               body.get("method") == "Transcode" and body.get("fallback_from") == "DirectPlay"
               and all(s["idempotency_key"] for s in mocks.outcomes()),
               f"E3 ok: methode {body.get('method')!r}, fallback_from {body.get('fallback_from')!r}; "
               f"Idempotency-Key bij elke melding {all(s['idempotency_key'] for s in mocks.outcomes())}")
    toast = page.locator(TOAST)
    text = toast.first.inner_text() if toast.count() else ""
    buttons = toast.first.locator("button").all_inner_texts() if toast.count() else []
    report.add(f"{tag} melding bij een echte terugval (W3) met 'Details' en 'Dit klopt niet'",
               TOAST_TEXT in text and buttons == ["Details", "Dit klopt niet"], f"tekst {text[:60]!r}…; knoppen {buttons}")
    if toast.count():
        toast.first.get_by_text("Dit klopt niet", exact=True).click()
    _wait(page, lambda: any(s["kind"] == "feedback" for s in mocks.seen), 5)
    feedback = [s for s in mocks.seen if s["kind"] == "feedback"]
    psid = body.get("play_session_id")  # na de terugval hoort de melding bij de omgezette sessie
    ok, detail = feedback_check(feedback[0]["body"] if feedback else None, psid,
                                [film_name, FILM_RELATIVE.name, FILM_RELATIVE.stem, "/media/"])
    report.add(f"{tag} 'Dit klopt niet' stuurt E4 zonder titel of bestandsnaam (negatief e)",
               len(feedback) == 1 and ok and bool(feedback[0]["idempotency_key"]),
               f"{len(feedback)} verzoek(en); {detail}")
    _show_osd(page)
    label = page.locator(LABEL)
    _wait(page, lambda: label.count() > 0, 10)
    shown = label.first.inner_text() if label.count() else ""
    report.add(f"{tag} kwaliteitslabel in de OSD na omzetten (W1, BG-29 a)", bool(EXPECTED_LABEL.match(shown)),
               f"label {shown!r} (verwacht {EXPECTED_LABEL.pattern!r})")


def _details_check(page, report, tag: str) -> None:
    toast = page.locator(TOAST)
    _wait(page, lambda: toast.count() > 0, 5)
    if toast.count():
        toast.first.get_by_text("Details", exact=True).click()
    stats = page.locator(".playerStats")
    _wait(page, lambda: stats.count() > 0 and "Teruggevallen van" in stats.first.inner_text(), 25)  # sessie 10 s in cache
    text = stats.first.inner_text() if stats.count() else ""
    report.add(f"{tag} 'Details' opent Playback Info met het blok 'Jelly Leon' uit E5 (W2)",
               "Jelly Leon" in text and "Teruggevallen van" in text and "Direct afspelen" in text,
               f"Playback Info zichtbaar {stats.count() > 0}; blok 'Jelly Leon' {'Jelly Leon' in text}")


def _pause_seek_check(page, base, report, ids, film_id, mocks: Mocks, tag: str) -> None:
    """Negatief d: pauzeren (12 s) en spoelen tijdens Direct Play geven geen stall, geen terugval en geen melding."""
    mocks.seen.clear()
    mocks.hang = False
    _play(page, base, ids, film_id)
    playing = _wait(page, lambda: _position(page) > 1.0, 30)
    page.evaluate(f"() => document.querySelector('{VIDEO}').pause()")
    page.wait_for_timeout(12000)
    paused = page.evaluate(f"() => document.querySelector('{VIDEO}').paused")
    page.evaluate(f"() => document.querySelector('{VIDEO}').play()")
    page.wait_for_timeout(1000)
    page.evaluate(f"() => {{ document.querySelector('{VIDEO}').currentTime = 30; }}")
    page.wait_for_timeout(10000)
    position = _position(page)
    _show_osd(page)
    page.wait_for_timeout(1500)
    ok_direct = [s for s in mocks.outcomes("ok") if s["body"].get("method") == "DirectPlay"]
    explain = [s for s in mocks.seen if s["kind"] == "explain"]
    report.add(f"{tag} geen terugval bij zelf pauzeren (12 s) en spoelen (negatief d)",
               playing and paused and position > 30 and not mocks.outcomes("stall") and mocks.fallback_ok() is None
               and page.locator(TOAST).count() == 0,
               f"speelde {playing}, gepauzeerd {paused}, positie na spoelen {position:.1f} s; "
               f"stall-meldingen {len(mocks.outcomes('stall'))}, melding {page.locator(TOAST).count()}")
    report.add(f"{tag} Direct Play: E3 'ok' zonder terugval, geen label en geen E5-verzoek (origineel, BG-29 a)",
               len(ok_direct) == 1 and not ok_direct[0]["body"].get("fallback_from") and not explain
               and page.locator(LABEL).count() == 0,
               f"E3 ok DirectPlay {len(ok_direct)}, E5 {len(explain)}, label {page.locator(LABEL).count()}")
    _stop(page, mocks)


def _quiet_check(page, base, report, ids, film_id, tag: str, name: str, playback_requests: list[str]) -> None:
    """Negatief a: de film speelt, en er gaat niets naar /media/v1/playback/; geen label en geen melding."""
    playback_requests.clear()
    _play(page, base, ids, film_id)
    playing = _wait(page, lambda: _position(page) > 3.0, 40)
    _show_osd(page)
    page.wait_for_timeout(8000)
    report.add(f"{tag} {name}: film speelt, geen label, geen melding, geen verzoek naar E3/E4/E5 (negatief a)",
               playing and not playback_requests and page.locator(LABEL).count() == 0
               and page.locator(TOAST).count() == 0,
               f"positie {_position(page):.1f} s; verzoeken naar {PLAYBACK_API}: {len(playback_requests)}; "
               f"label {page.locator(LABEL).count()}, melding {page.locator(TOAST).count()}")
    _stop(page, None)


def playback_phase(base: str, args, report, creds: dict, ids: dict, film_id: str, film_name: str, layout: str) -> None:
    from playwright.sync_api import sync_playwright

    tag = f"[{layout.capitalize()}]"
    with sync_playwright() as pw:
        browser = pw.chromium.launch(**({"executable_path": args.chromium} if args.chromium else {}))
        try:
            mocks = Mocks() if args.playback == "mock" else None
            context = _context(browser, layout, mocks, load_plugin=args.playback == "mock")
            page = context.new_page()
            page.set_default_timeout(30000)
            playback_requests: list[str] = []
            page.on("request", lambda req: playback_requests.append(req.url) if PLAYBACK_API in req.url else None)
            web_smoke.ui_login(page, base, creds["admin_user"], creds["admin_password"])
            page.wait_for_selector("#indexPage:not(.hide)", timeout=60000)
            if mocks is None:
                name = "stock-webclient" if args.mode == "stock" else "plugin niet in config.json"
                _quiet_check(page, base, report, ids, film_id, tag, name, playback_requests)
                return
            samples = _timing_runs(page, base, report, ids, film_id, mocks, tag, args.fallback_runs, film_name)
            ok, detail = timing_check(samples, args.fallback_runs)
            report.facts.setdefault("jlt41_terugval_ms", {})[layout] = [round(s) for s in samples]
            report.add(f"{tag} JLT-41: hele terugval (hangend Direct Play-verzoek → beeld via omzetten) ≤ 12 s", ok, detail)
            _pause_seek_check(page, base, report, ids, film_id, mocks, tag)
            mocks.e1 = "404"
            mocks.seen.clear()
            _quiet_check(page, base, report, ids, film_id, tag, "module uit (E1 404)", playback_requests)
            context.close()
        finally:
            browser.close()


def summary(report) -> None:
    """Samenvatting van JLT-41 over alle layouts samen (n en p95)."""
    per_layout = report.facts.get("jlt41_terugval_ms") or {}
    samples = [value for values in per_layout.values() for value in values]
    value = p95(samples)
    report.facts["jlt41"] = {"n": len(samples), "p95_ms": None if value is None else round(value),
                             "max_ms": max(samples) if samples else None, "grens_ms": FALLBACK_LIMIT_MS}
