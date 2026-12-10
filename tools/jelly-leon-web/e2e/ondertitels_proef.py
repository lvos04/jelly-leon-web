"""Browserproef voor "Ondertitels (Jelly Leon)" (S-P5-120, W2) en de correctie-editor (S-P5-121, W3); B03-048/B03-049
webdeel, JLT-29 webdeel.

Aangeroepen door `web_smoke.py --ondertitels afwezig|mock` (simulator; géén echte NAS, Emby of account). De lokale
serverimage kent module Subtitles van de serverplugin niet; bij `mock` beantwoordt de browser de routes 1, 2, 3, 6, 7, 8,
9 en 10 (`/media/v1/subtitles/...`) zelf, alleen lokaal, met een STATEFUL simulatie die trouw is aan het contract van
`jelly-leon @ cf6d292dcd` (revisie en ETag `"r{rev}-v{versie}"` lopen op; 428 zonder en 412 bij een verouderde If-Match;
route 8 met `revision` en 404 bij `restore` van de huidige revisie; feedback 200 met `votes`; spoor-`kind` text/image;
taak-`phase` translate/qc; verzoeken worden geteld). Dit beproeft de webcode tegen een contracttrouwe nabootsing; de
echte plugin wordt beproefd via de web-pin in S-P5-115.

  mock     modus fork, Modern en Legacy: ingang op de detailpagina, status met reden als tekst (XSS), knoppen per recht,
           501 = uit-tekst zonder vertaalknop, taak volgen en stoppen bij sluiten, feedback één keer, Herstel zet de
           vorige revisie terug (niet bij revisie 1), editor met paginering, drie wijzigingen = nieuwe revisie, 412
           houdt de wijzigingen, sluiten met onopgeslagen wijzigingen vraagt bevestiging, >42 tekens gemarkeerd,
           woordenlijst pas na bevestiging, "Speel vanaf hier" met startPositionTicks, alleen-toetsenbord, 404
           (kind/stock) zonder ingang, geforceerde fouten in ingang en editor, en 360/390/768/1440 px zonder
           horizontale overloop.
  afwezig  stock-server of plugin zonder module (404): geen ingang en geen fout van de paginacode.
"""

from __future__ import annotations

import json
from typing import Any

import web_smoke

TR_REVIEW = "f" * 32
TR_PUBLISHED = "e" * 32
XSS = "<script>window.__jlSubXss=1</script>"
OFF_TEXT = "Vertalen staat uit op deze server. Synchroniseren en controleren werken wel."
CONFLICT_TEXT = "Iemand anders heeft dit intussen aangepast. Herlaad en probeer opnieuw."
CUE_TOTAL = 120
WIDTHS = (360, 390, 768, 1440)
ENTRY = ".jlSubtitlesEntry"
DIALOG = ".jlSubtitlesDialog"
EDITOR = ".jlSubEditor"


def cue(n: int) -> dict:
    return {"cue_id": f"c{n:04d}", "start_ms": n * 2000, "end_ms": n * 2000 + 1800, "source_text": f"Source {n}",
            "text": f"Tekst {n}", "cps": 4.0, "lines": 1, "flags": ["tps_boven_doel"] if n == 2 else [], "from_memory": n == 3}


