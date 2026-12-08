"""Browserproef voor het capaciteitsadvies bij de groepsstart (S-G4-43; B03-025 webdeel, JLT-04 deel web).

Aangeroepen door `web_smoke.py --toelating afwezig|mock` (simulator, géén echte apparaten). Hergebruikt de testfilm van
`terugval_proef.py`. De browser laadt de plugin `jellyLeon/watchTogether/plugin` via een aangepaste `config.json` en
beantwoordt zelf, alleen lokaal, route E19 (`GET /media/v1/watch/groups/{id}/admission`); de lokale image kent E19 nog niet
(ouder dan S-G4-09). SyncPlay, de groep en `SetNewQueue` zijn wel echt (officiële serverimage).

  mock     modus fork. Per layout, in een echte SyncPlay-groep: waarschuwing (krap) toont samenvatting met "Toch starten" en
           "Annuleren", Annuleren stuurt geen SetNewQueue, Toch starten wel; blokkeren zet "Toch starten" uit; 404 en
           "ok" tonen geen dialoog en starten gewoon; het verzoek bevat `item_id`.
  afwezig  stock-webclient of fork zonder plugin: geen verzoek naar E19, geen dialoog, de groep start gewoon.
"""

from __future__ import annotations

import json
from typing import Any

import terugval_proef
import web_smoke

PLUGIN_SPEC = "jellyLeon/watchTogether/plugin"
ADMISSION_GLOB = "**/media/v1/watch/groups/*/admission*"
QUEUE_GLOB = "**/SyncPlay/SetNewQueue*"
DIALOG = "[data-jl-admission]"
SUMMARY = "2 van 3 deelnemers spelen direct af; 1 moet omzetten; capaciteit nu 1"


def patch_config(raw: bytes) -> bytes:
    data = json.loads(raw.decode("utf-8"))
    plugins = data.setdefault("plugins", [])
    if PLUGIN_SPEC not in plugins:
        plugins.append(PLUGIN_SPEC)
    return json.dumps(data).encode("utf-8")


def advice(status: str, blocked: bool = False, free: int | None = 1) -> dict:
    return {"group_id": "x", "participants": 3, "prediction": {"direct_play": 2, "transcode": 1, "unknown": 0},
            "capacity": {"free_live_slots": free, "source": "planner", "status": status}, "advice_nl": "n.v.t.",
            "mode": "blokkeren" if blocked else "waarschuwen", "blocked": blocked}


class Mocks:
    def __init__(self, answer: dict | int | None, load_plugin: bool = True) -> None:
        self.answer, self.load_plugin = answer, load_plugin
        self.admission_urls: list[str] = []
        self.queues = 0

    def config(self, route) -> None:
        response = route.fetch()
        route.fulfill(response=response, body=patch_config(response.body()) if self.load_plugin else response.body())

    def admission(self, route) -> None:
        self.admission_urls.append(route.request.url)
        if isinstance(self.answer, int):
            route.fulfill(status=self.answer, content_type="application/json", body="{}")
        else:
            route.fulfill(status=200, content_type="application/json", body=json.dumps(self.answer))

    def queue(self, route) -> None:
        self.queues += 1
        route.continue_()

    def install(self, context) -> None:
        context.route("**/config.json", self.config)
        context.route(ADMISSION_GLOB, self.admission)
        context.route(QUEUE_GLOB, self.queue)


def scenario(browser, base, creds, ids, film_id, layout: str, mocks: Mocks):
    """Meldt in, maakt een groep en klikt Afspelen; geeft (context, page)."""
    context = browser.new_context(locale="nl-NL", viewport={"width": 1440, "height": 900})
    setting = web_smoke.LAYOUTS[layout]
    if setting:
        context.add_init_script(f"window.localStorage.setItem('layout', {json.dumps(setting)});")
    mocks.install(context)
    page = context.new_page()
    page.set_default_timeout(30000)
    web_smoke.ui_login(page, base, creds["admin_user"], creds["admin_password"])
    page.wait_for_selector("#indexPage:not(.hide)", timeout=60000)
    page.evaluate("""async () => { await window.ApiClient.fetch({ type: 'POST', url: window.ApiClient.getUrl('SyncPlay/New'),
        data: JSON.stringify({ GroupName: 'toelatingproef' }), contentType: 'application/json' }).catch(() => null); }""")
    page.wait_for_timeout(1500)
    page.goto(f"{base}/web/#/details?id={film_id}&serverId={ids['server_id']}", wait_until="domcontentloaded")
    page.locator("button.btnPlay:not(.hide)").first.click()
    return context, page


