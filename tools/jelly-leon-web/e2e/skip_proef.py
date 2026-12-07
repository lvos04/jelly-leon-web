"""Browserproef voor de skip-haken (S-G4-23; B03-076 webdeel, B03-007 punt clients: web, JLT-55 deel web).

Aangeroepen door `web_smoke.py --overslaan afwezig|mock` (simulator, géén echte apparaten). Hergebruikt de testfilm van
`terugval_proef.py` (60 s). De browser beantwoordt zelf, alleen lokaal, de segmenten van de film (Recap 1-9 s, Outro
12-40 s; de rest van de film is "de scène ná de aftiteling"), `HasSegments` in PlaybackInfo en route 17 (`mock`). Een
echte server levert hier geen segmenten; de afspeelketen, SyncPlay en de knop zijn wel echt (officiële serverimage).

  mock     modus fork. Route 17 antwoordt (module aan). Per layout: knopteksten (nl en en), standaardactie "vragen" (geen
           sprong zonder klik), klik springt naar EndTicks en de scène daarna speelt gewoon door; negatief (a) geen
           nieuwe `segmentTypeAction__*` in localStorage, (b) een eigen upstream-keuze wint en blijft ongewijzigd,
           (d) een geforceerde fout in de forkcode laat de upstream-knop werken, (e) twee websessies (beheerder en
           kind) in één SyncPlay-groep: geen sprong zonder bevestiging en één groeps-seek, bij beide binnen 500 ms.
  afwezig  stock-webclient of fork met module uit (route 17 geeft 404 van de echte server): tekst en gedrag gelijk aan
           upstream (c): "Skip Outro", geen knop voor Recap.
"""

from __future__ import annotations

import json
import os
import time
import urllib.parse
from typing import Any

import terugval_proef
import web_smoke

TICKS = 10_000_000
RECAP = (1, 9)
OUTRO = (12, 40)
SEGMENTS_GLOB = "**/MediaSegments/**"
PLAYBACKINFO_GLOB = "**/Items/*/PlaybackInfo*"
PREFERENCES_GLOB = "**/media/v1/segments/preferences/me*"
SYNCPLAY_SEEK_GLOB = "**/SyncPlay/Seek*"
BUTTON_JS = (
    "() => { const b = document.querySelector('.skip-button'); "
    "if (!b || b.classList.contains('hide') || b.classList.contains('skip-button-hidden')) return null; "
    "return b.textContent; }"
)
RECORDER = """
window.__jlLogs = [];
['log', 'debug', 'info', 'warn', 'error'].forEach(function (k) {
    var o = console[k];
    console[k] = function () {
        try { var t = Array.prototype.join.call(arguments, ' ').slice(0, 140); if (/syncplay/i.test(t) || k === 'error') window.__jlLogs.push(t); } catch (e) { /* */ }
        return o.apply(console, arguments);
    };
});
window.__jlSeeks = [];
document.addEventListener('seeked', function (e) {
    window.__jlSeeks.push({ t: Date.now(), to: e.target.currentTime });
}, true);
"""
# Forceert een fout in de forkcode: `jlSkipText` roept removeAttribute op de knop aan; upstream doet dat nooit.
FORCE_ERROR = """
var original = Element.prototype.removeAttribute;
Element.prototype.removeAttribute = function () {
    if (this.classList && this.classList.contains('skip-button')) throw new Error('geforceerd');
    return original.apply(this, arguments);
};
"""
TEXTS_NL = {"recap": "Sla samenvatting over", "outro": "Sla aftiteling over"}
TEXTS_EN = {"recap": "Skip recap", "outro": "Skip credits"}
UPSTREAM_EN_OUTRO = "Skip Outro"


# ------------------------------------------------------------------------------------------ pure hulpfuncties

