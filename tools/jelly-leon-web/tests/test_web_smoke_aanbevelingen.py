"""Unit-tests voor de aanbevelingscontrole in e2e/web_smoke.py (JLW-0004, B03-036), zonder browser of Docker."""

from __future__ import annotations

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

    def locator(self, _selector: str) -> FakeLocator:
        return self

    @property
    def first(self) -> FakeLocator:
        return self

    def inner_text(self) -> str:
        return self._text


class FakePage:
    def __init__(self, upstream: int, rows: int, title: str = "") -> None:
        self.upstream, self.rows, self.title, self.waited = upstream, rows, title, 0

    def wait_for_timeout(self, ms: int) -> None:
        self.waited = ms

    def locator(self, selector: str) -> FakeLocator:
        if selector.endswith(web_smoke.REC_ROW):
            return FakeLocator(self.rows, self.title)
        return FakeLocator(self.upstream)


@pytest.mark.parametrize(
    ("page", "expect_row", "ok"),
    [
        (FakePage(10, 0), False, True),
        (FakePage(10, 1, "Aanbevolen voor jou"), False, False),  # rij tegen een stock-server: fout
        (FakePage(9, 0), False, False),  # een upstream-sectie weg: fout
        (FakePage(10, 1, "Aanbevolen voor jou"), True, True),
        (FakePage(10, 0), True, False),  # rij verwacht maar afwezig
        (FakePage(10, 1, "Voor jou"), True, False),  # verkeerde kop
    ],
)
def test_recommendations_check(page: FakePage, expect_row: bool, ok: bool) -> None:
    result, detail = web_smoke.recommendations_check(page, expect_row)
    assert result is ok
    assert "upstream-secties" in detail
    # Pas na de time-out van 3 s van de rij staat de eindtoestand vast.
    assert page.waited > 3000


def test_option_default_is_absent() -> None:
    assert web_smoke.build_parser().parse_args([]).recommendations == "afwezig"
    assert web_smoke.build_parser().parse_args(["--aanbevelingen", "rij"]).recommendations == "rij"
    with pytest.raises(SystemExit):
        web_smoke.build_parser().parse_args(["--aanbevelingen", "misschien"])


@pytest.mark.parametrize(
    ("raw", "code"),
    [
        (b'{"code":"storage_unavailable","details":{"reason":"geheim_niet_beschikbaar"}}',
         "storage_unavailable/geheim_niet_beschikbaar"),
        (b'{"code":"not_found","details":null}', "not_found"),
        (b"", None),
        (b"<html>", None),
        (b"[1]", None),
    ],
)
def test_error_code_only_code_and_reason(raw: bytes, code: str | None) -> None:
    assert web_smoke.error_code(raw) == code


UD = {"PlayCount": 0, "IsFavorite": False, "Played": False}


@pytest.mark.parametrize(
    ("requests", "before", "after", "ok"),
    [
        ([("GET", "https://s/media/v1/recommendations/settings/me")], UD, UD, True),
        ([], UD, UD, True),
        ([("POST", "https://s/media/v1/recommendations/me/forget")], UD, UD, True),  # eigen aanbevelings-API mag
        ([("POST", "https://s/UserPlayedItems/abc")], UD, UD, False),  # schrijven buiten de aanbevelings-API
        ([("GET", "https://s/UserPlayedItems/abc")], UD, UD, False),  # kijkgegevensroute geraakt
        ([("GET", "https://s/Sessions/Playing/Progress")], UD, UD, False),
        ([], UD, {**UD, "Played": True}, False),  # UserData veranderd
        ([], None, None, False),  # geen voormeting: geen bewijs
    ],
)
def test_dialog_requests_check(requests: list, before: object, after: object, ok: bool) -> None:
    result, detail = web_smoke.dialog_requests_check(requests, before, after)
    assert result is ok
    assert "UserData" in detail
