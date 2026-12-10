"""Drifttest van de platformcontract-kopieën (contract 1.4, C1.4-ALG-01, C1.3-JLW-01) — tools/jelly-leon-web/contract_drift.py.

De eerste test is de echte drifttest op deze repo (draait in CI in de job forkregels); de rest bewijst met een nep-bron
(tijdelijke git-repo, nep-HTTP) dat elke vorm van drift of een onbereikbare bron als fout wordt gemeld en nooit als
"in orde". Een bron die geen enkel vastgezet bestand geeft (niet meer publiek leesbaar, checkout zonder de bron-commit)
is een omgevingsfout (exit 3); ontbreekt een deel, dan is dat drift (exit 1).
"""

from __future__ import annotations

import hashlib
import io
import os
import urllib.error
from pathlib import Path

import contract_drift
import pytest
from conftest import REPO_ROOT, commit_all, init_repo, write

CONTRACT = "docs/platform-v2/PLATFORM_CONTRACTEN.md"
CONFORMITEIT = "docs/platform-v2/CONTRACT_1.4_CONFORMITEIT.md"
CONFORMITEIT_13 = "docs/platform-v2/CONTRACT_1.3_CONFORMITEIT.md"
HISTORIE = "docs/platform-v2/CONTRACT_1.2_CONFORMITEIT.md"
#: Bron-commit en sha256 van contract 1.4 zoals gemeten bij het overnemen (2026-12-10, Gate P5 G-35).
#: Een tweede, vaste plek: wie de pin in contract_drift.py stil verandert zonder de kopieën opnieuw te nemen,
#: laat deze test falen.
BRON_COMMIT_14 = "59e30bf8adae4b8fb97fca3d98ae234c9efb7a0d"
SHA256_14 = {
    CONTRACT: "bdf7c0db1427988625d4f89861c96d92918142ce022102139a6945adb8f96c38",
    CONFORMITEIT: "416fc2f6312eaa34c5e5d06d9ea2a0ff22ac92cb47759d4d5a35c3f20377bd22",
    CONFORMITEIT_13: "b5ebba073a8fe8beb715d58e6760feae38e33ad445956d107e64840133dd7924",
    HISTORIE: "634941340afd2d9a55846076ab468ea4aacddb32dd8be6a7b92dd113661d39a4",
}
SIBLING_SOURCE = Path(os.environ.get("JLW_CONTRACTBRON", REPO_ROOT.parent / "ai-server-manager"))


def pins_for(texts: dict[str, bytes]) -> dict[str, str]:
    return {rel: hashlib.sha256(data).hexdigest() for rel, data in texts.items()}


@pytest.fixture()
def kopie(tmp_path: Path) -> tuple[Path, dict[str, bytes]]:
    texts = {
        CONTRACT: "# Platformcontracten\n\nVersie: `contracts 1.4` · test\n".encode(),
        CONFORMITEIT: "# Conformiteit met contract 1.4 — test\n".encode(),
    }
    repo = tmp_path / "kopie"
    for rel, data in texts.items():
        (repo / rel).parent.mkdir(parents=True, exist_ok=True)
        (repo / rel).write_bytes(data)
    return repo, texts


def test_echte_kopieen_zijn_byte_gelijk_aan_de_vastgezette_bron():
    """De drifttest zelf: de kopieën in deze repo hebben exact de sha256 van de bron-commit (contract 1.4)."""
    assert contract_drift.check_pins(REPO_ROOT) == []
    assert contract_drift.KOPIEEN == SHA256_14
    assert contract_drift.BRON_COMMIT == BRON_COMMIT_14
    assert contract_drift.VERSIEKOP == b"Versie: `contracts 1.4`"
    assert contract_drift.VERSIEKOP in (REPO_ROOT / CONTRACT).read_bytes()
    assert (REPO_ROOT / CONFORMITEIT).read_bytes().startswith(b"# Conformiteit met contract 1.4")


def test_kopie_noemt_de_punten_voor_deze_repo():
    """C1.3-JLW-01/02 staan in de gekopieerde lijst; de EVIDENCE-regels voor contractpunten verwijzen daarnaar."""
    text = (REPO_ROOT / CONFORMITEIT_13).read_text(encoding="utf-8")
    assert "## 10. jelly-leon-web (web-fork)" in text
    for punt in ("C1.3-JLW-01", "C1.3-JLW-02"):
        assert f"| {punt} |" in text, punt


