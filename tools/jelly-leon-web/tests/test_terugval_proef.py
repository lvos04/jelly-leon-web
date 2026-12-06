"""Unit-tests voor e2e/terugval_proef.py (S-G4-22, JLT-41), zonder Docker en zonder browser."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "e2e"))

import terugval_proef as tp  # noqa: E402
import web_smoke  # noqa: E402


class FakeRequest:
    def __init__(self, method: str, url: str, body: object | None = None, headers: dict | None = None) -> None:
        self.method = method
        self.url = url
        self.post_data_json = body
        self.headers = headers or {}


class FakeRoute:
    def __init__(self, request: FakeRequest) -> None:
        self.request = request
        self.kwargs: dict = {}
        self.continued = False
        self.aborted = False

    def fulfill(self, **kwargs) -> None:
        self.kwargs = kwargs

    def continue_(self) -> None:
        self.continued = True

    def abort(self) -> None:
        self.aborted = True


def test_p95_uses_nearest_rank_and_none_without_samples():
    assert tp.p95([]) is None
    assert tp.p95([5.0]) == 5.0
    assert tp.p95([float(v) for v in range(1, 21)]) == 19.0  # ceil(0.95 * 20) = 19e waarde
    assert tp.p95([1.0, 2.0, 3.0, 4.0, 99.0]) == 99.0  # bij n=5 is p95 de hoogste meting


@pytest.mark.parametrize(("samples", "expected_n", "ok"), [
    ([9000.0, 10000.0, 11000.0, 11500.0, 11900.0], 5, True),
    ([9000.0, 10000.0, 11000.0, 11500.0, 12100.0], 5, False),  # één trage poging bij n=5 is p95
    ([], 5, False),  # V-005: geen meting is mislukt
    ([9000.0, 9000.0], 5, False),  # een ontbrekende meting telt als mislukt
    ([], 0, False),
])
def test_timing_check(samples, expected_n, ok):
    result, detail = tp.timing_check(samples, expected_n)
    assert result is ok
    assert f"n={len(samples)} van {expected_n}" in detail


def test_patch_config_adds_plugin_once_and_keeps_upstream_plugins():
    raw = json.dumps({"plugins": ["htmlVideoPlayer/plugin"], "menuLinks": []}).encode()
    patched = json.loads(tp.patch_config(raw))
    assert patched["plugins"] == ["htmlVideoPlayer/plugin", tp.PLUGIN_SPEC]
    assert json.loads(tp.patch_config(json.dumps(patched).encode()))["plugins"].count(tp.PLUGIN_SPEC) == 1


@pytest.mark.parametrize(("url", "direct"), [
    ("http://x/Videos/abc/stream.mp4?Static=true&mediaSourceId=abc", True),
    ("http://x/Videos/abc/stream?static=true", True),
    ("http://x/videos/abc/master.m3u8?VideoCodec=h264", False),
    ("http://x/videos/abc/hls1/main/0.mp4", False),
    ("http://x/Audio/abc/stream?static=true", False),
])
def test_is_direct_stream(url, direct):
    assert tp.is_direct_stream(url) is direct


def test_feedback_check_accepts_exact_body_and_rejects_title_or_extra_fields():
    good = {"play_session_id": "ps-1", "aspect": "picture", "verdict": "problem"}
    assert tp.feedback_check(good, "ps-1", ["Jelly Leon Terugvalfilm"])[0]
    assert not tp.feedback_check(dict(good, title="x"), "ps-1", [])[0]
    assert not tp.feedback_check(dict(good, verdict="Jelly Leon Terugvalfilm (2026).mp4"), "ps-1",
                                 ["Jelly Leon Terugvalfilm (2026).mp4"])[0]
    assert not tp.feedback_check(good, "ps-2", [])[0]
    assert not tp.feedback_check(None, "ps-1", [])[0]


def test_mocks_answer_e3_e4_e5_and_record_without_network():
    mocks = tp.Mocks()
    e3 = FakeRoute(FakeRequest("POST", "http://x/media/v1/playback/outcomes", {"outcome": "ok", "fallback_from": "DirectPlay"},
                               {"idempotency-key": "k1"}))
    mocks.playback(e3)
    assert e3.kwargs["status"] == 202
    e5 = FakeRoute(FakeRequest("GET", "http://x/media/v1/playback/sessions/ps%201/explain"))
    mocks.playback(e5)
    explain = json.loads(e5.kwargs["body"])
    assert explain["play_session_id"] == "ps 1" and explain["quality_label"]["code"] == "software_transcode"
    assert [s["kind"] for s in mocks.seen] == ["outcome", "explain"]
    assert mocks.fallback_ok() is mocks.seen[0]


def test_mocks_e1_off_answers_404_and_hang_holds_direct_play():
    mocks = tp.Mocks()
    mocks.e1 = "404"
    route = FakeRoute(FakeRequest("GET", "http://x/media/v1/devices/self/advice"))
    mocks.advice(route)
    assert route.kwargs["status"] == 404
    held = FakeRoute(FakeRequest("GET", "http://x/Videos/a/stream.mp4?Static=true"))
    mocks.hang = True
    mocks.stream(held)
    assert not held.continued and not held.kwargs and len(mocks.hung) == 1
    mocks.release()
    assert held.aborted and not mocks.hung
    passed = FakeRoute(FakeRequest("GET", "http://x/Videos/a/stream.mp4?Static=true"))
    mocks.hang = False
    mocks.stream(passed)
    assert passed.continued


def test_parser_and_main_guard_playback_mode():
    args = web_smoke.build_parser().parse_args(["--afspelen", "mock", "--terugval-runs", "3"])
    assert args.playback == "mock" and args.fallback_runs == 3
    assert web_smoke.main(["--modus", "stock", "--afspelen", "mock"]) == 3
    assert web_smoke.main(["--afspelen", "mock", "--url", "http://localhost:1"]) == 3


def test_summary_combines_layouts():
    report = web_smoke.Report(mode="fork", base_url="http://localhost", image="x")
    report.facts["jlt41_terugval_ms"] = {"modern": [9000, 9500], "legacy": [10000]}
    tp.summary(report)
    assert report.facts["jlt41"] == {"n": 3, "p95_ms": 10000, "max_ms": 10000, "grens_ms": 12000}