class Mocks:
    """
    Stateful simulatie van module Subtitles (routes 1-3 en 6-10). `mode` kiest het antwoord van route 1; `review_status`
    en `revision` de begintoestand van de te beoordelen vertaling.
    """

    def __init__(self, item_id: str, mode: str = "beheer", review_status: str = "te_beoordelen", revision: int = 1) -> None:
        self.item_id = item_id.replace("-", "").lower()
        self.mode = mode
        self.revision = revision
        self.version = 1
        self.review_status = review_status
        self.job_status = 202
        self.patch_force_412 = False
        self.votes: dict[str, str] = {}
        self.requests: list[tuple[str, str, dict, str]] = []

    def etag(self) -> str:
        return f'"r{self.revision}-v{self.version}"'

    def count(self, method: str, part: str) -> int:
        return sum(1 for m, u, _h, _b in self.requests if m == method and part in u)

    def bodies(self, method: str, part: str) -> list[tuple[dict, dict]]:
        return [(h, json.loads(b or "{}")) for m, u, h, b in self.requests if m == method and part in u]

    def status(self) -> dict:
        rights = self.mode == "beheer"
        return {"item_id": self.item_id, "nl_status": "te_beoordelen", "reason_nl": f"Wacht op jou {XSS}", "wait_until": None,
                "tracks": [{"track_key": "s1", "stream_index": 2, "kind": "text", "language": "en", "origin": "extern_media",
                            "flags": [], "source_score": 0.9, "sync_verdict": "geaccepteerd"}],
                "translations": [
                    {"translation_id": TR_REVIEW, "status": self.review_status, "source_language": "en", "revision": self.revision,
                     "quality_score": 0.8, "published_track_key": None, "etag": self.etag()},
                    {"translation_id": TR_PUBLISHED, "status": "gepubliceerd", "source_language": "en", "revision": 3,
                     "quality_score": 0.95, "published_track_key": "jl1", "etag": '"r3-v1"'}],
                "engine": "klaar", "permissions": {"can_request": rights, "can_edit": rights}}

    def review(self, route, req) -> None:
        """Route 8 zoals `BeoordelingController.Beoordeel`: If-Match, `revision`; `restore` zet een eerdere revisie terug."""
        body = json.loads(req.post_data or "{}")
        decision, revision = body.get("decision"), body.get("revision")
        if decision not in ("approve", "reject", "hide", "restore") or (decision == "restore" and not isinstance(revision, int)):
            return self._json(route, {"code": "validation_error", "details": {"fouten": [{"veld": "decision", "code": "enum"}]}}, 422)
        if not req.headers.get("if-match"):
            return self._json(route, {"code": "precondition_required"}, 428)
        if req.headers.get("if-match") != self.etag():
            return self._json(route, {"code": "precondition_failed", "details": {"huidige_etag": self.etag()}}, 412)
        if decision == "restore":
            # Alleen een eerdere revisie (1 .. huidige - 1); de huidige of een onbekende geeft 404.
            if revision < 1 or revision >= self.revision:
                return self._json(route, {"code": "not_found"}, 404)
            self.revision += 1
            self.review_status = "te_beoordelen"
        else:
            if revision is not None and revision != self.revision:
                return self._json(route, {"code": "conflict", "details": {"reason": "revision_conflict"}}, 409)
            self.review_status = {"approve": "gepubliceerd", "reject": "afgekeurd", "hide": "verborgen"}[decision]
            self.version += 1
        return self._json(route, {"translation_id": TR_REVIEW, "status": self.review_status, "revision": self.revision,
                                  "etag": self.etag()}, headers={"ETag": self.etag()})

    @staticmethod
    def _json(route, body: Any, status: int = 200, headers: dict | None = None) -> None:
        route.fulfill(status=status, content_type="application/json", body=json.dumps(body), headers=headers or {})

    def handle(self, route) -> None:
        req = route.request
        url = req.url
        path = url.split("?")[0]
        self.requests.append((req.method, url, dict(req.headers), req.post_data or ""))
        if self.mode == "404":
            return self._json(route, {"code": "not_found"}, 404)
        if path.endswith(f"/items/{self.item_id}") and req.method == "GET":
            return self._json(route, self.status())
        if path.endswith("/jobs") and req.method == "POST":
            if self.job_status == 501:
                return self._json(route, {"code": "capability_unavailable", "message": "uit"}, 501)
            return self._json(route, {"job_id": "11111111-2222-4333-8444-555555555555", "status": "queued", "position": 1}, 202)
        if "/jobs/" in path:
            # Contract: `queued` met voortgang 0 tot `done`; phase is translate of qc.
            return self._json(route, {"job_id": path.rsplit("/", 1)[1], "status": "queued", "phase": "translate", "progress": 0})
        if "/translations/" in path and path.endswith("/cues") and req.method == "GET":
            query = dict(p.split("=", 1) for p in url.split("?", 1)[1].split("&")) if "?" in url else {}
            start, limit = int(query.get("cursor", "0")), int(query.get("limit", "200"))
            items = [cue(n) for n in range(start + 1, min(start + limit, CUE_TOTAL) + 1)]
            nxt = str(start + limit) if start + limit < CUE_TOTAL else None
            return self._json(route, {"revision": self.revision, "items": items, "next_cursor": nxt, "etag": self.etag()},
                              headers={"ETag": self.etag()})
        if "/translations/" in path and path.endswith("/cues") and req.method == "PATCH":
            if not req.headers.get("if-match"):
                return self._json(route, {"code": "precondition_required"}, 428)
            if self.patch_force_412 or req.headers.get("if-match") != self.etag():
                return self._json(route, {"code": "precondition_failed", "details": {"huidige_etag": '"r9-v1"'}}, 412)
            self.revision += 1
            self.review_status = "te_beoordelen"
            return self._json(route, {"translation_id": TR_REVIEW, "status": "te_beoordelen", "revision": self.revision,
                                      "quality_score": 0.91, "etag": self.etag(), "qc": {"score": 0.91, "blockers": []}})
        if path.endswith(f"/translations/{TR_REVIEW}/review") and req.method == "POST":
            return self.review(route, req)
        if path.endswith("/feedback") and req.method == "POST":
            tid = path.split("/translations/")[1].split("/")[0]
            if tid != TR_PUBLISHED and not (tid == TR_REVIEW and self.review_status == "gepubliceerd"):
                return self._json(route, {"code": "conflict", "details": {"reason": "not_published"}}, 409)
            # Eén stem per gebruiker (de proef kent één gebruiker); een nieuwe vervangt de oude.
            self.votes[tid] = json.loads(req.post_data or "{}").get("rating", "")
            return self._json(route, {"votes": {"goed": int(self.votes[tid] == "goed"), "slecht": int(self.votes[tid] == "slecht")}})
        if "/glossary/" in path:
            if req.method == "PUT":
                return self._json(route, {"scope": "server", "scope_id": "default", "terms": [], "suggestions": [],
                                          "revision": 4, "etag": '"g4"'})
            return self._json(route, {"scope": "server", "scope_id": "default",
                                      "terms": [{"source": "Leon", "target": None, "mode": "niet_vertalen", "case_sensitive": True}],
                                      "suggestions": [{"source": "Hogwarts", "target": None, "mode": "niet_vertalen", "count": 3}],
                                      "revision": 3, "etag": '"g3"'})
        return self._json(route, {"code": "not_found"}, 404)


