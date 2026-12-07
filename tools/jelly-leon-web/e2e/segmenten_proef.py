"""Browserproef voor de segmentenplugin (S-G4-46; B03-076 webdeel, B03-075 webdeel, JLT-54 deel speler, JLT-55 deel web).

Aangeroepen door `web_smoke.py --segmenten afwezig|mock` (simulator, géén echte apparaten). Hergebruikt de testfilm van
`terugval_proef.py` (60 s). De browser laadt de plugin `jellyLeon/segments/plugin` via een aangepaste `config.json`
(zoals de generator van de image het later doet) en beantwoordt zelf, alleen lokaal, de routes van module Segments
(segmenten, devices/self als kindsignaal, route 17, meldingen en correcties).

  mock     modus fork. Per layout: de hint na de aftiteling (5 s, sluitbaar, aria-live) alleen met een protected-interval;
           een kijker ziet "Klopt niet" en meldt (429 → exacte tekst); een editor ziet "Segmenten" en slaat een correctie
           op met If-Match en Idempotency-Key (412 → exacte tekst); een kind ziet geen knoppen; een voorkeur wordt met
           PUT opgeslagen; en in alle gevallen schrijft de plugin niets in localStorage, sessionStorage of cookies.
  afwezig  stock-webclient of fork zonder plugin in `config.json`: geen hint, geen knop, geen enkel verzoek naar
           `/media/v1/segments`.
"""

from __future__ import annotations

import json
import re
from typing import Any

import skip_proef
import terugval_proef
import web_smoke

PLUGIN_SPEC = "jellyLeon/segments/plugin"
SEG_GLOB = "**/media/v1/segments/**"
DEVICES_GLOB = "**/media/v1/devices/self*"
ROOT = ".jlSegments"
HINT = ".jlSegmentsHint"
HINT_TEXT = "Na de aftiteling volgt nog een scène"
CREDITS = (12, 40)
PROTECTED = (45, 60)
TICKS = 10_000_000
ITEM_RE = re.compile(r"/media/v1/segments/([^/?]+)(/[^?]*)?(\?.*)?$")


def patch_config(raw: bytes) -> bytes:
    data = json.loads(raw.decode("utf-8"))
    plugins = data.setdefault("plugins", [])
    if PLUGIN_SPEC not in plugins:
        plugins.append(PLUGIN_SPEC)
    return json.dumps(data).encode("utf-8")


def segment(item_id: str, kind: str, start: float, end: float, source: str = "chapter") -> dict:
    return {"id": f"s-{kind}", "type": kind, "jellyfin_type": kind, "start_ticks": int(start * TICKS), "end_ticks": int(end * TICKS),
            "start_s": start, "end_s": end, "source": source, "confidence": 0.8, "status": "shadow"}


def view(item_id: str, kind: str, etag: str = '"v1"', with_protected: bool = True) -> dict:
    return {"item_id": item_id, "duration_s": 60, "view": kind, "publication": "shadow", "analysis_state": "ok", "etag": etag,
            "segments": [segment(item_id, "credits", *CREDITS)],
            "protected": [{"start_ticks": PROTECTED[0] * TICKS, "end_ticks": PROTECTED[1] * TICKS}] if with_protected else []}


def error_body(status: int, code: str, reason: str | None = None) -> dict:
    body: dict[str, Any] = {"code": code, "message": "x", "trace_id": "trace-e2e"}
    if reason:
        body["details"] = {"reason": reason}
    return body