def segments_payload(item_id: str) -> dict:
    items = [
        {"Id": "00000000-0000-0000-0000-000000000001", "ItemId": item_id, "Type": "Recap",
         "StartTicks": RECAP[0] * TICKS, "EndTicks": RECAP[1] * TICKS},
        {"Id": "00000000-0000-0000-0000-000000000002", "ItemId": item_id, "Type": "Outro",
         "StartTicks": OUTRO[0] * TICKS, "EndTicks": OUTRO[1] * TICKS},
    ]
    return {"Items": items, "TotalRecordCount": len(items), "StartIndex": 0}


def preferences_payload(actions: dict[str, str] | None = None) -> dict:
    base = {"intro": "default", "recap": "default", "credits": "default", "preview": "default", "commercial": "default"}
    base.update(actions or {})
    return {"user": "me", "etag": "e", "actions": base, "updated_at": "2026-12-07T00:00:00Z"}


def skip_keys(storage: dict[str, str]) -> dict[str, str]:
    """Upstream bewaart een keuze als `<gebruikers-ID>-segmentTypeAction__<type>`; de ID valt hier weg."""
    return {k.split("-", 1)[-1]: v for k, v in storage.items() if "segmentTypeAction" in k}


def jumps_to_end(seeks: list[dict], end_s: float = OUTRO[1]) -> list[dict]:
    return [s for s in seeks if s["to"] >= end_s - 0.5]


def spread_check(times_ms: list[float], limit_ms: float = 500) -> tuple[bool, str]:
    """Alle deelnemers sprongen binnen `limit_ms` van elkaar; een ontbrekende meting is mislukt."""
    if len(times_ms) < 2:
        return False, f"{len(times_ms)} meting(en)"
    spread = max(times_ms) - min(times_ms)
    return spread <= limit_ms, f"{len(times_ms)} sessies, spreiding {spread:.0f} ms (grens {limit_ms:.0f} ms)"


# ------------------------------------------------------------------------------------------ browser

class Mocks:
    """Lokale antwoorden (alleen in de browser): segmenten, HasSegments en route 17."""

    def __init__(self, item_id: str, module: bool, actions: dict[str, str] | None = None) -> None:
        self.item_id = item_id
        self.module = module
        self.actions = actions
        self.preference_requests: list[tuple[str, str]] = []
        self.sync_seeks: list[float] = []
        self.segment_log: list[tuple] = []

    def segments(self, route) -> None:
        payload = segments_payload(self.item_id)
        query = urllib.parse.parse_qs(urllib.parse.urlsplit(route.request.url).query)
        wanted = {t for value in query.get("includeSegmentTypes", []) for t in value.split(",")}
        if wanted:  # de echte server filtert op includeSegmentTypes
            payload["Items"] = [i for i in payload["Items"] if i["Type"] in wanted]
            payload["TotalRecordCount"] = len(payload["Items"])
        self.segment_log.append((route.request.url.split('?', 1)[-1], [(i['Type'], i['EndTicks']) for i in payload['Items']]))
        route.fulfill(status=200, content_type="application/json", body=json.dumps(payload))

    def playback_info(self, route) -> None:
        response = route.fetch()
        data = response.json()
        for source in data.get("MediaSources") or []:
            source["HasSegments"] = True
        route.fulfill(response=response, body=json.dumps(data))

    def preferences(self, route) -> None:
        self.preference_requests.append((route.request.method, route.request.url))
        if self.module:
            route.fulfill(status=200, content_type="application/json", body=json.dumps(preferences_payload(self.actions)))
        else:
            route.continue_()  # de echte serverimage kent route 17 niet: 404, zoals een stock-server

    def sync_seek(self, route) -> None:
        self.sync_seeks.append(time.time() * 1000)
        route.continue_()

    def install(self, context) -> None:
        context.route(SEGMENTS_GLOB, self.segments)
        context.route(PLAYBACKINFO_GLOB, self.playback_info)
        context.route(PREFERENCES_GLOB, self.preferences)
        context.route(SYNCPLAY_SEEK_GLOB, self.sync_seek)


