"""Unit-tests voor de animecontrole in e2e/web_smoke.py (JLW-0004, B03-002), zonder browser of Docker."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "e2e"))

import web_smoke  # noqa: E402


class FakeLocator:
    def __init__(self, count: int, text: str = "", page: FakePage | None = None) -> None:
        self._count, self._text, self._page = count, text, page

    def count(self) -> int:
        return self._count

    def locator(self, selector: str) -> FakeLocator:
        return self._page.locator(selector) if self._page else self

    @property
    def first(self) -> FakeLocator:
        return self

    def inner_text(self) -> str:
        return self._text

    def wait_for(self, **_kwargs) -> None:
        return None


class FakePage:
    def __init__(self, upstream: int, rows: int, title: str = "", cards: int = 0, ids: str = "",
                 injected: int = 0, ran: bool = False) -> None:
        self.upstream, self.rows, self.title, self.cards, self.ids = upstream, rows, title, cards, ids
        self.injected, self.ran = injected, ran

    def wait_for_timeout(self, _ms: int) -> None:
        return None

    def evaluate(self, _script: str) -> bool:
        return self.ran

    def locator(self, selector: str) -> FakeLocator:
        if selector.endswith("img[onerror]"):
            return FakeLocator(self.injected)
        if selector.endswith(".jlAnimeIds"):
            return FakeLocator(1 if self.ids else 0, self.ids)
        if selector.endswith(".card[data-id]"):
            return FakeLocator(self.cards)
        if selector.endswith("h2"):
            return FakeLocator(1 if self.title else 0, self.title)
        if selector.endswith(web_smoke.ANIME_ROW):
            return FakeLocator(self.rows, page=self)
        return FakeLocator(self.upstream)


GOED = {"cards": 1, "ids": "AniDB 1234 · <img"}


@pytest.mark.parametrize(
    ("page", "expect_row", "ok"),
    [
        (FakePage(10, 0), False, True),
        (FakePage(10, 1, "Anime", **GOED), False, False),  # sectie tegen een stock-server: fout
        (FakePage(9, 0), False, False),  # een upstream-sectie weg: fout
        (FakePage(10, 1, "Anime", **GOED), True, True),
        (FakePage(10, 0), True, False),  # sectie verwacht maar afwezig
        (FakePage(10, 1, "Anime", cards=0, ids=""), True, False),  # geen kaart
        (FakePage(10, 1, "Anime", cards=1, ids="AniDB 9"), True, False),  # verkeerde ID's
        (FakePage(10, 1, "Anime", injected=1, **GOED), True, False),  # HTML uit externe gegevens in de DOM
        (FakePage(10, 1, "Anime", ran=True, **GOED), True, False),  # script uitgevoerd
        (FakePage(10, 1, "Aanbevolen", **GOED), True, False),  # verkeerde kop
    ],
)
def test_anime_check(page: FakePage, expect_row: bool, ok: bool) -> None:
    result, detail = web_smoke.anime_check(page, expect_row)
    assert result is ok
    assert "upstream-secties" in detail


def test_anime_mock_answers_with_the_route_shape_and_hostile_data() -> None:
    answered: dict = {}

    class Route:
        def fulfill(self, **kwargs) -> None:
            answered.update(kwargs)

    web_smoke.anime_mock_handler("11111111-1111-4111-8111-111111111111")(Route())

    body = json.loads(answered["body"])
    assert answered["status"] == 200
    assert set(body) == {"section", "items", "next_cursor"}
    assert set(body["items"][0]) == {"item_id", "kind", "name", "external_ids"}
    assert web_smoke.ANIME_XSS in body["items"][0]["external_ids"].values()