class Mocks:
    """Lokale antwoorden: rol bepaalt devices/self (kind: geen stats) en de kandidaatweergave (kijker: 403 not_editor)."""

    def __init__(self, item_id: str, role: str, module: bool = True, protected: bool = True,
                 report_status: int = 202, correct_status: int = 200) -> None:
        self.item_id, self.role, self.module, self.protected = item_id, role, module, protected
        self.report_status, self.correct_status = report_status, correct_status
        self.calls: list[dict] = []

    def config(self, route) -> None:
        response = route.fetch()
        route.fulfill(response=response, body=patch_config(response.body()))

    def devices(self, route) -> None:
        body = {} if self.role == "kind" else {"stats": {"samples": 1}}
        route.fulfill(status=200, content_type="application/json", body=json.dumps(body))

    def segments(self, route) -> None:
        request = route.request
        url = request.url
        self.calls.append({"method": request.method, "url": url, "headers": dict(request.headers), "body": request.post_data})
        if not self.module:
            route.fulfill(status=404, content_type="application/json", body=json.dumps(error_body(404, "not_found")))
            return
        if url.split("?")[0].endswith("/preferences/me"):
            if request.method == "PUT":
                actions = json.loads(request.post_data or "{}").get("actions", {})
                body = {"user": "me", "etag": '"p2"', "actions": actions}
            else:
                body = {"user": "me", "etag": '"p1"', "actions": {k: "default" for k in ("intro", "recap", "credits", "preview", "commercial")}}
            route.fulfill(status=200, content_type="application/json", body=json.dumps(body))
            return
        match = ITEM_RE.search(url)
        tail = (match.group(2) or "") if match else ""
        if request.method == "GET" and not tail:
            if "view=candidate" in url:
                if self.role != "editor":
                    route.fulfill(status=403, content_type="application/json", body=json.dumps(error_body(403, "forbidden", "not_editor")))
                    return
                body = view(self.item_id, "candidate")
            else:
                body = view(self.item_id, "published", with_protected=self.protected)
            route.fulfill(status=200, content_type="application/json", body=json.dumps(body))
        elif request.method == "POST" and tail == "/reports":
            body = {"report_id": "r1"} if self.report_status == 202 else error_body(self.report_status, "rate_limited")
            route.fulfill(status=self.report_status, content_type="application/json", body=json.dumps(body))
        elif request.method == "POST" and tail == "/corrections":
            if self.correct_status == 200:
                body = {"correction_id": "c1", "etag": '"v2"', "segments": view(self.item_id, "candidate", '"v2"')}
            else:
                body = error_body(self.correct_status, "precondition_failed")
            route.fulfill(status=self.correct_status, content_type="application/json", body=json.dumps(body))
        else:
            route.fulfill(status=404, content_type="application/json", body=json.dumps(error_body(404, "not_found")))

    def writes(self) -> list[dict]:
        return [c for c in self.calls if c["method"] != "GET"]

    def install(self, context, load_plugin: bool = True) -> None:
        if load_plugin:
            context.route(terugval_proef.CONFIG_GLOB, self.config)
        context.route(DEVICES_GLOB, self.devices)
        context.route(SEG_GLOB, self.segments)


def new_page(browser, layout: str, mocks: Mocks, load_plugin: bool = True):
    context = skip_proef.make_context(browser, layout, "nl-NL")
    mocks.install(context, load_plugin)
    page = context.new_page()
    page.set_default_timeout(30000)
    return context, page


def storage_snapshot(page) -> dict:
    return page.evaluate("() => ({ local: Object.keys(localStorage).sort(), session: Object.keys(sessionStorage).sort(), cookie: document.cookie })")


def open_osd(page) -> None:
    terugval_proef._show_osd(page)  # noqa: SLF001
    page.wait_for_timeout(1500)
    terugval_proef._show_osd(page)  # noqa: SLF001


def buttons(page) -> list[str]:
    return page.evaluate(f"() => Array.from(document.querySelectorAll('{ROOT} button')).map(b => b.textContent)")


def click(page, label: str) -> None:
    page.locator(f"{ROOT} button", has_text=re.compile(f"^{re.escape(label)}$")).first.click()
    page.wait_for_timeout(500)


def body_text(page) -> str:
    return page.evaluate(f"() => (document.querySelector('{ROOT}') || {{ textContent: '' }}).textContent")


