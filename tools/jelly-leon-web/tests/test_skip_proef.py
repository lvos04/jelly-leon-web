"""Unit-tests voor e2e/skip_proef.py (S-G4-23, B03-076), zonder Docker en zonder browser."""

from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "e2e"))

import skip_proef as sp  # noqa: E402
import web_smoke  # noqa: E402


class FakeRequest:
    method = "GET"
    url = "http://localhost/media/v1/segments/preferences/me"


class FakeRoute:
    def __init__(self) -> None:
        self.request = FakeRequest()
        self.fulfilled: dict | None = None
        self.continued = False

    def fulfill(self, **kwargs) -> None:
        self.fulfilled = kwargs

    def continue_(self) -> None:
        self.continued = True


def test_segments_staan_in_ticks_en_horen_bij_het_item() -> None:
    payload = sp.segments_payload("item-1")
    assert [s["Type"] for s in payload["Items"]] == ["Recap", "Outro"]
    assert payload["Items"][1]["StartTicks"] == 12 * 10_000_000
    assert payload["Items"][1]["EndTicks"] == 40 * 10_000_000
    assert all(s["ItemId"] == "item-1" for s in payload["Items"])


def test_voorkeuren_hebben_standaard_overal_default() -> None:
    assert set(sp.preferences_payload()["actions"].values()) == {"default"}
    assert sp.preferences_payload({"recap": "ask"})["actions"]["recap"] == "ask"


def test_route_17_module_aan_antwoordt_en_module_uit_laat_de_echte_server_antwoorden() -> None:
    on, off = FakeRoute(), FakeRoute()
    sp.Mocks("item-1", module=True).preferences(on)
    sp.Mocks("item-1", module=False).preferences(off)
    assert on.fulfilled is not None and json.loads(on.fulfilled["body"])["actions"]["recap"] == "default"
    assert off.continued and off.fulfilled is None


def test_alleen_segmenttype_action_sleutels_tellen_als_skip_sleutels() -> None:
    storage = {"u1-segmentTypeAction__Outro": "None", "volume": "80", "layout": "desktop"}
    assert sp.skip_keys(storage) == {"segmentTypeAction__Outro": "None"}


def test_sprong_naar_het_einde_telt_alleen_vanaf_endticks() -> None:
    seeks = [{"t": 1, "to": 0.0}, {"t": 2, "to": 12.4}, {"t": 3, "to": 39.6}, {"t": 4, "to": 40.2}]
    assert [s["t"] for s in sp.jumps_to_end(seeks)] == [3, 4]


def test_spreiding_binnen_500_ms_en_een_ontbrekende_meting_is_mislukt() -> None:
    assert sp.spread_check([1000, 1400])[0]
    assert not sp.spread_check([1000, 1700])[0]
    assert not sp.spread_check([1000])[0]
    assert not sp.spread_check([])[0]


def test_web_smoke_kent_de_optie_overslaan() -> None:
    args = web_smoke.build_parser().parse_args(["--overslaan", "mock"])
    assert args.skip == "mock"
    assert web_smoke.build_parser().parse_args([]).skip is None