def make_context(browser, layout: str, locale: str, storage: dict[str, str] | None = None, force_error: bool = False):
    context = browser.new_context(locale=locale, viewport={"width": 1440, "height": 900})
    setting = web_smoke.LAYOUTS[layout]
    if setting:
        context.add_init_script(f"window.localStorage.setItem('layout', {json.dumps(setting)});")
    for key, value in (storage or {}).items():
        context.add_init_script(f"window.localStorage.setItem({json.dumps(key)}, {json.dumps(value)});")
    context.add_init_script(RECORDER)
    if force_error:
        context.add_init_script(FORCE_ERROR)
    return context


def button_text(page) -> str | None:
    return page.evaluate(BUTTON_JS)


def wait_for(page, condition, timeout_s: float) -> bool:
    return terugval_proef._wait(page, condition, timeout_s)  # noqa: SLF001 - zelfde hulpfunctie als de afspeelproef


def preset_choices(page, own: dict[str, str]) -> None:
    """Zet een eigen upstream-keuze zoals de instellingenpagina dat doet (sleutel met het gebruikers-ID ervoor)."""
    page.evaluate("""(own) => { const id = window.ApiClient.getCurrentUserId();
        Object.keys(own).forEach(k => localStorage.setItem(id + '-' + k, own[k])); }""", own)


def storage_of(page) -> dict[str, str]:
    return page.evaluate("() => Object.fromEntries(Object.keys(localStorage).map(k => [k, localStorage.getItem(k)]))")


def seeks_of(page) -> list[dict]:
    return page.evaluate("() => window.__jlSeeks || []")


def position(page) -> float:
    return terugval_proef._position(page)  # noqa: SLF001


def login(page, base: str, creds: dict, who: str = "admin") -> None:
    web_smoke.ui_login(page, base, creds[f"{who}_user"], creds[f"{who}_password"])
    page.wait_for_selector("#indexPage:not(.hide)", timeout=60000)


def start_film(page, base: str, ids: dict, film_id: str) -> None:
    terugval_proef._play(page, base, ids, film_id)  # noqa: SLF001
    wait_for(page, lambda: position(page) > 0.3, 40)


def stop(page) -> None:
    terugval_proef._stop(page, None)  # noqa: SLF001


# ------------------------------------------------------------------------------------------ stappen

def texts_and_default_phase(browser, base, report, creds, ids, film_id, layout: str, tag: str) -> None:
    """Knopteksten (nl), standaardactie "vragen", klik naar EndTicks, scène erna, negatief a."""
    mocks = Mocks(film_id, module=True)
    context = make_context(browser, layout, "nl-NL")
    mocks.install(context)
    page = context.new_page()
    page.set_default_timeout(30000)
    logs: list[str] = []
    page.on("console", lambda m: logs.append(m.text[:160]) if m.type in ("error", "warning") or "Segment" in m.text else None)
    login(page, base, creds)
    start_film(page, base, ids, film_id)
    recap = wait_for(page, lambda: button_text(page) == TEXTS_NL["recap"], 20)
    report.add(f"{tag} Recap krijgt standaard een knop 'Sla samenvatting over' (vragen, nl)", recap,
               f"knop {button_text(page)!r} op {position(page):.1f} s; console {logs[-6:]}")
    wait_for(page, lambda: position(page) > RECAP[1] + 1.5, 20)
    early = [s for s in seeks_of(page) if s["to"] > 0.5]
    report.add(f"{tag} nooit automatisch overslaan: Recap speelt door zonder sprong (BG-31)",
               not early and position(page) < RECAP[1] + 6, f"sprongen {early}, positie {position(page):.1f} s")
    outro = wait_for(page, lambda: button_text(page) == TEXTS_NL["outro"], 25)
    report.add(f"{tag} Outro krijgt de knop 'Sla aftiteling over' (nl)", outro, f"knop {button_text(page)!r}")
    page.locator(".skip-button").click()
    jumped = wait_for(page, lambda: bool(jumps_to_end(seeks_of(page))), 10)
    after = position(page)
    page.wait_for_timeout(4000)
    later = position(page)
    report.add(f"{tag} de knop springt naar EndTicks en de scène ná de aftiteling speelt gewoon af",
               jumped and OUTRO[1] - 0.5 <= after < 60 and later > after + 2 and later < 60,
               f"sprong {jumped}, positie {after:.1f} s → {later:.1f} s, sprongen {jumps_to_end(seeks_of(page))}")
    keys = skip_keys(storage_of(page))
    report.add(f"{tag} negatief (a): geen nieuwe segmentTypeAction__* in localStorage na de hele sessie", not keys,
               f"sleutels {keys}")
    report.add(f"{tag} voorkeur alleen gelezen via route 17 (geen schrijfverzoek)",
               bool(mocks.preference_requests) and all(m == "GET" for m, _ in mocks.preference_requests),
               f"{len(mocks.preference_requests)} verzoek(en): {sorted({m for m, _ in mocks.preference_requests})}")
    context.close()