def force_error_script(css_class: str) -> str:
    """Init-script: gooit bij het invoegen van een element met deze klasse (geforceerde fout in de fork-code)."""
    return f"""(() => {{
        const bad = n => n && n.classList && n.classList.contains({json.dumps(css_class)});
        const a = Node.prototype.appendChild;
        Node.prototype.appendChild = function (n) {{ if (bad(n)) throw new TypeError('geforceerd'); return a.call(this, n); }};
        const b = Element.prototype.append;
        Element.prototype.append = function (...n) {{ if (n.some(bad)) throw new TypeError('geforceerd'); return b.apply(this, n); }};
    }})();"""


class Session:
    """Eén browsercontext per scenario: aanmelden, detailpagina, consoleberichten en verzoeken."""

    def __init__(self, browser, base: str, creds: dict, ids: dict, layout: str, mocks: Mocks | None, init: str | None = None):
        self.base, self.ids = base, ids
        self.context = web_smoke.new_context(browser, layout, block_playback_reports=True, viewport={"width": 1440, "height": 900})
        if init:
            self.context.add_init_script(init)
        if mocks is not None:
            self.context.route("**/media/v1/subtitles/**", mocks.handle)
        self.page = self.context.new_page()
        self.page.set_default_timeout(30000)
        self.messages: list[tuple[str, str]] = []
        self.urls: list[str] = []
        self.page.on("console", lambda m: self.messages.append((m.type, m.text)))
        self.page.on("pageerror", lambda e: self.messages.append(("pageerror", str(e))))
        self.page.on("request", lambda r: self.urls.append(f"{r.url} {r.post_data or ''}"))
        web_smoke.ui_login(self.page, base, creds["admin_user"], creds["admin_password"])
        self.page.wait_for_selector("#indexPage:not(.hide)", timeout=60000)
        # Startscherm eerst laten opbouwen: upstream emby-scrollbuttons gooit 'scrollHandler is not a function' als
        # het element in hetzelfde frame wordt aangemaakt en weggehaald (ook in stock); dat is niet de fork-code.
        self.page.wait_for_load_state("networkidle")
        self.page.wait_for_timeout(1500)

    def page_errors(self) -> list[str]:
        return [t for k, t in self.messages if k == "pageerror" and t not in web_smoke.UPSTREAM_DETAIL_ERRORS]

    def details(self, expect_entry: bool = True) -> None:
        self.page.goto(f"{self.base}/web/#/details?id={self.ids['item_id']}&serverId={self.ids['server_id']}",
                       wait_until="domcontentloaded")
        self.page.locator("button.btnPlay:not(.hide)").first.wait_for(state="visible", timeout=30000)
        if expect_entry:
            self.page.locator(f"{ENTRY}:visible").first.wait_for(timeout=15000)
        else:
            self.page.wait_for_timeout(2500)

    def open_dialog(self) -> None:
        self.page.locator(f"{ENTRY}:visible").first.click()
        self.page.locator(f"{DIALOG} .jlSubStatus").wait_for(timeout=15000)

    def open_editor(self) -> None:
        self.page.locator(f"{DIALOG} .jlSubCorrect").first.click()
        self.page.locator(f"{EDITOR} .jlSubText").first.wait_for(timeout=15000)

    def count(self, selector: str) -> int:
        return self.page.locator(selector).count()

    def text(self, selector: str) -> str:
        loc = self.page.locator(selector)
        return loc.first.text_content() or "" if loc.count() else ""

    def close(self) -> None:
        self.context.close()


def wait_saved(page) -> None:
    page.wait_for_function("() => /revisie/.test((document.querySelector('.jlSubEditor .jlSubSaved') || {}).textContent || '')",
                           timeout=15000)


def review_detail(review: list[tuple[dict, dict]]) -> str:
    """Alleen body, If-Match en of er een Idempotency-Key was: nooit de volledige koppen (Authorization)."""
    return str([(b, h.get("if-match"), bool(h.get("idempotency-key"))) for h, b in review])


def pick(page, selector: str, index: int):
    return page.locator(selector).nth(index)


