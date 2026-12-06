"""Unit-tests voor de controles van het scherm "Dit apparaat" in e2e/web_smoke.py (JLW-0010, B03-066), zonder Docker."""

from __future__ import annotations

import json
import uuid
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "e2e"))

import web_smoke  # noqa: E402

BASE = "http://localhost:38097/media/v1/devices/self"


class FakeRequest:
    def __init__(self, method: str, url: str, headers: dict | None = None, body: object | None = None) -> None:
        self.method = method
        self.url = url
        self.headers = headers or {}
        self.post_data = json.dumps(body) if body is not None else None


class FakeRoute:
    def __init__(self, request: FakeRequest) -> None:
        self.request = request
        self.kwargs: dict = {}
        self.fell_back = False

    def fulfill(self, **kwargs) -> None:
        self.kwargs = kwargs

    def fallback(self) -> None:
        self.fell_back = True


def call(handler, method: str, url: str, headers: dict | None = None, body: object | None = None) -> FakeRoute:
    route = FakeRoute(FakeRequest(method, url, headers, body))
    handler(route)
    return route


def test_mock_answers_e6_and_kid_view_without_stats():
    state: dict = {"kid": False}
    seen: list[dict] = []
    handler = web_smoke.device_self_mock_handler(state, seen)
    adult = call(handler, "GET", BASE)
    assert adult.kwargs["status"] == 200
    assert adult.kwargs["headers"] == {"ETag": '"v3"'}
    body = json.loads(adult.kwargs["body"])
    assert "stats" in body and [r["state"] for r in body["rules"]] == ["voorgesteld", "actief"]
    assert "capabilities" not in body
    state["kid"] = True
    assert "stats" not in json.loads(call(handler, "GET", BASE).kwargs["body"])


def test_mock_lets_e1_and_e2_through_to_the_server():
    seen: list[dict] = []
    handler = web_smoke.device_self_mock_handler({}, seen)
    assert call(handler, "GET", f"{BASE}/advice?role=jelly_leon_web").fell_back
    assert call(handler, "PUT", f"{BASE}/probe").fell_back
    assert seen == []


def test_requests_check_accepts_contract_e7_and_e8():
    seen: list[dict] = []
    handler = web_smoke.device_self_mock_handler({}, seen)
    key = str(uuid.uuid4())
    call(handler, "POST", f"{BASE}/rules/r-2/decision", {"if-match": '"r2"', "idempotency-key": key},
         {"decision": "reject"})
    call(handler, "POST", f"{BASE}/reset", {"idempotency-key": key}, {"confirm": True})
    ok, detail = web_smoke.device_requests_check(seen)
    assert ok, detail


def test_requests_check_rejects_missing_if_match_extra_e8b_and_no_confirm():
    good = {"method": "POST", "tail": "/rules/r-2/decision", "body": {"decision": "reject"}, "if_match": '"r2"',
            "idempotency_key": str(uuid.uuid4())}
    reset = {"method": "POST", "tail": "/reset", "body": {"confirm": True}, "if_match": "", "idempotency_key": "k"}
    assert web_smoke.device_requests_check([good, reset])[0]
    assert not web_smoke.device_requests_check([{**good, "if_match": ""}, reset])[0]
    assert not web_smoke.device_requests_check([good])[0]
    assert not web_smoke.device_requests_check([good, reset, {**reset, "tail": "/correction"}])[0]
    assert not web_smoke.device_requests_check([good, {**reset, "body": {}}])[0]


def test_storage_check_only_allows_the_local_opt_in():
    before = ["jellyfin_credentials"]
    assert web_smoke.device_storage_check(before, before + ["jl_device_client_advice:abc", "enableNextVideoInfoOverlay"])[0]
    assert not web_smoke.device_storage_check(before, before + ["jl_device_caps"])[0]
    assert not web_smoke.device_storage_check(before, before + ["jellyLeon.device"])[0]


def test_parser_option_and_stock_guard():
    args = web_smoke.build_parser().parse_args(["--dit-apparaat", "mock"])
    assert args.this_device == "mock"
    assert web_smoke.main(["--modus", "stock", "--dit-apparaat", "mock"]) == 3