def english_phase(browser, base, report, creds, ids, film_id, layout: str, tag: str) -> None:
    mocks = Mocks(film_id, module=True)
    context = make_context(browser, layout, "en-US")
    mocks.install(context)
    page = context.new_page()
    page.set_default_timeout(30000)
    login(page, base, creds)
    start_film(page, base, ids, film_id)
    recap = wait_for(page, lambda: button_text(page) == TEXTS_EN["recap"], 20)
    outro = wait_for(page, lambda: button_text(page) == TEXTS_EN["outro"], 25)
    report.add(f"{tag} Engelse knopteksten 'Skip recap' en 'Skip credits'", recap and outro,
               f"recap {recap}, outro {outro}, knop {button_text(page)!r}")
    context.close()


def own_choice_phase(browser, base, report, creds, ids, film_id, layout: str, tag: str) -> None:
    """Negatief b: eigen keuze (Outro 'None', Recap 'Skip') wint van de voorkeur (route 17) en blijft ongewijzigd."""
    own = {"segmentTypeAction__Outro": "None", "segmentTypeAction__Recap": "Skip"}
    mocks = Mocks(film_id, module=True, actions={"recap": "ask", "credits": "skip", "intro": "skip"})
    context = make_context(browser, layout, "nl-NL")
    mocks.install(context)
    page = context.new_page()
    page.set_default_timeout(30000)
    logs: list[str] = []
    page.on("console", lambda m: logs.append(m.text[:140]) if "MediaSegmentManager" in m.text else None)
    login(page, base, creds)
    preset_choices(page, own)
    start_film(page, base, ids, film_id)
    skipped = wait_for(page, lambda: any(s["to"] >= RECAP[1] - 0.5 for s in seeks_of(page)), 15)
    page.wait_for_timeout(int((OUTRO[0] - position(page) + 6) * 1000))
    visible = button_text(page)
    keys = skip_keys(storage_of(page))
    report.add(f"{tag} negatief (b): eigen keuze 'Overslaan' voor Recap wint van de voorkeur 'vragen'", skipped,
               f"sprongen {seeks_of(page)}; log {[l[28:90] for l in logs if 'found' not in l][:10]}; gevonden {len([l for l in logs if 'found' in l])}; segmentverzoeken {mocks.segment_log}")
    report.add(f"{tag} negatief (b): eigen keuze 'Niets' voor Outro wint van de voorkeur 'overslaan' (geen knop, geen sprong)",
               visible is None and not jumps_to_end(seeks_of(page)), f"knop {visible!r}, positie {position(page):.1f} s")
    report.add(f"{tag} negatief (b): de gekozen acties blijven ongewijzigd in localStorage", keys == own, f"sleutels {keys}")
    context.close()