def ondertitels_phase(base: str, args, report, creds: dict, ids: dict, layout: str) -> None:
    from playwright.sync_api import sync_playwright

    tag = f"[{layout.capitalize()}]"
    with sync_playwright() as pw:
        launch: dict[str, Any] = {"executable_path": args.chromium} if args.chromium else {}
        browser = pw.chromium.launch(**launch)
        try:
            steps = (afwezig,) if args.ondertitels == "afwezig" else (
                dialoog, herstel, editor, rechten, uit_501, kind_404, toetsenbord, breedtes, fout_ingang, fout_editor)
            for step in steps:
                try:
                    step(browser, base, creds, ids, layout, tag, report)
                except Exception as exc:  # noqa: BLE001 - elke browserfout is een mislukte stap
                    report.add(f"{tag} ondertitels {step.__name__} zonder onverwachte fout", False,
                               f"{type(exc).__name__}: {' | '.join(str(exc).splitlines()[:8])[:700]}")
        finally:
            browser.close()


def console_report(s: Session, report, tag: str, label: str, allow_jl_warning: bool = False) -> None:
    messages = s.messages if not allow_jl_warning else [(k, t) for k, t in s.messages if not (k == "warning" and "[Jelly Leon]" in t)]
    ok, detail = web_smoke.quality_console_check(messages)
    report.add(f"{tag} {label}: geen fout van de paginacode in de console", ok, detail)


def afwezig(browser, base, creds, ids, layout, tag, report) -> None:
    s = Session(browser, base, creds, ids, layout, None)
    try:
        s.details(expect_entry=False)
        report.add(f"{tag} negatief (e): stock/plugin zonder module: geen ingang, detailpagina werkt",
                   s.count(ENTRY) == 0 and s.count("button.btnPlay:not(.hide)") >= 1, f"ingangen {s.count(ENTRY)}")
        console_report(s, report, tag, "negatief (e) stock")
    finally:
        s.close()


def dialoog(browser, base, creds, ids, layout, tag, report) -> None:
    mocks = Mocks(ids["item_id"])
    s = Session(browser, base, creds, ids, layout, mocks)
    page = s.page
    try:
        s.details()
        report.add(f"{tag} W2: één ingang 'Ondertitels (Jelly Leon)' op de detailpagina",
                   s.count(ENTRY) == 1 and "Ondertitels (Jelly Leon)" in (page.locator(ENTRY).first.get_attribute("aria-label") or ""),
                   f"ingangen {s.count(ENTRY)}")
        s.open_dialog()
        status, reason = s.text(f"{DIALOG} .jlSubStatusText"), s.text(f"{DIALOG} .jlSubReason")
        ran = page.evaluate("() => window.__jlSubXss === 1")
        report.add(f"{tag} W2 (f): status en reden; <script> in de reden als tekst, niet uitgevoerd",
                   status == "Vertaling wacht op beoordeling" and XSS in reason and not ran
                   and page.locator(f"{DIALOG} script").count() == 0, f"status {status!r} reden {reason!r} uitgevoerd {ran}")
        buttons = {name: s.count(f"{DIALOG} {sel}") for name, sel in (
            ("vertaal", ".jlSubTranslate"), ("sync", ".jlSubSync"), ("corrigeer", ".jlSubCorrect"),
            ("goedkeuren", ".jlSubReview-approve"), ("afkeuren", ".jlSubReview-reject"), ("verberg", ".jlSubReview-hide"))}
        no_restore = s.count(f"{DIALOG} .jlSubReview-restore") == 0
        report.add(f"{tag} W2: knoppen met rechten zichtbaar; geen Herstel bij revisie 1", all(buttons.values()) and no_restore,
                   f"{buttons}, herstel {not no_restore}")
        page.locator(f"{DIALOG} .jlSubReview-approve").first.click()
        page.wait_for_timeout(1500)
        review = mocks.bodies("POST", "/review")
        ok = len(review) == 1 and review[0][1].get("decision") == "approve" and review[0][0].get("if-match") == '"r1-v1"' \
            and bool(review[0][0].get("idempotency-key"))
        report.add(f"{tag} W2: Goedkeuren = POST review met If-Match en Idempotency-Key", ok, review_detail(review))
        page.locator(f"{DIALOG} .jlSubFeedbackGood").first.click()
        # Nog twee klikken direct op de knoppen (uitgeschakeld of weg): er mag geen tweede verzoek volgen.
        page.evaluate("() => document.querySelector('.jlSubtitlesDialog .jlSubFeedback').querySelectorAll('button').forEach(b => b.click())")
        page.wait_for_timeout(1000)
        thanks = s.count(f"{DIALOG} .jlSubFeedbackThanks")
        report.add(f"{tag} W2: 'Klopt deze vertaling?' één keer verstuurd met Idempotency-Key (200 met votes)",
                   mocks.count("POST", "/feedback") == 1 and bool(mocks.bodies("POST", "/feedback")[0][0].get("idempotency-key"))
                   and thanks >= 1, f"verzoeken {mocks.count('POST', '/feedback')}, bedankt {thanks}")
        page.locator(f"{DIALOG} .jlSubTranslate").first.click()
        # Contract: de taak blijft `queued` met voortgang 0 tot `done`: de wachtrijtekst, geen "0%".
        page.wait_for_function("() => /begint zodra/.test((document.querySelector('.jlSubtitlesDialog .jlSubJob') || {}).textContent || '')",
                               timeout=15000)
        polls_open = mocks.count("GET", "/jobs/")
        page.keyboard.press("Escape")
        page.wait_for_timeout(500)
        after_close = mocks.count("GET", "/jobs/")
        page.wait_for_timeout(12000)
        report.add(f"{tag} W2 (g): taak gevolgd; na sluiten geen enkel pollverzoek meer",
                   polls_open >= 1 and mocks.count("GET", "/jobs/") == after_close and s.count(DIALOG) == 0,
                   f"polls open {polls_open}, bij sluiten {after_close}, 12 s later {mocks.count('GET', '/jobs/')}")
        console_report(s, report, tag, "W2")
    finally:
        s.close()


