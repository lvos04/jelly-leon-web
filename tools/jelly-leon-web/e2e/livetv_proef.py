"""Browserproef voor overlapwaarschuwing en opnamestatus van Live TV (S-G4-54; B03-012 webdeel, EX38).

Aangeroepen door `web_smoke.py --livetv afwezig|mock` (simulator, géén echte tuner, NAS of account). De lokale serverimage
kent de routes `/media/v1/livetv/...` van S-G4-53 nog niet; de browser beantwoordt ze daarom zelf, alleen lokaal. Ook de
upstream-timers (`LiveTv/Timers`, `LiveTv/Info`) worden in de browser nagebootst: de officiële image heeft geen tuner.

  mock     modus fork. Alleen Legacy (Modern tekent Live TV met React en geen tabs zonder tunerbibliotheek): twee overlappende opnames -> de editor toont vóór het opslaan de waarschuwing met
           beperkingen en conflicterende opname (EX38); geen overlap -> geen waarschuwing; de opnamen-tab toont de status.
  afwezig  module uit (404) of stock: de editor en de opnamen-tab zijn gelijk aan stock (geen extra element).
"""

from __future__ import annotations

import json
from typing import Any

import web_smoke

TIMER = {"Id": "t1", "Name": "Film", "ChannelId": "c1", "ServiceName": "x", "Status": "New", "Type": "Timer",
         "StartDate": "2099-12-10T19:30:00.0000000Z", "EndDate": "2099-12-10T21:00:00.0000000Z",
         "PrePaddingSeconds": 0, "PostPaddingSeconds": 0}
CONFLICT = {"id": "a1", "title": "Journaal", "channel_id": "c1", "tuner_id": "t1", "start": "2099-12-10T19:00:00Z",
            "end": "2099-12-10T20:00:00Z", "transcode": False, "status": "gepland"}
STATUS = {"module": "livetv", "observed_at": "2099-01-01T00:00:00Z", "recordings": {"gepland": 1, "mislukt": 1},
          "recording_path_configured": True, "tuners": 1, "gpu_lane_slots": 0, "guide": {"source": "x", "configured": True}}


class Mocks:
    def __init__(self, module: bool, overlap: bool, server_id: str) -> None:
        self.module, self.overlap, self.server_id = module, overlap, server_id
        self.livetv_urls: list[str] = []

    def _json(self, route, body: Any, status: int = 200) -> None:
        route.fulfill(status=status, content_type="application/json", body=json.dumps(body))

    def livetv(self, route) -> None:
        url = route.request.url
        self.livetv_urls.append(url)
        if not self.module:
            return self._json(route, {"code": "not_found"}, 404)
        if url.split("?")[0].endswith("/settings"):
            return self._json(route, {"tuners": [{"id": "t1", "max_concurrent": 1}]})
        if url.split("?")[0].endswith("/overlap-check"):
            return self._json(route, {"overlap": self.overlap, "conflicts": [CONFLICT] if self.overlap else [],
                                      "constraints": [{"code": "tuner_capacity", "tuner_id": "t1", "max": 1}] if self.overlap else []})
        if url.split("?")[0].endswith("/status"):
            return self._json(route, STATUS)
        return self._json(route, {"items": [CONFLICT, {**CONFLICT, "id": "a2", "title": "Sport", "status": "mislukt"}]})

    def timers(self, route) -> None:
        timer = {**TIMER, "ServerId": self.server_id}
        if route.request.url.split("?")[0].endswith("/LiveTv/Timers"):
            return self._json(route, {"Items": [timer], "TotalRecordCount": 1})
        return self._json(route, timer)

    def install(self, context) -> None:
        context.route("**/media/v1/livetv/**", self.livetv)
        context.route("**/LiveTv/Timers*", self.timers)
        context.route("**/LiveTv/Timers/**", self.timers)
        context.route("**/LiveTv/Recordings*", lambda r: self._json(r, {"Items": [], "TotalRecordCount": 0}))
        context.route("**/LiveTv/Info*", lambda r: self._json(r, {"Services": [{"Name": "x", "Status": "Ok"}], "IsEnabled": True, "EnabledUsers": []}))


