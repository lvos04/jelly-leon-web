"""Unit-tests voor de mock van de scènezoeker in e2e/web_smoke.py (JLW-0010, B03-008), zonder Docker."""

from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "e2e"))

import web_smoke  # noqa: E402

BASE = "http://localhost:38097/media/v1/search"


class FakeRequest:
    def __init__(self, url: str) -> None:
        self.url = url


class FakeRoute:
    def __init__(self, url: str) -> None:
        self.request = FakeRequest(url)
        self.kwargs: dict = {}
        self.aborted = False

    def fulfill(self, **kwargs) -> None:
        self.kwargs = kwargs

    def abort(self) -> None:
        self.aborted = True


def call(state: dict, q: str) -> tuple[FakeRoute, list[dict]]:
    seen: list[dict] = []
    route = FakeRoute(f"{BASE}?q={q}")
    web_smoke.scenes_mock_handler(state, "item-1", seen)(route)
    return route, seen


def test_term_gives_one_hit_with_timecode_and_cue():
    route, seen = call({"mode": "aan"}, web_smoke.SCENES_TERM)
    body = json.loads(route.kwargs["body"])
    hit = body["items"][0]["hits"][0]
    assert (body["items"][0]["item_id"], hit["start_ms"], hit["text"]) == ("item-1", 65_000, web_smoke.SCENES_CUE)
    assert seen == [{"q": web_smoke.SCENES_TERM, "mode": "aan"}]


def test_probe_and_other_terms_give_empty_list():
    for q in ("ab", "niets"):
        assert json.loads(call({"mode": "aan"}, q)[0].kwargs["body"])["items"] == []


def test_error_term_gives_500():
    assert call({"mode": "aan"}, "fout")[0].kwargs["status"] == 500


def test_kid_mode_never_returns_items_even_for_the_term():
    body = json.loads(call({"mode": "kind"}, web_smoke.SCENES_TERM)[0].kwargs["body"])
    assert body["items"] == [] and body["total"] == 0


def test_network_mode_aborts():
    assert call({"mode": "netwerk"}, "ab")[0].aborted is True