def editor(browser, base, creds, ids, layout, tag, report) -> None:
    mocks = Mocks(ids["item_id"])
    s = Session(browser, base, creds, ids, layout, mocks)
    page = s.page
    try:
        s.details()
        s.open_dialog()
        s.open_editor()
        rows = s.count(f"{EDITOR} .jlSubCue")
        page.locator(f"{EDITOR} .jlSubNext").click()
        page.wait_for_function("() => document.querySelector('.jlSubEditor .jlSubCue') && "
                               "document.querySelector('.jlSubEditor .jlSubCue').getAttribute('data-cue') === 'c0051'")
        page.locator(f"{EDITOR} .jlSubPrev").click()
        page.wait_for_function("() => document.querySelector('.jlSubEditor .jlSubCue').getAttribute('data-cue') === 'c0001'")
        cue_urls = [u for m, u, _h, _b in mocks.requests if m == "GET" and "/cues" in u]
        report.add(f"{tag} W3: per pagina met cursor en limit (nooit alles tegelijk)",
                   rows == 50 and all("limit=50" in u for u in cue_urls) and any("cursor=50" in u for u in cue_urls),
                   f"rijen {rows}, verzoeken {[u.split('/cues')[1] for u in cue_urls]}")
        # Speel vanaf hier (schoon): startPositionTicks = start_ms * 10000 via de bestaande playbackManager.
        pick(page, f"{EDITOR} .jlSubPlay", 2).click()
        ticks = str(6000 * 10000)
        for _ in range(20):
            if any(ticks in u for u in s.urls):
                break
            page.wait_for_timeout(500)
        report.add(f"{tag} W3: 'Speel vanaf hier' start op de cue-tijd (StartTimeTicks {ticks})",
                   any(ticks in u for u in s.urls), f"verzoeken met ticks {sum(ticks in u for u in s.urls)}")
        # (d) markering vóór opslaan
        areas = page.locator(f"{EDITOR} .jlSubText")
        areas.nth(0).fill("x" * 43)
        areas.nth(1).fill("een\ntwee\ndrie")
        warn0 = pick(page, f"{EDITOR} .jlSubCue", 0).get_attribute("class") or ""
        text1 = pick(page, f"{EDITOR} .jlSubCue", 1).locator(".jlSubWarnText").text_content() or ""
        report.add(f"{tag} W3 (d): >42 tekens en een 3e regel gemarkeerd vóór opslaan, nog geen PATCH",
                   "jlSubCueWarn" in warn0 and "Meer dan 2 regels" in text1 and mocks.count("PATCH", "/cues") == 0,
                   f"klasse {warn0!r}, waarschuwing {text1!r}")
        # Drie wijzigingen (één met <script>) → nieuwe revisie en QC.
        areas.nth(0).fill("Nieuw een")
        areas.nth(1).fill(XSS)
        areas.nth(4).fill("Nieuw vijf")
        page.locator(f"{EDITOR} .jlSubOffsetPlus").click()
        page.locator(f"{EDITOR} .jlSubSave").click()
        wait_saved(page)
        patches = mocks.bodies("PATCH", "/cues")
        headers, body = patches[0] if patches else ({}, {})
        saved = s.text(f"{EDITOR} .jlSubSaved")
        report.add(f"{tag} W3: alleen de 3 gewijzigde cues via PATCH met If-Match en Idempotency-Key; nieuwe revisie en QC",
                   len(patches) == 1 and [c["cue_id"] for c in body.get("changes", [])] == ["c0001", "c0002", "c0005"]
                   and body.get("global_offset_ms") == 100 and headers.get("if-match") == '"r1-v1"'
                   and bool(headers.get("idempotency-key")) and "revisie 2" in saved and "91%" in saved,
                   f"body {body}, If-Match {headers.get('if-match')}, melding {saved!r}")
        report.add(f"{tag} W3 (c): <script> als tekst getoond en ongewijzigd verstuurd, niet uitgevoerd",
                   {"cue_id": "c0002", "text": XSS} in body.get("changes", []) and not page.evaluate("() => window.__jlSubXss === 1")
                   and page.locator(f"{EDITOR} script").count() == 0, "")
        # (a) 412 houdt de wijzigingen
        mocks.patch_force_412 = True
        page.locator(f"{EDITOR} .jlSubText").nth(3).fill("Mijn lokale wijziging")
        page.locator(f"{EDITOR} .jlSubSave").click()
        page.locator(f"{EDITOR} .jlSubError").wait_for(timeout=15000)
        error = s.text(f"{EDITOR} .jlSubError")
        kept = page.locator(f"{EDITOR} .jlSubText").nth(3).input_value()
        report.add(f"{tag} W3 (a): 412 toont exact de melding en houdt de lokale wijziging",
                   error == CONFLICT_TEXT and kept == "Mijn lokale wijziging", f"melding {error!r}, tekst {kept!r}")
        # (e) woordenlijst: zonder bevestiging niets verstuurd
        page.locator(f"{EDITOR} .jlSubSuggestion").first.check()
        page.locator(f"{EDITOR} .jlSubGlossaryApply").click()
        page.locator(f"{EDITOR} .jlSubGlossaryNo").click()
        page.wait_for_timeout(800)
        no_put = mocks.count("PUT", "/glossary/")
        page.locator(f"{EDITOR} .jlSubGlossaryApply").click()
        page.locator(f"{EDITOR} .jlSubGlossaryYes").click()
        page.wait_for_timeout(1500)
        puts = mocks.bodies("PUT", "/glossary/")
        report.add(f"{tag} W3 (e): woordenlijstvoorstel zonder bevestiging niet verstuurd; met bevestiging PUT met If-Match",
                   no_put == 0 and len(puts) == 1 and puts[0][0].get("if-match") == '"g3"'
                   and any(t["source"] == "Hogwarts" for t in puts[0][1].get("terms", [])), f"zonder {no_put}, met {len(puts)}")
        # Sluiten met onopgeslagen wijzigingen (de 412-wijziging staat nog): eerst bevestigen in de dialoog.
        page.locator(f"{EDITOR} .jlSubText").nth(3).focus()
        page.keyboard.press("Escape")
        page.locator(f"{EDITOR} .jlSubCloseConfirm").wait_for(timeout=5000)
        asked = s.count(EDITOR) == 1 and "jlSubCloseKeep" in page.evaluate(ACTIVE)
        page.keyboard.press("Enter")
        page.wait_for_timeout(300)
        kept = s.count(f"{EDITOR} .jlSubCloseConfirm") == 0 and page.locator(f"{EDITOR} .jlSubText").nth(3).input_value() == "Mijn lokale wijziging"
        page.locator(f"{EDITOR} .jlSubClose").click()
        page.locator(f"{EDITOR} .jlSubCloseDiscard").click()
        page.wait_for_timeout(800)
        report.add(f"{tag} W3: sluiten met onopgeslagen wijzigingen vraagt bevestiging (Verder bewerken / Sluiten en weggooien)",
                   asked and kept and s.count(EDITOR) == 0 and s.count(DIALOG) == 1,
                   f"gevraagd {asked}, behouden {kept}, editors {s.count(EDITOR)}")
        console_report(s, report, tag, "W3")
    finally:
        s.close()