@pytest.mark.skipif(not (SIBLING_SOURCE / ".git").exists(), reason="geen lokale checkout van ai-server-manager")
def test_echte_kopieen_tegen_lokale_bron_op_de_bron_commit():
    """Alleen lokaal (naastgelegen checkout): kopie == git show <bron-commit>:<pad>."""
    errors, _warnings = contract_drift.compare_with_source(
        REPO_ROOT, contract_drift.git_reader(SIBLING_SOURCE, contract_drift.BRON_COMMIT), None
    )
    assert errors == []


def test_gewijzigde_kopie_faalt(kopie):
    repo, texts = kopie
    pins = pins_for(texts)
    assert contract_drift.check_pins(repo, pins) == []
    (repo / CONFORMITEIT).write_bytes(texts[CONFORMITEIT] + b"lokale aanpassing\n")
    errors = contract_drift.check_pins(repo, pins)
    assert len(errors) == 1 and "kopie is gewijzigd" in errors[0] and CONFORMITEIT in errors[0]


def test_alleen_regeleinden_anders_faalt_ook(kopie):
    repo, texts = kopie
    pins = pins_for(texts)
    (repo / CONTRACT).write_bytes(texts[CONTRACT].replace(b"\n", b"\r\n"))
    assert any("kopie is gewijzigd" in e for e in contract_drift.check_pins(repo, pins))


def test_ontbrekende_kopie_faalt(kopie):
    repo, texts = kopie
    (repo / CONTRACT).unlink()
    errors = contract_drift.check_pins(repo, pins_for(texts))
    assert errors and "ontbreekt" in errors[0] and "C1.4-ALG-01" in errors[0]


def test_ontbrekende_versiekop_faalt(kopie):
    repo, texts = kopie
    oud = texts[CONTRACT].replace(b"contracts 1.4", b"contracts 1.1")
    (repo / CONTRACT).write_bytes(oud)
    errors = contract_drift.check_pins(repo, pins_for({CONTRACT: oud, CONFORMITEIT: texts[CONFORMITEIT]}))
    assert errors == ["docs/platform-v2/PLATFORM_CONTRACTEN.md: versiekop Versie: `contracts 1.4` ontbreekt"]


def test_contract_1_2_als_kopie_faalt_ook_met_kloppende_pin(kopie):
    """Een (byte-gelijke) 1.2-kopie met een bijgewerkte pin is niet genoeg: deze repo volgt 1.4."""
    repo, texts = kopie
    oud = texts[CONTRACT].replace(b"contracts 1.4", b"contracts 1.2")
    (repo / CONTRACT).write_bytes(oud)
    errors = contract_drift.check_pins(repo, pins_for({CONTRACT: oud, CONFORMITEIT: texts[CONFORMITEIT]}))
    assert errors == ["docs/platform-v2/PLATFORM_CONTRACTEN.md: versiekop Versie: `contracts 1.4` ontbreekt"]


def test_verkeerde_conformiteitslijst_faalt(kopie):
    repo, texts = kopie
    andere = b"# Conformiteit met contract 1.2 \xe2\x80\x94 wat elke repo moet veranderen\n"
    (repo / CONFORMITEIT).write_bytes(andere)
    errors = contract_drift.check_pins(repo, pins_for({CONTRACT: texts[CONTRACT], CONFORMITEIT: andere}))
    assert errors == [
        "docs/platform-v2/CONTRACT_1.4_CONFORMITEIT.md: begint niet met de kop '# Conformiteit met contract 1.4'"
    ]


def test_pinlijst_zonder_conformiteitslijst_faalt(kopie):
    """Alleen het contract vastzetten is geen drifttest van beide (C1.4-ALG-01)."""
    repo, texts = kopie
    errors = contract_drift.check_pins(repo, pins_for({CONTRACT: texts[CONTRACT]}))
    assert errors == [f"{CONFORMITEIT} staat niet in de pinlijst van de drifttest (contract 1.4 C1.4-ALG-01)"]


