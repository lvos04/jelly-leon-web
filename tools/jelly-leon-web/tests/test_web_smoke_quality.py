"""Unit-tests voor de controle van het kwaliteitslabel in e2e/web_smoke.py (JLW-0007, B03-057 W4), zonder browser."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "e2e"))

import web_smoke  # noqa: E402


class FakeLocator:
    def __init__(self, count: int, text: str = "") -> None:
        self._count, self._text = count, text

    def count(self) -> int:
        return self._count

    @property
    def first(self) -> FakeLocator:
        return self

    def inner_text(self) -> str:
        return self._text

    def wait_for(self, **_kwargs) -> None:
        return None


class FakePage:
    def __init__(self, labels: int, text: str = "", play: int = 1) -> None:
        self.labels, self.text, self.play = labels, text, play

    def wait_for_timeout(self, _ms: int) -> None:
        return None

    def locator(self, selector: str) -> FakeLocator:
        if selector == web_smoke.QUALITY_LABEL:
            return FakeLocator(self.labels, self.text)
        return FakeLocator(self.play)


class FakeRoute:
    def __init__(self) -> None:
        self.kwargs: dict = {}

    def fulfill(self, **kwargs) -> None:
        self.kwargs = kwargs


def test_label_expected_and_present():
    assert web_smoke.quality_check(FakePage(1, web_smoke.QUALITY_TEXT), True)[0]


@pytest.mark.parametrize("page", [FakePage(0), FakePage(1, "iets anders"), FakePage(2, web_smoke.QUALITY_TEXT),
                                  FakePage(1, web_smoke.QUALITY_TEXT, play=0)])
def test_label_expected_but_wrong(page):
    assert not web_smoke.quality_check(page, True)[0]


def test_no_label_expected():
    assert web_smoke.quality_check(FakePage(0), False)[0]
    assert not web_smoke.quality_check(FakePage(1, web_smoke.QUALITY_TEXT), False)[0]
    assert not web_smoke.quality_check(FakePage(0, play=0), False)[0]


def test_mock_handler_follows_state_and_sends_only_the_item_id():
    state = {"mode": "bevinding"}
    handle = web_smoke.quality_mock_handler("AAAA-bbbb", state)
    expected = {"bevinding": 200, "404": 404, "403": 403, "500": 500, "ongeldig": 200, "label_uit": 200}
    assert set(expected) == set(web_smoke.QUALITY_SCENARIOS)
    assert web_smoke.QUALITY_SCENARIOS[0] == "bevinding"
    for mode, status in expected.items():
        state["mode"] = mode
        route = FakeRoute()
        handle(route)
        assert route.kwargs["status"] == status
    state["mode"] = "bevinding"
    route = FakeRoute()
    handle(route)
    body = json.loads(route.kwargs["body"])
    assert body["item_id"] == "aaaabbbb" and body["findings"][0]["ranges"][0]["start_s"] == 1741.2
    state["mode"] = "label_uit"
    handle(route)
    assert json.loads(route.kwargs["body"])["label"] is None


def test_console_check():
    ok, detail = web_smoke.quality_console_check([
        ("error", "Failed to load resource: the server responded with a status of 404 (Not Found)"),
        ("warning", "iets van upstream"), ("log", "x")])
    assert ok and "netwerkregels van de browser (4xx/5xx) 1" in detail
    ok, detail = web_smoke.quality_console_check([("pageerror", web_smoke.UPSTREAM_DETAIL_ERRORS[0])])
    assert ok and "bekende upstream-fouten (ook in stock) 1" in detail
    assert not web_smoke.quality_console_check([("pageerror", "TypeError: x")])[0]
    assert not web_smoke.quality_console_check([("pageerror", web_smoke.UPSTREAM_DETAIL_ERRORS[0] + " extra")])[0]
    assert not web_smoke.quality_console_check([("error", "Uncaught kapot")])[0]
    assert not web_smoke.quality_console_check([("warning", '[Jelly Leon] haak "itemdetails.reload": fout')])[0]


def test_parser_option():
    parser = web_smoke.build_parser()
    assert parser.parse_args([]).quality is None
    assert parser.parse_args(["--kwaliteit", "mock"]).quality == "mock"
    with pytest.raises(SystemExit):
        parser.parse_args(["--kwaliteit", "aan"])