def dialog_state(page) -> dict | None:
    return page.evaluate("""() => { const d = document.querySelector('[data-jl-admission]'); if (!d) return null;
        const b = Array.from(d.querySelectorAll('button')); const by = t => b.find(x => x.textContent === t);
        return { text: d.querySelector('[data-jl-admission-text]').textContent, mode: d.getAttribute('data-jl-admission'),
                 go: by('Toch starten') ? !by('Toch starten').disabled : null, cancel: !!by('Annuleren') }; }""")


def click(page, label: str) -> None:
    page.evaluate("(l) => Array.from(document.querySelectorAll('[data-jl-admission] button')).find(x => x.textContent === l).click()", label)


def toelating_phase(base: str, args, report, creds: dict, ids: dict, film_id: str, layout: str) -> None:
    from playwright.sync_api import sync_playwright

    tag = f"[{layout.capitalize()}]"
    with sync_playwright() as pw:
        launch: dict[str, Any] = {"args": ["--autoplay-policy=no-user-gesture-required"]}
        if args.chromium:
            launch["executable_path"] = args.chromium
        browser = pw.chromium.launch(**launch)
        try:
            if args.toelating == "afwezig":
                mocks = Mocks(advice("vol"), load_plugin=False)
                context, page = scenario(browser, base, creds, ids, film_id, layout, mocks)
                started = terugval_proef._wait(page, lambda: mocks.queues > 0, 30)  # noqa: SLF001
                report.add(f"{tag} plugin niet geladen: geen verzoek naar E19, geen dialoog en de groep start gewoon",
                           started and not mocks.admission_urls and dialog_state(page) is None,
                           f"SetNewQueue {mocks.queues}, E19-verzoeken {len(mocks.admission_urls)}")
                context.close()
                return
            # waarschuwing: Annuleren
            mocks = Mocks(advice("krap"))
            context, page = scenario(browser, base, creds, ids, film_id, layout, mocks)
            shown = terugval_proef._wait(page, lambda: dialog_state(page) is not None, 30)  # noqa: SLF001
            state = dialog_state(page)
            report.add(f"{tag} waarschuwing: dialoog met samenvatting, Toch starten en Annuleren; item_id in het verzoek",
                       bool(shown and state and state["text"] == SUMMARY and state["go"] and state["cancel"])
                       and any("item_id=" in u for u in mocks.admission_urls), f"{state}, {mocks.admission_urls[:1]}")
            click(page, "Annuleren")
            page.wait_for_timeout(1500)
            report.add(f"{tag} Annuleren: geen SetNewQueue naar de server", mocks.queues == 0, f"SetNewQueue {mocks.queues}")
            context.close()
            # waarschuwing: Toch starten
            mocks = Mocks(advice("vol", free=0))
            context, page = scenario(browser, base, creds, ids, film_id, layout, mocks)
            terugval_proef._wait(page, lambda: dialog_state(page) is not None, 30)  # noqa: SLF001
            click(page, "Toch starten")
            started = terugval_proef._wait(page, lambda: mocks.queues > 0, 30)  # noqa: SLF001
            report.add(f"{tag} negatief (b): zonder blokkeren is Toch starten bruikbaar en start de groep", started, f"SetNewQueue {mocks.queues}")
            context.close()
            # blokkeren
            mocks = Mocks(advice("vol", blocked=True, free=0))
            context, page = scenario(browser, base, creds, ids, film_id, layout, mocks)
            terugval_proef._wait(page, lambda: dialog_state(page) is not None, 30)  # noqa: SLF001
            state = dialog_state(page)
            page.wait_for_timeout(1000)
            report.add(f"{tag} blokkeren: Toch starten uitgeschakeld en er gaat niets naar de server",
                       bool(state and state["go"] is False) and mocks.queues == 0, f"{state}, SetNewQueue {mocks.queues}")
            context.close()
            # onbekend
            mocks = Mocks(advice("onbekend", free=None))
            context, page = scenario(browser, base, creds, ids, film_id, layout, mocks)
            terugval_proef._wait(page, lambda: dialog_state(page) is not None, 30)  # noqa: SLF001
            state = dialog_state(page)
            report.add(f"{tag} onbekend: 'Capaciteit onbekend (planner niet bereikbaar)'",
                       bool(state and state["text"] == "Capaciteit onbekend (planner niet bereikbaar)" and state["go"]), f"{state}")
            context.close()
            # negatief a: 404, 501 en ok
            for label, answer in (("404", 404), ("501", 501), ("ok", advice("ok", free=3))):
                mocks = Mocks(answer)
                context, page = scenario(browser, base, creds, ids, film_id, layout, mocks)
                started = terugval_proef._wait(page, lambda: mocks.queues > 0, 30)  # noqa: SLF001
                report.add(f"{tag} negatief (a): E19 {label}: geen dialoog en de groep start zoals upstream",
                           started and dialog_state(page) is None, f"SetNewQueue {mocks.queues}")
                context.close()
        finally:
            browser.close()