def herstel(browser, base, creds, ids, layout, tag, report) -> None:
    mocks = Mocks(ids["item_id"], review_status="verborgen", revision=2)
    s = Session(browser, base, creds, ids, layout, mocks)
    page = s.page
    try:
        s.details()
        s.open_dialog()
        page.locator(f"{DIALOG} .jlSubReview-restore").first.click()
        page.locator(f"{DIALOG} .jlSubDone").wait_for(timeout=15000)
        review = mocks.bodies("POST", "/review")
        ok = len(review) == 1 and review[0][1] == {"decision": "restore", "revision": 1} and review[0][0].get("if-match") == '"r2-v1"' \
            and mocks.revision == 3 and s.count(f"{DIALOG} .jlSubError") == 0
        report.add(f"{tag} W2: Herstel zet de vorige revisie terug (restore revisie 1 bij revisie 2, If-Match)", ok,
                   f"{review_detail(review)}, revisie nu {mocks.revision}")
        console_report(s, report, tag, "W2 herstel")
    finally:
        s.close()


def rechten(browser, base, creds, ids, layout, tag, report) -> None:
    mocks = Mocks(ids["item_id"], "kijker")
    s = Session(browser, base, creds, ids, layout, mocks)
    page = s.page
    try:
        s.details()
        s.open_dialog()
        found = page.evaluate("""() => Array.from(document.querySelectorAll('.jlSubtitlesDialog button'))
            .filter(b => !b.classList.contains('btnCancel') && !b.classList.contains('jlSubFeedbackGood')
                         && !b.classList.contains('jlSubFeedbackBad')).map(b => b.className)""")
        report.add(f"{tag} W2 (a): zonder rechten geen actieknoppen (alleen sluiten en feedback)",
                   not [c for c in found if "jlSub" in c], f"{found}")
        page.keyboard.press("Escape")
        page.goto(f"{base}/web/#/details?id={ids['item_id']}&serverId={ids['server_id']}&jlSubEditor={TR_REVIEW}",
                  wait_until="domcontentloaded")
        page.wait_for_timeout(2500)
        page.goto(f"{base}/web/#/jellyleon/ondertitels/editor?translationId={TR_REVIEW}", wait_until="domcontentloaded")
        page.wait_for_timeout(2500)
        report.add(f"{tag} W3 (b): zonder recht geen editor, ook niet via een direct adres",
                   s.count(EDITOR) == 0 and mocks.count("GET", "/cues") == 0, f"editors {s.count(EDITOR)}, cue-verzoeken {mocks.count('GET', '/cues')}")
    finally:
        s.close()


