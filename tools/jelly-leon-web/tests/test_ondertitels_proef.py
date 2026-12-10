"""Unit-tests voor de simulatie in e2e/ondertitels_proef.py (S-P5-120/121) en de vlag --ondertitels, zonder browser."""

from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "e2e"))

import ondertitels_proef as proef  # noqa: E402
import web_smoke  # noqa: E402

ITEM = "a1b2c3d4-e5f6-0718-293a-4b5c6d7e8f90"
PLAIN = ITEM.replace("-", "")
BASE = "http://localhost:1/media/v1/subtitles"


class FakeRequest:
    def __init__(self, method: str, url: str, headers: dict | None = None, body: dict | None = None) -> None:
        self.method, self.url, self.headers = method, url, headers or {}
        self.post_data = json.dumps(body) if body is not None else None


class FakeRoute:
    def __init__(self, request: FakeRequest) -> None:
        self.request = request
        self.status = 0
        self.body: dict = {}

    def fulfill(self, status: int, content_type: str, body: str, headers: dict) -> None:  # noqa: ARG002
        self.status, self.body = status, json.loads(body)


def call(mocks: proef.Mocks, method: str, path: str, headers: dict | None = None, body: dict | None = None) -> FakeRoute:
    route = FakeRoute(FakeRequest(method, f"{BASE}{path}", headers, body))
    mocks.handle(route)
    return route


def test_status_has_rights_only_for_manager_and_reason_carries_script():
    manager = call(proef.Mocks(ITEM), "GET", f"/items/{PLAIN}").body
    viewer = call(proef.Mocks(ITEM, "kijker"), "GET", f"/items/{PLAIN}").body
    assert manager["permissions"] == {"can_request": True, "can_edit": True}
    assert viewer["permissions"] == {"can_request": False, "can_edit": False}
    assert proef.XSS in manager["reason_nl"]
    assert manager["item_id"] == PLAIN


def test_mode_404_answers_every_route_with_404():
    mocks = proef.Mocks(ITEM, "404")
    assert call(mocks, "GET", f"/items/{PLAIN}").status == 404
    assert call(mocks, "POST", f"/items/{PLAIN}/jobs", body={}).status == 404


def test_cues_are_paged_with_cursor_and_limit():
    mocks = proef.Mocks(ITEM)
    first = call(mocks, "GET", f"/translations/{proef.TR_REVIEW}/cues?limit=50").body
    last = call(mocks, "GET", f"/translations/{proef.TR_REVIEW}/cues?cursor=100&limit=50").body
    assert len(first["items"]) == 50 and first["next_cursor"] == "50"
    assert len(last["items"]) == 20 and last["next_cursor"] is None
    assert last["items"][0]["cue_id"] == "c0101"


def test_patch_needs_current_etag_and_raises_revision():
    mocks = proef.Mocks(ITEM)
    path = f"/translations/{proef.TR_REVIEW}/cues"
    stale = call(mocks, "PATCH", path, {"if-match": '"r0-v1"'}, {"changes": []})
    assert stale.status == 412 and mocks.revision == 1
    ok = call(mocks, "PATCH", path, {"if-match": '"r1-v1"'}, {"changes": []})
    assert ok.status == 200 and ok.body["revision"] == 2 and ok.body["etag"] == '"r2-v1"'
    mocks.patch_force_412 = True
    assert call(mocks, "PATCH", path, {"if-match": '"r2-v1"'}, {"changes": []}).status == 412
    assert mocks.count("PATCH", "/cues") == 3


def test_job_501_when_translation_is_off():
    mocks = proef.Mocks(ITEM)
    mocks.job_status = 501
    route = call(mocks, "POST", f"/items/{PLAIN}/jobs", body={"mode": "translate"})
    assert route.status == 501 and route.body["code"] == "capability_unavailable"


def test_force_error_script_targets_only_the_given_class():
    script = proef.force_error_script("jlSubtitlesEntry")
    assert '"jlSubtitlesEntry"' in script and "appendChild" in script and "append" in script


def test_flag_mock_requires_fork_mode():
    assert web_smoke.main(["--modus", "stock", "--ondertitels", "mock"]) == 3


def test_flag_is_parsed():
    args = web_smoke.build_parser().parse_args(["--ondertitels", "afwezig"])
    assert args.ondertitels == "afwezig"
    assert web_smoke.build_parser().parse_args([]).ondertitels is None


def test_review_restore_follows_the_contract():
    """Route 8 zoals `jelly-leon @ cf6d292dcd`: restore alleen naar een eerdere revisie; de huidige geeft 404."""
    mocks = proef.Mocks(ITEM, review_status="verborgen", revision=2)
    path = f"/translations/{proef.TR_REVIEW}/review"
    assert call(mocks, "POST", path, {}, {"decision": "restore", "revision": 1}).status == 428
    assert call(mocks, "POST", path, {"if-match": '"r1-v1"'}, {"decision": "restore", "revision": 1}).status == 412
    assert call(mocks, "POST", path, {"if-match": '"r2-v1"'}, {"decision": "restore"}).status == 422
    for revision in (0, 2, 3):
        assert call(mocks, "POST", path, {"if-match": '"r2-v1"'}, {"decision": "restore", "revision": revision}).status == 404
    ok = call(mocks, "POST", path, {"if-match": '"r2-v1"'}, {"decision": "restore", "revision": 1})
    assert ok.status == 200 and ok.body["revision"] == 3 and ok.body["status"] == "te_beoordelen"


def test_review_approve_publishes_and_changes_the_etag():
    mocks = proef.Mocks(ITEM)
    path = f"/translations/{proef.TR_REVIEW}/review"
    assert call(mocks, "POST", path, {"if-match": '"r1-v1"'}, {"decision": "approve", "revision": 2}).status == 409
    ok = call(mocks, "POST", path, {"if-match": '"r1-v1"'}, {"decision": "approve"})
    assert ok.status == 200 and ok.body["status"] == "gepubliceerd" and ok.body["etag"] == '"r1-v2"'
    assert call(mocks, "POST", path, {"if-match": '"r1-v1"'}, {"decision": "hide"}).status == 412


def test_feedback_answers_votes_and_needs_a_published_translation():
    mocks = proef.Mocks(ITEM)
    ok = call(mocks, "POST", f"/translations/{proef.TR_PUBLISHED}/feedback", body={"rating": "goed"})
    assert ok.status == 200 and ok.body == {"votes": {"goed": 1, "slecht": 0}}
    refused = call(mocks, "POST", f"/translations/{proef.TR_REVIEW}/feedback", body={"rating": "goed"})
    assert refused.status == 409 and refused.body["details"]["reason"] == "not_published"


def test_enums_follow_the_contract():
    mocks = proef.Mocks(ITEM)
    status = call(mocks, "GET", f"/items/{PLAIN}").body
    assert {t["kind"] for t in status["tracks"]} <= {"text", "image"}
    job = call(mocks, "GET", "/jobs/11111111-2222-4333-8444-555555555555").body
    assert job["phase"] in ("translate", "qc") and job["status"] == "queued" and job["progress"] == 0


def test_review_detail_never_shows_the_authorization_header():
    detail = proef.review_detail([({"authorization": "MediaBrowser Token=geheim", "if-match": '"r2-v1"', "idempotency-key": "k"},
                                   {"decision": "restore", "revision": 1})])
    assert "geheim" not in detail and '"r2-v1"' in detail and "restore" in detail