def run_role(browser, base, report, creds, ids, film_id, layout: str, tag: str, role: str) -> None:
    mocks = Mocks(film_id, role)
    context, page = new_page(browser, layout, mocks)
    skip_proef.login(page, base, creds)
    before = storage_snapshot(page)
    skip_proef.start_film(page, base, ids, film_id)
    if role == "kijker":
        shown = skip_proef.wait_for(page, lambda: bool(page.query_selector(HINT)), CREDITS[0] + 15)
        text = page.evaluate(f"() => (document.querySelector('{HINT}') || {{}}).textContent || ''")
        live = page.evaluate(f"() => (document.querySelector('{HINT}') || {{ getAttribute: () => null }}).getAttribute('aria-live')")
        report.add(f"{tag} hint na de aftiteling: exacte tekst, aria-live, geen sprong door de hint",
                   shown and HINT_TEXT in text and live == "polite" and not skip_proef.jumps_to_end(skip_proef.seeks_of(page)),
                   f"zichtbaar {shown}, tekst {text!r}, aria-live {live!r}")
        gone = skip_proef.wait_for(page, lambda: not page.query_selector(HINT), 8)
        report.add(f"{tag} de hint verdwijnt na 5 s", gone, "")
    open_osd(page)
    skip_proef.wait_for(page, lambda: bool(page.query_selector(ROOT)), 10)
    shown = buttons(page)
    if role == "kijker":
        report.add(f"{tag} kijker: 'Klopt niet' en voorkeur zichtbaar, geen 'Segmenten'",
                   "Klopt niet" in shown and "Mijn overslaan-voorkeur" in shown and "Segmenten" not in shown, f"knoppen {shown}")
        click(page, "Klopt niet")
        click(page, "Geen intro")
        posts = [c for c in mocks.writes() if c["url"].endswith("/reports")]
        sent = json.loads(posts[0]["body"]) if posts else {}
        report.add(f"{tag} 'Klopt niet' stuurt POST /reports met kind en position_s en een Idempotency-Key",
                   bool(posts) and sent.get("kind") == "not_a_segment" and isinstance(sent.get("position_s"), (int, float))
                   and bool(posts[0]["headers"].get("idempotency-key")), f"{sent}")
        mocks.report_status = 429
        click(page, "Klopt niet")
        click(page, "Begint te vroeg of te laat")
        report.add(f"{tag} bij 429: 'Je hebt vandaag al veel meldingen gedaan'",
                   "Je hebt vandaag al veel meldingen gedaan" in body_text(page), body_text(page)[-120:])
        click(page, "Mijn overslaan-voorkeur")
        page.select_option(f"{ROOT} select[aria-label='Aftiteling']", "skip")
        page.wait_for_timeout(800)
        puts = [c for c in mocks.writes() if c["method"] == "PUT"]
        sent = json.loads(puts[0]["body"]) if puts else {}
        report.add(f"{tag} voorkeur: PUT /preferences/me met alle typen en If-Match",
                   bool(puts) and sent.get("actions", {}).get("credits") == "skip" and puts[0]["headers"].get("if-match") == '"p1"',
                   f"{sent}")
    elif role == "editor":
        report.add(f"{tag} editor: knop 'Segmenten' zichtbaar", "Segmenten" in shown, f"knoppen {shown}")
        click(page, "Segmenten")
        text = body_text(page)
        report.add(f"{tag} paneel toont bron, zekerheid en 'Nog niet zichtbaar voor kijkers'",
                   "Bron: hoofdstuk" in text and "Zekerheid: 80%" in text and "Nog niet zichtbaar voor kijkers" in text, text[:200])
        click(page, "Post-credit-scène hier")
        posts = [c for c in mocks.writes() if c["url"].endswith("/corrections")]
        sent = json.loads(posts[0]["body"]) if posts else {}
        report.add(f"{tag} correctie: POST /corrections met If-Match en Idempotency-Key",
                   bool(posts) and sent.get("op") == "mark_protected" and posts[0]["headers"].get("if-match") == '"v1"'
                   and bool(posts[0]["headers"].get("idempotency-key")), f"{sent}")
        mocks.correct_status = 412
        click(page, "Post-credit-scène hier")
        report.add(f"{tag} bij 412: 'Iemand anders wijzigde dit; opnieuw laden'",
                   "Iemand anders wijzigde dit; opnieuw laden" in body_text(page), body_text(page)[:160])
    elif role == "kind":
        report.add(f"{tag} kind: geen 'Klopt niet' en geen 'Segmenten'", "Klopt niet" not in shown and "Segmenten" not in shown, f"knoppen {shown}")
        report.add(f"{tag} kind: geen kandidaat- of meldverzoek",
                   not any("view=candidate" in c["url"] or c["url"].endswith("/reports") for c in mocks.calls), f"{len(mocks.calls)} verzoeken")
    after = storage_snapshot(page)
    report.add(f"{tag} {role}: niets nieuws in localStorage, sessionStorage of cookies door de plugin",
               after["session"] == before["session"] and after["cookie"] == before["cookie"]
               and not [k for k in after["local"] if k not in before["local"] and ("segment" in k.lower() or k.lower().startswith("jl"))],
               f"nieuw {[k for k in after['local'] if k not in before['local']]}")
    context.close()