def uit_501(browser, base, creds, ids, layout, tag, report) -> None:
    mocks = Mocks(ids["item_id"])
    mocks.job_status = 501
    s = Session(browser, base, creds, ids, layout, mocks)
    page = s.page
    try:
        s.details()
        s.open_dialog()
        page.locator(f"{DIALOG} .jlSubTranslate").first.click()
        page.wait_for_function("() => !document.querySelector('.jlSubtitlesDialog .jlSubTranslate')", timeout=15000)
        body = s.text(DIALOG)
        report.add(f"{tag} W2 (c): 501 toont de uit-tekst en geen vertaalknop",
                   OFF_TEXT in body and s.count(f"{DIALOG} .jlSubTranslate") == 0, f"vertaalknoppen {s.count(f'{DIALOG} .jlSubTranslate')}")
        console_report(s, report, tag, "W2 501")
    finally:
        s.close()


def kind_404(browser, base, creds, ids, layout, tag, report) -> None:
    mocks = Mocks(ids["item_id"], "404")
    s = Session(browser, base, creds, ids, layout, mocks)
    try:
        s.details(expect_entry=False)
        report.add(f"{tag} W2 (b)/(e): 404 (kindprofiel of stock-server) geeft geen ingang, detailpagina werkt",
                   s.count(ENTRY) == 0 and s.count("button.btnPlay:not(.hide)") >= 1 and mocks.count("GET", "/items/") >= 1,
                   f"ingangen {s.count(ENTRY)}, verzoeken {mocks.count('GET', '/items/')}")
        console_report(s, report, tag, "W2 404")
    finally:
        s.close()


ACTIVE = "() => { const a = document.activeElement; return a ? (a.className || a.tagName) + '' : ''; }"


TRAIL: list[str] = []


def tab_to(page, css_class: str, limit: int = 150) -> bool:
    TRAIL.clear()
    for _ in range(limit):
        page.keyboard.press("Tab")
        active = page.evaluate(ACTIVE)
        TRAIL.append(active[-30:])
        if css_class in active:
            return True
    return False