def open_page(browser, base, creds, layout: str, mocks: Mocks):
    context = browser.new_context(locale="nl-NL", viewport={"width": 1440, "height": 900})
    setting = web_smoke.LAYOUTS[layout]
    if setting:
        context.add_init_script(f"window.localStorage.setItem('layout', {json.dumps(setting)});")
    mocks.install(context)
    page = context.new_page()
    page.set_default_timeout(30000)
    web_smoke.ui_login(page, base, creds["admin_user"], creds["admin_password"])
    page.wait_for_selector("#indexPage:not(.hide)", timeout=60000)
    return context, page


def open_editor(page, base: str) -> None:
    page.goto(f"{base}/web/#/livetv.html?tab=4", wait_until="domcontentloaded")
    page.wait_for_selector("#scheduleTab [data-id], #scheduleTab .card, #scheduleTab .listItem", timeout=30000)
    page.locator("#scheduleTab [data-id], #scheduleTab .card, #scheduleTab .listItem").first.click()
    page.wait_for_selector("#txtPrePaddingMinutes", timeout=30000)


def editor_state(page) -> dict:
    return page.evaluate("""() => { const d = document.querySelector('.recordingDialog'); const w = d && d.querySelector('.jlLiveTvOverlap');
        return { dialog: !!d, warning: w ? w.textContent : null, extra: d ? d.querySelectorAll('[class*=jlLiveTv]').length : -1,
                 form: d ? d.querySelector('form').firstElementChild.tagName : null }; }""")


def livetv_phase(base: str, args, report, creds: dict, ids: dict, layout: str) -> None:
    from playwright.sync_api import sync_playwright

    tag = f"[{layout.capitalize()}]"
    if layout != "legacy":
        # Modern tekent Live TV met React (LibraryPage) en heeft zonder Live TV-bibliotheek geen tabs; daar is niets te beproeven.
        report.add(f"{tag} Live TV-tabs: NIET BEPROEFD in de browser (Modern-tabs zijn React; haak dekt de Legacy-tabs en de gedeelde editor)", True, "")
        return
    with sync_playwright() as pw:
        launch: dict[str, Any] = {}
        if args.chromium:
            launch["executable_path"] = args.chromium
        browser = pw.chromium.launch(**launch)
        try:
            cases = ([("module uit (404)", Mocks(False, False, ids["server_id"]))] if args.livetv == "afwezig"
                     else [("overlap", Mocks(True, True, ids["server_id"])), ("zonder overlap", Mocks(True, False, ids["server_id"]))])
            for label, mocks in cases:
                context, page = open_page(browser, base, creds, layout, mocks)
                try:
                    open_editor(page, base)
                    page.wait_for_timeout(1500)
                    state = editor_state(page)
                    if args.livetv == "afwezig":
                        report.add(f"{tag} negatief (a): {label}: editor gelijk aan stock (geen extra element)",
                                   state["dialog"] and state["extra"] == 0 and state["form"] == "BR", f"{state}")
                    elif mocks.overlap:
                        ok = bool(state["warning"]) and "Journaal" in state["warning"] and "Tuner vol" in state["warning"]
                        report.add(f"{tag} EX38: twee overlappende opnames: waarschuwing vóór het opslaan met beperking en conflict",
                                   ok, f"{state}")
                    else:
                        report.add(f"{tag} {label}: geen waarschuwing in de editor", state["dialog"] and state["warning"] is None, f"{state}")
                    page.goto(f"{base}/web/#/livetv.html?tab=3", wait_until="domcontentloaded")
                    page.wait_for_timeout(2500)
                    status = page.evaluate("() => { const e = document.querySelector('.jlLiveTvStatus'); return e ? e.textContent : null; }")
                    if args.livetv == "afwezig":
                        report.add(f"{tag} negatief (a): {label}: opnamen-tab gelijk aan stock (geen statusblok)", status is None, f"{status}")
                    elif mocks.overlap:
                        report.add(f"{tag} opnamestatus: tellers en lijst met statussen",
                                   bool(status) and "Journaal" in status and "Mislukt" in status and "Gepland: 1" in status, f"{status}")
                finally:
                    context.close()
        finally:
            browser.close()
