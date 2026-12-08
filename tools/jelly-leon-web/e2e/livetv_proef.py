"""Browserproef voor overlapwaarschuwing en opnamestatus van Live TV (S-G4-54; B03-012 webdeel, EX38).

Aangeroepen door `web_smoke.py --livetv afwezig|mock` (simulator, géén echte tuner, NAS of account). De lokale serverimage
heeft geen tuner en kent de routes `/media/v1/livetv/...` van S-G4-53 (`jelly-leon` `c7b493d432`) niet; de browser
beantwoordt ze daarom zelf, alleen lokaal, met een STATEFUL simulatie van dat contract: de simulatie houdt de aangemaakte
upstream-timers bij en rekent bij `overlap-check` echt op tijdoverlap (één tuner, maximaal één gelijktijdige opname) en op
`exclude_timer_id`. Dit bewijst de webcode tegen het contract, niet de echte serverbackend; de volledige integratie en de
drie browsers lopen via S-G4-39.

  mock     modus fork. Alleen Legacy (Modern tekent Live TV met React en geen tabs zonder tunerbibliotheek):
           plannen: 1e opname -> geen waarschuwing, timer aangemaakt; 2e, overlappende opname -> bevestigingsdialoog
           met conflict vóór het aanmaken (EX38), Annuleren maakt geen timer, Toch opnemen wel;
           bewerken: een enkele geplande timer botst niet met zichzelf (exclude_timer_id); met een tweede overlappende
           timer toont de editor wel de waarschuwing; de opnamen-tab toont de status.
  afwezig  module uit (404) of stock: opnemen werkt als stock (geen dialoog, timer wel aangemaakt), de editor en de
           opnamen-tab zijn gelijk aan stock (geen extra element).
"""

from __future__ import annotations

import json
import re
from datetime import datetime
from typing import Any

import web_smoke

PROGRAMS = {
    "p1": {"Name": "Journaal", "ChannelId": "c1", "StartDate": "2099-12-10T19:00:00.0000000Z", "EndDate": "2099-12-10T20:00:00.0000000Z"},
    "p2": {"Name": "Film", "ChannelId": "c2", "StartDate": "2099-12-10T19:30:00.0000000Z", "EndDate": "2099-12-10T21:00:00.0000000Z"},
}
STATUS = {"module": "livetv", "observed_at": "2099-01-01T00:00:00Z", "recordings": {"gepland": 1, "mislukt": 1},
          "recording_path_configured": True, "tuners": 1, "gpu_lane_slots": 0, "guide": {"source": "x", "configured": True}}


def parse(value: str) -> datetime:
    return datetime.fromisoformat(value.split(".")[0].rstrip("Z") + "+00:00")