def module_off_phase(browser, base, report, creds, ids, film_id, layout: str, tag: str, name: str) -> None:
    """Negatief c: stock-webclient of module uit (route 17 → 404 van de echte server): tekst en gedrag = upstream."""
    mocks = Mocks(film_id, module=False)
    context = make_context(browser, layout, "en-US")
    mocks.install(context)
    page = context.new_page()
    page.set_default_timeout(30000)
    login(page, base, creds)
    start_film(page, base, ids, film_id)
    wait_for(page, lambda: position(page) > RECAP[1] + 1, 20)
    recap_buttons = [t for t in (button_text(page),) if t]
    outro = wait_for(page, lambda: button_text(page) == UPSTREAM_EN_OUTRO, 25)
    text = button_text(page)
    report.add(f"{tag} negatief (c) {name}: Recap krijgt geen knop (upstream: Recap doet niets)", not recap_buttons,
               f"knop tijdens Recap {recap_buttons}")
    report.add(f"{tag} negatief (c) {name}: Outro-knop is de upstream-tekst {UPSTREAM_EN_OUTRO!r}", outro, f"knop {text!r}")
    page.locator(".skip-button").click()
    jumped = wait_for(page, lambda: bool(jumps_to_end(seeks_of(page))), 10)
    report.add(f"{tag} negatief (c) {name}: de upstream-knop springt naar EndTicks", jumped, f"positie {position(page):.1f} s")
    context.close()


def forced_error_phase(browser, base, report, creds, ids, film_id, layout: str, tag: str) -> None:
    """Negatief d: een gegooide fout in de forkcode laat de upstream-knop werken."""
    mocks = Mocks(film_id, module=True)
    context = make_context(browser, layout, "en-US", force_error=True)
    mocks.install(context)
    page = context.new_page()
    page.set_default_timeout(30000)
    login(page, base, creds)
    start_film(page, base, ids, film_id)
    outro = wait_for(page, lambda: button_text(page) == UPSTREAM_EN_OUTRO, 30)
    text = button_text(page)
    page.locator(".skip-button").click()
    jumped = wait_for(page, lambda: bool(jumps_to_end(seeks_of(page))), 10)
    report.add(f"{tag} negatief (d): geforceerde fout in de forkcode → upstream-knop {UPSTREAM_EN_OUTRO!r} werkt", outro and jumped,
               f"knop {text!r}, sprong {jumped}")
    context.close()


