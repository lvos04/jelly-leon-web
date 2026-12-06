"""Unit-tests voor de apparaatprofiel- en probe-controles in e2e/web_smoke.py (JLW-0008, B03-065), zonder Docker."""

from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "e2e"))

import web_smoke  # noqa: E402


class FakeRequest:
    def __init__(self, method: str, url: str, headers: dict | None = None, body: object | None = None) -> None:
        self.method = method
        self.url = url
        self.headers = headers or {}
        raw = body if isinstance(body, str) else (json.dumps(body) if body is not None else "")
        self.post_data = raw
        self.post_data_buffer = raw.encode("utf-8") if raw else None


class FakeRoute:
    def __init__(self, request: FakeRequest) -> None:
        self.request = request
        self.kwargs: dict = {}

    def fulfill(self, **kwargs) -> None:
        self.kwargs = kwargs


def test_device_advice_mock_handler_modes():
    seen: list[dict] = []
    state = {"mode": "beperking", "probe_requested": True}
    handler = web_smoke.device_advice_mock_handler(state, seen)

    r1 = FakeRoute(FakeRequest("GET", "http://localhost:8096/media/v1/devices/self/advice?role=jelly_leon_web"))
    handler(r1)
    assert r1.kwargs["status"] == 200
    body = json.loads(r1.kwargs["body"])
    assert body["advice_active"] is True
    assert body["probe_requested"] is True
    assert any(r["kind"] == "enable" and r["state"] == "voorgesteld" for r in body["rules"])
    assert any(r["kind"] == "restrict" and r["scope"].get("audio_codec") == "flac" for r in body["rules"])

    for mode, expected_status in (("501", 501), ("404", 404)):
        state["mode"] = mode
        route = FakeRoute(FakeRequest("GET", "http://localhost:8096/media/v1/devices/self/advice"))
        handler(route)
        assert route.kwargs["status"] == expected_status

    state["mode"] = "uit"
    r_uit = FakeRoute(FakeRequest("GET", "http://localhost:8096/media/v1/devices/self/advice"))
    handler(r_uit)
    assert r_uit.kwargs["status"] == 200
    assert json.loads(r_uit.kwargs["body"])["advice_active"] is False
    assert len(seen) == 4


def test_device_probe_mock_handler_en_extract_audio_containers():
    seen_probes: list[dict] = []
    handler = web_smoke.device_probe_mock_handler(seen_probes)
    probe_payload = {
        "suite_version": "1.0",
        "client": {"role": "jelly_leon_web", "layout": "modern"},
        "results": [],
        "measured_at": "2026-12-06T10:00:00Z",
    }
    req = FakeRequest(
        "PUT",
        "http://localhost:8096/media/v1/devices/self/probe",
        headers={"idempotency-key": "11111111-1111-4111-8111-111111111111"},
        body=probe_payload,
    )
    route = FakeRoute(req)
    handler(route)
    assert route.kwargs["status"] == 202
    assert len(seen_probes) == 1
    assert seen_probes[0]["idempotency_key"] == "11111111-1111-4111-8111-111111111111"
    assert 0 < seen_probes[0]["size_bytes"] <= web_smoke.MAX_DEVICE_PROBE_BYTES

    containers = web_smoke.extract_audio_containers(
        "http://localhost:8096/Audio/abc/universal?Container=opus,mp3,flac,wav&UserId=1"
    )
    assert containers == ["opus", "mp3", "flac", "wav"]
    assert web_smoke.extract_audio_containers("http://localhost:8096/Users/Me") is None


def test_device_profile_checks():
    upstream_url = "http://localhost:8096/Audio/abc/universal?Container=opus,mp3,flac,wav"
    restricted_url = "http://localhost:8096/Audio/abc/universal?Container=opus,mp3,wav"

    ok, _ = web_smoke.device_profile_absent_check([], [upstream_url], 200)
    assert ok
    assert not web_smoke.device_profile_absent_check([{"method": "PUT"}], [upstream_url], 200)[0]
    assert not web_smoke.device_profile_absent_check([], [restricted_url], 200)[0]

    good_advice = [{"url": "http://localhost/media/v1/devices/self/advice?role=jelly_leon_web&client_version=12.4.0"}]
    good_probe = [{
        "method": "PUT",
        "idempotency_key": "abc",
        "size_bytes": 512,
        "body": {"suite_version": "1.0", "client": {"role": "jelly_leon_web", "layout": "legacy"}},
    }]
    ok, _ = web_smoke.device_profile_mock_check(
        "legacy", good_advice, good_probe, [restricted_url], ["jellyfin_credentials"]
    )
    assert ok

    # Negatieve gevallen: flac blijft staan of probe-opslag gelekt
    assert not web_smoke.device_profile_mock_check("legacy", good_advice, good_probe, [upstream_url], [])[0]
    assert not web_smoke.device_profile_mock_check(
        "legacy", good_advice, good_probe, [restricted_url], ["jl_probe_measurements"]
    )[0]

    # Officiële-app-bewaking: 0 verzoeken, exact NativeShell-profiel behouden
    native_url = "http://localhost:8096/Audio/abc/universal?Container=wav,flac|flac"
    assert web_smoke.official_app_guard_check([], [native_url])[0]
    assert not web_smoke.official_app_guard_check(["http://localhost/media/v1/devices/self/advice"], [native_url])[0]
    assert not web_smoke.official_app_guard_check([], [restricted_url])[0]