class Mocks:
    """Stateful simulatie van de upstream-timers en het S-G4-53-contract (overlap-check, upstream_timer, exclude_timer_id)."""

    def __init__(self, module: bool, server_id: str, preset: list[str] | None = None) -> None:
        self.module, self.server_id = module, server_id
        self.timers: list[dict] = []
        self.overlap_bodies: list[dict] = []
        self.timer_posts = 0
        for pid in preset or []:
            self.add_timer(pid)

    def add_timer(self, pid: str) -> dict:
        timer = {"Id": f"t{len(self.timers) + 1}", "_pid": pid, "ServiceName": "x", "Status": "New", "Type": "Timer",
                 "PrePaddingSeconds": 0, "PostPaddingSeconds": 0, "ServerId": self.server_id, **PROGRAMS[pid]}
        self.timers.append(timer)
        return timer

    @staticmethod
    def dto(timer: dict) -> dict:
        # Zonder ProgramId opent een klik in het schema direct de opname-editor (met ProgramId het programmascherm).
        return {k: v for k, v in timer.items() if not k.startswith("_")}

    def _json(self, route, body: Any, status: int = 200) -> None:
        route.fulfill(status=status, content_type="application/json", body=json.dumps(body))

    def conflicts(self, body: dict) -> list[dict]:
        start, end = parse(body["start"]), parse(body["end"])
        found = []
        for t in self.timers:
            if t["Id"] == body.get("exclude_timer_id"):
                continue
            t_start = parse(t["StartDate"]).timestamp() - t["PrePaddingSeconds"]
            t_end = parse(t["EndDate"]).timestamp() + t["PostPaddingSeconds"]
            if t_start < end.timestamp() and start.timestamp() < t_end:
                found.append({"id": t["Id"], "title": t["Name"], "channel_id": t["ChannelId"], "tuner_id": None,
                              "start": t["StartDate"], "end": t["EndDate"], "transcode": False, "status": "gepland", "source": "upstream_timer"})
        return found

    def livetv(self, route) -> None:
        url = route.request.url.split("?")[0]
        if not self.module:
            return self._json(route, {"code": "not_found"}, 404)
        if url.endswith("/settings"):
            return self._json(route, {"tuners": [{"id": "t1", "max_concurrent": 1}]})
        if url.endswith("/overlap-check"):
            body = json.loads(route.request.post_data or "{}")
            self.overlap_bodies.append(body)
            conflicts = self.conflicts(body)
            return self._json(route, {"overlap": bool(conflicts), "conflicts": conflicts,
                                      "constraints": [{"code": "tuner_capacity", "tuner_id": body["tuner_id"], "max": 1}] if conflicts else []})
        if url.endswith("/status"):
            return self._json(route, STATUS)
        return self._json(route, {"items": [
            {"id": "a1", "title": "Journaal", "channel_id": "c1", "tuner_id": "t1", "start": "2099-12-10T19:00:00Z",
             "end": "2099-12-10T20:00:00Z", "transcode": False, "status": "gepland", "source": "plugin"},
            {"id": "a2", "title": "Sport", "channel_id": "c1", "tuner_id": "t1", "start": "2099-12-11T19:00:00Z",
             "end": "2099-12-11T20:00:00Z", "transcode": False, "status": "mislukt", "source": "plugin"}]})

    def timers_route(self, route) -> None:
        req = route.request
        path = req.url.split("?")[0]
        tail = path.split("/LiveTv/Timers", 1)[1].strip("/")
        if req.method == "POST":
            body = json.loads(req.post_data or "{}")
            if tail:  # bewerken (opslaan van de opvulminuten)
                return route.fulfill(status=204)
            self.timer_posts += 1
            pid = body.get("ProgramId") or next((k for k, v in PROGRAMS.items() if v["Name"] == body.get("Name")), "p1")
            self.add_timer(pid)
            return route.fulfill(status=204)
        if tail == "Defaults":
            pid = req.url.split("programId=")[1].split("&")[0]
            return self._json(route, {"ProgramId": pid, "ServerId": self.server_id, "PrePaddingSeconds": 0, "PostPaddingSeconds": 0, **PROGRAMS[pid]})
        if tail:
            return self._json(route, self.dto(next((t for t in self.timers if t["Id"] == tail), self.timers[0])))
        return self._json(route, {"Items": [self.dto(t) for t in self.timers], "TotalRecordCount": len(self.timers)})

    def program(self, route) -> None:
        pid = route.request.url.split("?")[0].rsplit("/", 1)[1]
        if pid not in PROGRAMS:  # bv. /LiveTv/Programs/Recommended: de echte server antwoordt
            return route.fallback()
        timer = next((t for t in self.timers if t["_pid"] == pid), None)
        item = {"Id": pid, "Type": "Program", "ServerId": self.server_id, "IsSeries": False, "ImageTags": {}, "UserData": {},
                "MediaType": "Video", "ChannelName": "Kanaal", **PROGRAMS[pid]}
        if timer:
            item.update({"TimerId": timer["Id"], "Status": "New"})
        return self._json(route, item)

    def user(self, route) -> None:
        """De beheerder krijgt Live TV-beheer (zonder tuner staat dat uit): daardoor toont upstream de opnameknop."""
        response = route.fetch()
        body = response.json()
        body.setdefault("Policy", {})["EnableLiveTvManagement"] = True
        route.fulfill(response=response, json=body)

    def install(self, context) -> None:
        context.route(re.compile(r"/Users/[0-9a-f]{32}$"), self.user)
        context.route("**/media/v1/livetv/**", self.livetv)
        context.route("**/LiveTv/Timers*", self.timers_route)
        context.route("**/LiveTv/Timers/**", self.timers_route)
        context.route(lambda url: any(url.split("?")[0].endswith(f"/Items/{p}") for p in PROGRAMS), self.program)
        context.route("**/LiveTv/Programs/*", self.program)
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


def record(page, base: str, program: str) -> None:
    """Opent het programma en klikt op de upstream-opnameknop ("Opnemen")."""
    page.goto(f"{base}/web/#/details?id={program}", wait_until="domcontentloaded")
    try:
        page.wait_for_selector(".singleRecordingButton:visible", timeout=30000)
    except Exception as exc:  # noqa: BLE001 - diagnose: wat staat er op het scherm
        seen = page.evaluate("() => ({ url: location.hash, text: document.body.innerText.slice(0, 300), rf: document.querySelector('.recordingFields') ? document.querySelector('.recordingFields').className : null })")
        raise RuntimeError(f"opnameknop niet zichtbaar: {seen}") from exc
    page.locator(".singleRecordingButton").first.click()


def dialog_text(page) -> str | None:
    """Tekst van de bevestigingsdialoog (upstream `confirm`) zodra die zichtbaar is, anders None."""
    try:
        page.wait_for_selector(".dialogContainer .dialog, .dialog.opened", timeout=4000)
    except Exception:  # noqa: BLE001 - geen dialoog binnen de wachttijd
        return None
    return page.evaluate("() => (document.querySelector('.dialogContainer .dialog, .dialog.opened') || {}).textContent || null")


def press(page, label: str) -> None:
    page.locator(".dialog button", has_text=label).first.click()
    page.wait_for_timeout(1500)