def test_vergelijking_met_bron_in_git(tmp_path, kopie):
    repo, texts = kopie
    bron = init_repo(tmp_path / "bron")
    for rel, data in texts.items():
        write(bron, rel, data.decode())
    commit = commit_all(bron, "contract 1.3")
    errors, warnings = contract_drift.compare_with_source(
        repo, contract_drift.git_reader(bron, commit), contract_drift.worktree_reader(bron), pins_for(texts)
    )
    assert errors == [] and warnings == []

    # De bron gaat daarna verder: alleen een waarschuwing (overnemen is een stap van de orkestratie).
    write(bron, CONTRACT, texts[CONTRACT].decode() + "nieuwe regel\n")
    errors, warnings = contract_drift.compare_with_source(
        repo, contract_drift.git_reader(bron, commit), contract_drift.worktree_reader(bron), pins_for(texts)
    )
    assert errors == [] and len(warnings) == 1 and "na " in warnings[0] and CONTRACT in warnings[0]

    # De kopie wijkt af van de bron-commit: fout.
    (repo / CONFORMITEIT).write_bytes(b"iets anders\n")
    errors, _ = contract_drift.compare_with_source(repo, contract_drift.git_reader(bron, commit), None, pins_for(texts))
    assert errors == [f"{CONFORMITEIT}: kopie is niet byte-gelijk aan lvos04/ai-server-manager@{contract_drift.BRON_COMMIT[:9]}"]


def test_bestand_ontbreekt_in_de_bron(tmp_path, kopie):
    repo, texts = kopie
    bron = init_repo(tmp_path / "bron")
    write(bron, CONTRACT, texts[CONTRACT].decode())
    commit = commit_all(bron, "alleen het contract")
    errors, _ = contract_drift.compare_with_source(repo, contract_drift.git_reader(bron, commit), None, pins_for(texts))
    assert any(CONFORMITEIT in e and "niet gevonden" in e for e in errors)