def group_phase(browser, base, report, creds, ids, film_id, layout: str, tag: str) -> None:
    """Negatief e: twee websessies (beheerder en tweede gebruiker) in één SyncPlay-groep: geen sprong zonder klik, één groeps-seek."""
    own = {"segmentTypeAction__Outro": "Skip"}  # zonder groepsregel zou dit automatisch springen
    sessions: list[dict[str, Any]] = []
    for who in ("admin", "tweede"):
        mocks = Mocks(film_id, module=True)
        context = make_context(browser, layout, "nl-NL")
        mocks.install(context)
        page = context.new_page()
        page.set_default_timeout(30000)
        login(page, base, creds, who)
        preset_choices(page, own)
        sessions.append({"who": who, "context": context, "page": page, "mocks": mocks})
    admin, kid = sessions[0]["page"], sessions[1]["page"]

    def call(page, method: str, path: str, body: dict | None = None):
        return page.evaluate(
            """async ([method, path, body]) => {
                const r = await window.ApiClient.fetch({ type: method, url: window.ApiClient.getUrl(path),
                    data: body ? JSON.stringify(body) : undefined, contentType: 'application/json' }).catch(e => e);
                return { status: r.status, text: r.json ? await r.json().catch(() => null) : null };
            }""", [method, path, body])

    created = call(admin, "POST", "SyncPlay/New", {"GroupName": "skipproef"})
    groups = call(kid, "GET", "SyncPlay/List")
    group_id = next((g["GroupId"] for g in (groups["text"] or []) if g.get("GroupName") == "skipproef"), None)
    joined = call(kid, "POST", "SyncPlay/Join", {"GroupId": group_id}) if group_id else {"status": 0}
    queued = call(admin, "POST", "SyncPlay/SetNewQueue",
                  {"PlayingQueue": [film_id], "PlayingItemPosition": 0, "StartPositionTicks": 0})
    report.add(f"{tag} SyncPlay-groep met twee websessies (beheerder en tweede gebruiker) gestart",
               created["status"] in (200, 204) and bool(group_id) and joined["status"] in (200, 204)
               and queued["status"] in (200, 204),
               f"New {created['status']}, Join {joined['status']}, SetNewQueue {queued['status']}")
    both = wait_for(admin, lambda: position(admin) > OUTRO[0] - 3 and position(kid) > OUTRO[0] - 3, 70)
    report.add(f"{tag} beide sessies spelen de film in de groep", both, f"posities {position(admin):.1f} / {position(kid):.1f} s")
    shown = wait_for(admin, lambda: button_text(admin) == TEXTS_NL["outro"] and button_text(kid) == TEXTS_NL["outro"], 25)
    admin.wait_for_timeout(3000)
    report.add(f"{tag} negatief (e): in de groep staat 'Overslaan' als 'Vragen': knop bij beide, geen sprong zonder bevestiging",
               shown and not jumps_to_end(seeks_of(admin)) and not jumps_to_end(seeks_of(kid)),
               f"knoppen {button_text(admin)!r}/{button_text(kid)!r}, sprongen {jumps_to_end(seeks_of(admin))}/{jumps_to_end(seeks_of(kid))}")
    title = admin.locator(".skip-button").get_attribute("title")
    report.add(f"{tag} tooltip in de groep: 'In een groep vraagt Jelly Leon eerst'", title == "In een groep vraagt Jelly Leon eerst",
               f"title {title!r}")
    admin.locator(".skip-button").click()
    both_jumped = wait_for(admin, lambda: bool(jumps_to_end(seeks_of(admin))) and bool(jumps_to_end(seeks_of(kid))), 15)
    times = [jumps_to_end(seeks_of(p))[0]["t"] for p in (admin, kid) if jumps_to_end(seeks_of(p))]
    ok, detail = spread_check(times)
    report.add(f"{tag} negatief (e): na één klik springen beide sessies binnen 500 ms naar EndTicks", both_jumped and ok, detail)
    report.add(f"{tag} negatief (e): precies één groeps-seek naar de server, en alleen vanaf de sessie die klikte",
               len(sessions[0]["mocks"].sync_seeks) == 1 and not sessions[1]["mocks"].sync_seeks,
               f"SyncPlay/Seek: beheerder {len(sessions[0]['mocks'].sync_seeks)}, kind {len(sessions[1]['mocks'].sync_seeks)}")
    for session in sessions:
        session["context"].close()


def skip_phase(base: str, args, report, creds: dict, ids: dict, film_id: str, layout: str) -> None:
    from playwright.sync_api import sync_playwright

    tag = f"[{layout.capitalize()}]"
    with sync_playwright() as pw:
        launch: dict[str, Any] = {"args": ["--autoplay-policy=no-user-gesture-required"]}
        if args.chromium:
            launch["executable_path"] = args.chromium
        browser = pw.chromium.launch(**launch)
        try:
            if args.skip == "afwezig":
                name = "stock-webclient" if args.mode == "stock" else "module uit"
                module_off_phase(browser, base, report, creds, ids, film_id, layout, tag, name)
                return
            if os.environ.get("SKIP_FASES") == "b":
                own_choice_phase(browser, base, report, creds, ids, film_id, layout, tag)
                return
            texts_and_default_phase(browser, base, report, creds, ids, film_id, layout, tag)
            english_phase(browser, base, report, creds, ids, film_id, layout, tag)
            own_choice_phase(browser, base, report, creds, ids, film_id, layout, tag)
            module_off_phase(browser, base, report, creds, ids, film_id, layout, tag, "route 17 geeft 404")
            forced_error_phase(browser, base, report, creds, ids, film_id, layout, tag)
            group_phase(browser, base, report, creds, ids, film_id, layout, tag)
        finally:
            browser.close()