def livetv_phase(base: str, args, report, creds: dict, ids: dict, layout: str) -> None:
    from playwright.sync_api import sync_playwright

    tag = f"[{layout.capitalize()}]"
    if layout != "legacy":
        # Modern tekent Live TV met React (LibraryPage) en heeft zonder Live TV-bibliotheek geen tabs; daar is niets te beproeven.
        report.add(f"{tag} Live TV-tabs: NIET BEPROEFD in de browser (Modern-tabs zijn React; haak dekt de Legacy-tabs en de gedeelde editor)", True, "")
        return
    sid = ids["server_id"]
    with sync_playwright() as pw:
        launch: dict[str, Any] = {}
        if args.chromium:
            launch["executable_path"] = args.chromium
        browser = pw.chromium.launch(**launch)
        try:
            if args.livetv == "afwezig":
                afwezig(browser, base, creds, layout, sid, tag, report)
            else:
                plannen(browser, base, creds, layout, sid, tag, report)
                bewerken(browser, base, creds, layout, sid, tag, report)
        finally:
            browser.close()


def afwezig(browser, base, creds, layout, sid, tag, report) -> None:
    mocks = Mocks(False, sid, ["p1"])
    context, page = open_page(browser, base, creds, layout, mocks)
    try:
        record(page, base, "p2")
        text = dialog_text(page)
        report.add(f"{tag} negatief (a): module uit (404): opnemen gelijk aan stock (geen dialoog, timer wel aangemaakt)",
                   text is None and mocks.timer_posts == 1, f"dialoog={text!r} posts={mocks.timer_posts}")
        open_editor(page, base)
        page.wait_for_timeout(1500)
        state = editor_state(page)
        report.add(f"{tag} negatief (a): module uit (404): editor gelijk aan stock (geen extra element)",
                   state["dialog"] and state["extra"] == 0 and state["form"] == "BR", f"{state}")
        page.goto(f"{base}/web/#/livetv.html?tab=3", wait_until="domcontentloaded")
        page.wait_for_timeout(2500)
        status = page.evaluate("() => { const e = document.querySelector('.jlLiveTvStatus'); return e ? e.textContent : null; }")
        report.add(f"{tag} negatief (a): module uit (404): opnamen-tab gelijk aan stock (geen statusblok)", status is None, f"{status}")
    finally:
        context.close()


def plannen(browser, base, creds, layout, sid, tag, report) -> None:
    mocks = Mocks(True, sid)
    context, page = open_page(browser, base, creds, layout, mocks)
    try:
        record(page, base, "p1")
        text = dialog_text(page)
        report.add(f"{tag} EX38: 1e opname: geen waarschuwing, timer aangemaakt", text is None and mocks.timer_posts == 1,
                   f"dialoog={text!r} posts={mocks.timer_posts}")
        record(page, base, "p2")
        text = dialog_text(page)
        report.add(f"{tag} EX38: 2e overlappende opname: waarschuwing met conflict en beperking VÓÓR het aanmaken",
                   bool(text) and "Journaal" in text and "Tuner vol" in text and "Live TV-timer" in text and mocks.timer_posts == 1,
                   f"dialoog={text!r} posts={mocks.timer_posts}")
        if text:
            press(page, "Annuleren")
        report.add(f"{tag} EX38: Annuleren maakt geen timer", mocks.timer_posts == 1 and len(mocks.timers) == 1, f"posts={mocks.timer_posts}")
        record(page, base, "p2")
        if dialog_text(page):
            press(page, "Toch opnemen")
        report.add(f"{tag} EX38: Toch opnemen maakt de timer wel aan", mocks.timer_posts == 2 and len(mocks.timers) == 2, f"posts={mocks.timer_posts}")
    finally:
        context.close()


def bewerken(browser, base, creds, layout, sid, tag, report) -> None:
    for label, preset, expect_warning in (("enkele geplande timer: geen zelfconflict (exclude_timer_id)", ["p1"], False),
                                          ("twee overlappende timers: waarschuwing met het andere conflict", ["p1", "p2"], True)):
        mocks = Mocks(True, sid, preset)
        context, page = open_page(browser, base, creds, layout, mocks)
        try:
            open_editor(page, base)
            page.wait_for_timeout(1500)
            state = editor_state(page)
            sent = [b.get("exclude_timer_id") for b in mocks.overlap_bodies]
            ok = state["dialog"] and bool(sent) and all(sent) and (bool(state["warning"]) == expect_warning)
            if expect_warning:
                ok = ok and "Tuner vol" in (state["warning"] or "")
            report.add(f"{tag} bewerken, {label}", ok, f"{state} exclude_timer_id={sent}")
            if not expect_warning:
                page.goto(f"{base}/web/#/livetv.html?tab=3", wait_until="domcontentloaded")
                page.wait_for_timeout(2500)
                status = page.evaluate("() => { const e = document.querySelector('.jlLiveTvStatus'); return e ? e.textContent : null; }")
                report.add(f"{tag} opnamestatus: tellers en lijst met statussen",
                           bool(status) and "Journaal" in status and "Mislukt" in status and "Gepland: 1" in status, f"{status}")
        finally:
            context.close()