def toetsenbord(browser, base, creds, ids, layout, tag, report) -> None:
    mocks = Mocks(ids["item_id"])
    s = Session(browser, base, creds, ids, layout, mocks)
    page = s.page
    try:
        s.details()
        page.evaluate("() => document.activeElement && document.activeElement.blur()")
        reached = tab_to(page, "jlSubtitlesEntry")
        page.keyboard.press("Enter")
        page.locator(f"{DIALOG} .jlSubStatus").wait_for(timeout=15000)
        inside = []
        for _ in range(30):
            page.keyboard.press("Tab")
            inside.append(page.evaluate("() => !!document.activeElement.closest('.jlSubtitlesDialog')"))
        to_correct = tab_to(page, "jlSubCorrect", 40)
        page.keyboard.press("Enter")
        try:
            page.locator(f"{EDITOR} .jlSubText").first.wait_for(timeout=15000)
        except Exception:  # noqa: BLE001 - diagnose in het rapport
            report.add(f"{tag} W3 (f): alleen toetsenbord", False,
                       f"editor niet geopend: ingang {reached}, binnen W2 {inside}, corrigeer {to_correct}, "
                       f"focus {page.evaluate(ACTIVE)!r}, dialogen {s.count('.jlSubDialog')}, editor "
                       + page.evaluate("""() => { const e = document.querySelector('.jlSubEditor');
                           return e ? e.className + ' | tekstvakken ' + e.querySelectorAll('.jlSubText').length + ' | '
                               + (e.textContent || '').slice(0, 200) : 'geen'; }"""))
            return
        to_text = tab_to(page, "jlSubText", 40)
        text_trail = list(TRAIL)
        page.keyboard.type("Via het toetsenbord")
        to_save = tab_to(page, "jlSubSave", 400)
        page.keyboard.press("Enter")
        try:
            wait_saved(page)
        except Exception:  # noqa: BLE001 - diagnose in het rapport
            report.add(f"{tag} W3 (f): alleen toetsenbord", False,
                       f"niet opgeslagen: tekst {to_text} {text_trail[:25]}, opslaan {to_save}, focus {page.evaluate(ACTIVE)!r}, "
                       f"status {s.text(f'{EDITOR} .jlSubEditorStatus')!r}, PATCH {[b for _h, b in mocks.bodies('PATCH', '/cues')]}")
            return
        trapped = []
        for _ in range(20):
            page.keyboard.press("Shift+Tab")
            trapped.append(page.evaluate("() => !!document.activeElement.closest('.jlSubEditor')"))
        page.keyboard.press("Escape")
        page.wait_for_timeout(800)
        back_correct = "jlSubCorrect" in page.evaluate(ACTIVE) and s.count(EDITOR) == 0 and s.count(DIALOG) == 1
        page.keyboard.press("Escape")
        page.wait_for_timeout(800)
        back_entry = "jlSubtitlesEntry" in page.evaluate(ACTIVE) and s.count(DIALOG) == 0
        patches = mocks.bodies("PATCH", "/cues")
        ok = all((reached, all(inside), to_correct, to_text, to_save, all(trapped), back_correct, back_entry)) \
            and len(patches) == 1 and patches[0][1]["changes"][0]["text"].endswith("Via het toetsenbord")
        report.add(f"{tag} W3 (f): alleen toetsenbord: ingang, dialoog, editor, opslaan; focus blijft binnen; focus terug bij sluiten",
                   ok, f"ingang {reached}, binnen W2 {all(inside)}, corrigeer {to_correct}, tekst {to_text}, opslaan {to_save}, "
                       f"binnen editor {all(trapped)}, terug corrigeer {back_correct}, terug ingang {back_entry}, PATCH {len(patches)}")
    finally:
        s.close()


def breedtes(browser, base, creds, ids, layout, tag, report) -> None:
    mocks = Mocks(ids["item_id"])
    s = Session(browser, base, creds, ids, layout, mocks)
    page = s.page
    try:
        for width in WIDTHS:
            page.set_viewport_size({"width": width, "height": 800})
            s.details()
            s.open_dialog()
            ok_dialog, detail_dialog = web_smoke.has_no_horizontal_overflow(page)
            s.open_editor()
            ok_editor, detail_editor = web_smoke.has_no_horizontal_overflow(page)
            fits = page.evaluate("""() => { const d = document.querySelector('.jlSubEditor'); const t = d.querySelector('.jlSubText');
                const r = t.getBoundingClientRect();
                return d.scrollWidth <= d.clientWidth + 1 && r.width >= 120 && r.right <= window.innerWidth + 1; }""")
            report.add(f"{tag} {width} px: dialoog en editor bruikbaar zonder horizontale overloop",
                       ok_dialog and ok_editor and fits, f"dialoog {detail_dialog}; editor {detail_editor}; tekstvak past {fits}")
            page.keyboard.press("Escape")
            page.wait_for_timeout(400)
            page.keyboard.press("Escape")
            page.wait_for_timeout(400)
    finally:
        s.close()


def fout_ingang(browser, base, creds, ids, layout, tag, report) -> None:
    mocks = Mocks(ids["item_id"])
    s = Session(browser, base, creds, ids, layout, mocks, init=force_error_script("jlSubtitlesEntry"))
    try:
        s.details(expect_entry=False)
        pageerrors = s.page_errors()
        report.add(f"{tag} W2 (d): geforceerde fout in de ingang laat de detailpagina werken",
                   s.count(ENTRY) == 0 and s.count("button.btnPlay:not(.hide)") >= 1 and not pageerrors,
                   f"ingangen {s.count(ENTRY)}, paginafouten {pageerrors[:2]}")
        console_report(s, report, tag, "W2 (d)", allow_jl_warning=True)
    finally:
        s.close()


def fout_editor(browser, base, creds, ids, layout, tag, report) -> None:
    mocks = Mocks(ids["item_id"])
    s = Session(browser, base, creds, ids, layout, mocks, init=force_error_script("jlSubTableWrap"))
    page = s.page
    try:
        s.details()
        s.open_dialog()
        page.locator(f"{DIALOG} .jlSubCorrect").first.click()
        page.locator(f"{DIALOG} .jlSubError").wait_for(timeout=15000)
        page.keyboard.press("Escape")
        page.wait_for_timeout(800)
        pageerrors = s.page_errors()
        report.add(f"{tag} W3 (g): geforceerde fout in de editor: geen editor, melding in W2, detailpagina werkt",
                   s.count(EDITOR) == 0 and s.count("button.btnPlay:not(.hide)") >= 1 and s.count(ENTRY) == 1 and not pageerrors,
                   f"editors {s.count(EDITOR)}, ingang {s.count(ENTRY)}, paginafouten {pageerrors[:2]}")
    finally:
        s.close()