class FakeResponse(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()
        return False


def test_http_reader_herhaalt_en_meldt_onbereikbaar(monkeypatch):
    calls: list[str] = []
    waits: list[float] = []

    def urlopen(url, timeout):
        calls.append(url)
        raise urllib.error.URLError("verbinding geweigerd")

    monkeypatch.setattr(contract_drift.urllib.request, "urlopen", urlopen)
    read = contract_drift.http_reader("abc123", attempts=4, sleep=waits.append)
    with pytest.raises(OSError, match="niet bereikbaar na 4 pogingen"):
        read(CONTRACT)
    assert len(calls) == 4 and waits == [2.0, 4.0, 8.0]
    assert calls[0] == f"https://raw.githubusercontent.com/lvos04/ai-server-manager/abc123/{CONTRACT}"


def test_http_reader_404_is_niet_gevonden_en_200_geeft_inhoud(monkeypatch):
    def urlopen(url, timeout):
        if url.endswith(CONFORMITEIT):
            raise urllib.error.HTTPError(url, 404, "Not Found", None, None)
        return FakeResponse(b"inhoud")

    monkeypatch.setattr(contract_drift.urllib.request, "urlopen", urlopen)
    read = contract_drift.http_reader("abc123", sleep=lambda _s: None)
    assert read(CONTRACT) == b"inhoud"
    assert read(CONFORMITEIT) is None


def test_main_online_onbereikbaar_is_omgevingsfout_nooit_in_orde(monkeypatch, capsys):
    def urlopen(url, timeout):
        raise urllib.error.HTTPError(url, 503, "Service Unavailable", None, None)

    monkeypatch.setattr(contract_drift.urllib.request, "urlopen", urlopen)
    monkeypatch.setattr(contract_drift.time, "sleep", lambda _s: None)
    assert contract_drift.main(["--repo", str(REPO_ROOT), "--online"]) == 3
    out = capsys.readouterr()
    assert "HTTP 503" in out.err and "in orde" not in out.out


def test_main_online_bron_niet_zichtbaar_is_omgevingsfout_geen_drift(monkeypatch, capsys):
    """Tegenproef van de review: GitHub antwoordt met 404 op elk bestand als de bron niet (meer) publiek leesbaar is.

    Dat is een onleesbare bron (exit 3, ADR-0010/ADR-0012), geen drift van de kopieën (exit 1) en nooit "in orde".
    """
    calls: list[str] = []

    def urlopen(url, timeout):
        calls.append(url)
        raise urllib.error.HTTPError(url, 404, "Not Found", None, None)

    monkeypatch.setattr(contract_drift.urllib.request, "urlopen", urlopen)
    monkeypatch.setattr(contract_drift.time, "sleep", lambda _s: None)
    assert contract_drift.main(["--repo", str(REPO_ROOT), "--online"]) == 3
    out = capsys.readouterr()
    assert "geen van de 4 bestanden gevonden in lvos04/ai-server-manager op 59e30bf8a" in out.err
    assert "er is niets vergeleken" in out.err and "in orde" not in out.out and "NIET IN ORDE" not in out.err
    # 404 is een antwoord, geen netwerkfout: één verzoek per bestand, geen herhaling.
    assert len(calls) == len(contract_drift.KOPIEEN)


def test_main_online_een_deel_ontbreekt_in_de_bron_is_wel_drift(kopie, monkeypatch, capsys):
    """Is de bron leesbaar maar mist hij één vastgezet bestand, dan klopt de pin niet: afwijking, exit 1."""
    repo, texts = kopie
    monkeypatch.setattr(contract_drift, "KOPIEEN", pins_for(texts))

    def http_reader(ref, attempts=4, sleep=None):
        return lambda rel: texts[rel] if rel == CONTRACT else None

    monkeypatch.setattr(contract_drift, "http_reader", http_reader)
    assert contract_drift.main(["--repo", str(repo), "--online"]) == 1
    out = capsys.readouterr()
    assert "CONTRACTKOPIE NIET IN ORDE (1 problemen)" in out.err
    assert f"{CONFORMITEIT}: niet gevonden in lvos04/ai-server-manager" in out.err and "in orde" not in out.out


def test_main_bron_map_zonder_de_bron_commit_is_omgevingsfout(tmp_path, capsys):
    """Een git-checkout die de bron-commit niet heeft (verkeerde repo, onvolledige clone) is geen bron."""
    bron = init_repo(tmp_path / "bron")
    write(bron, "README.md", "geen contract\n")
    commit_all(bron, "andere repo")
    assert contract_drift.main(["--repo", str(REPO_ROOT), "--bron-map", str(bron)]) == 3
    out = capsys.readouterr()
    assert "checkout zonder de bron-commit" in out.err and "in orde" not in out.out


def test_onleesbare_bron_verbergt_een_gewijzigde_kopie_niet(tmp_path, kopie, monkeypatch, capsys):
    """Wat de sha256-pin offline al aantoont, blijft in de uitvoer staan als de bron niet te lezen is."""
    repo, texts = kopie
    monkeypatch.setattr(contract_drift, "KOPIEEN", pins_for(texts))
    (repo / CONTRACT).write_bytes(texts[CONTRACT] + b"lokale aanpassing\n")
    monkeypatch.setattr(contract_drift, "http_reader", lambda ref, attempts=4, sleep=None: (lambda rel: None))
    assert contract_drift.main(["--repo", str(repo), "--online"]) == 3
    err = capsys.readouterr().err
    assert "geen van de 2 bestanden gevonden" in err and f"{CONTRACT}: sha256" in err and "kopie is gewijzigd" in err


def test_main_bron_map_zonder_git_is_gebruiksfout(tmp_path, capsys):
    assert contract_drift.main(["--repo", str(REPO_ROOT), "--bron-map", str(tmp_path)]) == 3
    assert "geen git-checkout" in capsys.readouterr().err


def test_main_offline_en_drift_exitcodes(tmp_path, kopie, monkeypatch, capsys):
    repo, texts = kopie
    monkeypatch.setattr(contract_drift, "KOPIEEN", pins_for(texts))
    assert contract_drift.main(["--repo", str(repo)]) == 0
    assert "Contractkopieën in orde (offline, sha256-pin)" in capsys.readouterr().out
    (repo / CONTRACT).write_bytes(texts[CONTRACT] + b"x")
    assert contract_drift.main(["--repo", str(repo)]) == 1
    assert "CONTRACTKOPIE NIET IN ORDE (1 problemen)" in capsys.readouterr().err


def test_main_waarschuwing_als_github_annotatie(tmp_path, kopie, monkeypatch, capsys):
    repo, texts = kopie
    monkeypatch.setattr(contract_drift, "KOPIEEN", pins_for(texts))
    nieuw = {CONTRACT: texts[CONTRACT] + b"later\n", CONFORMITEIT: texts[CONFORMITEIT]}

    def http_reader(ref, attempts=4, sleep=None):
        bron = texts if ref == contract_drift.BRON_COMMIT else nieuw
        return lambda rel: bron.get(rel)

    monkeypatch.setattr(contract_drift, "http_reader", http_reader)
    assert contract_drift.main(["--repo", str(repo), "--online", "--github"]) == 0
    captured = capsys.readouterr()
    assert captured.err.startswith("::warning::") and CONTRACT in captured.err
    assert "online tegen GitHub" in captured.out