def run_absent(browser, base, report, creds, ids, film_id, layout: str, tag: str, name: str, **kwargs) -> None:
    load_plugin = kwargs.pop("load_plugin", True)
    mocks = Mocks(film_id, "kijker", **kwargs)
    context, page = new_page(browser, layout, mocks, load_plugin)
    skip_proef.login(page, base, creds)
    skip_proef.start_film(page, base, ids, film_id)
    page.wait_for_timeout((CREDITS[0] + 4) * 1000)
    open_osd(page)
    page.wait_for_timeout(1500)
    # Zonder protected-interval blijft de module aan: de knoppen horen er dan wel, de hint niet.
    knoppen_toegestaan = kwargs.get("protected") is False
    report.add(f"{tag} negatief (e) {name}: geen hint" + ("" if knoppen_toegestaan else " en geen knop") + ", upstream-gedrag",
               not page.query_selector(HINT) and (knoppen_toegestaan or not page.query_selector(ROOT)) and skip_proef.position(page) > 1,
               f"hint {bool(page.query_selector(HINT))}, knoppen {bool(page.query_selector(ROOT))}")
    if not load_plugin:
        # De skip-haken (S-G4-23) lezen route 17; de plugin zelf doet geen enkel ander verzoek.
        other = [c["url"] for c in mocks.calls if not c["url"].split("?")[0].endswith("/preferences/me")]
        report.add(f"{tag} negatief (e) {name}: geen verzoek van de plugin naar /media/v1/segments (alleen route 17 van de skip-haken)",
                   not other, f"{len(mocks.calls)} verzoeken, andere: {len(other)}")
    context.close()


def segmenten_phase(base: str, args, report, creds: dict, ids: dict, film_id: str, layout: str) -> None:
    from playwright.sync_api import sync_playwright

    tag = f"[{layout.capitalize()}]"
    with sync_playwright() as pw:
        launch: dict[str, Any] = {"args": ["--autoplay-policy=no-user-gesture-required"]}
        if args.chromium:
            launch["executable_path"] = args.chromium
        browser = pw.chromium.launch(**launch)
        try:
            if args.segments == "afwezig":
                name = "stock-webclient" if args.mode == "stock" else "plugin niet in config.json"
                run_absent(browser, base, report, creds, ids, film_id, layout, tag, name, load_plugin=False)
                return
            for role in ("kijker", "editor", "kind"):
                run_role(browser, base, report, creds, ids, film_id, layout, tag, role)
            run_absent(browser, base, report, creds, ids, film_id, layout, tag, "module uit (404)", module=False)
            run_absent(browser, base, report, creds, ids, film_id, layout, tag, "geen protected-interval", protected=False)
        finally:
            browser.close()
