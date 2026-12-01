"""Bewaakt de CI-belasting van .forgejo/workflows/jelly-leon-web-ci.yml (2026-11-30).

Zware jobs (productiebuild, smoketest, upgradeproef) draaien bij PR, handmatig, tags en een push naar main/hotfix-*
(en de bestaande sync/release/master-branches); op ccr-* alleen de snelle set. Geen padfilter: de forkregels toetsen
elk bestand, ook .md. Concurrency annuleert nooit op main, hotfix-*, tags of een handmatige run.
"""

from __future__ import annotations

import re

import pytest
import yaml

from conftest import REPO_ROOT

CI = REPO_ROOT / ".forgejo/workflows/jelly-leon-web-ci.yml"
ZWAAR = {"build", "web-e2e", "upgrade-e2e"}
SNEL = {"forkregels", "kwaliteit"}


def laad() -> dict:
    return yaml.safe_load(CI.read_text(encoding="utf-8"))


def evalueer(expr: str, event: str, ref: str) -> bool:
    """Minimale evaluator voor de gebruikte expressies (==, !=, !, &&, ||, startsWith, haakjes)."""
    expr = expr.strip()
    if expr.startswith("${{") and expr.endswith("}}"):
        expr = expr[3:-2]
    py = expr.replace("github.event_name", repr(event)).replace("github.ref", repr(ref))
    py = py.replace("&&", " and ").replace("||", " or ")
    py = re.sub(r"!(?!=)", " not ", py).replace("startsWith", "_sw")
    assert re.fullmatch(r"[\w\s'()/*.,!=-]+", py), py
    return bool(eval(py, {"__builtins__": {}, "_sw": str.startswith}))  # noqa: S307 - alleen eigen workflowtekst


GEVALLEN = [  # (event, ref, zware set verwacht, annuleren toegestaan)
    ("push", "refs/heads/ccr-c133d7a0-kuz1cv", False, True),
    ("push", "refs/heads/main", True, False),
    ("push", "refs/heads/hotfix-1.0", True, False),
    ("push", "refs/tags/v12.4.0-jl.1", True, False),
    ("push", "refs/heads/sync/v12.5", True, True),
    ("push", "refs/heads/release/1.0", True, True),
    ("pull_request", "refs/pull/3/merge", True, True),
    ("workflow_dispatch", "refs/heads/ccr-c133d7a0-kuz1cv", True, False),
]


def test_triggers_zonder_padfilter_met_hotfix_en_handmatig():
    on = laad()[True]
    assert {"push", "pull_request", "workflow_dispatch"} <= set(on)
    assert {"main", "hotfix-*", "ccr-**"} <= set(on["push"]["branches"])
    assert on["push"]["tags"] == ["v*-jl.*"]
    # Forkregels toetsen elk bestand (patchregister, docs, EVIDENCE.json): geen paths/paths-ignore.
    for trigger in on.values():
        assert not (set(trigger or {}) & {"paths", "paths-ignore"})


def test_elke_job_is_snel_of_zwaar_en_zware_needs_draaien_mee():
    jobs = laad()["jobs"]
    assert set(jobs) == SNEL | ZWAAR, "nieuwe job: indelen als snel of zwaar en deze test bijwerken"
    zwaar_if = jobs["build"]["if"]
    for naam, job in jobs.items():
        needs = job.get("needs", [])
        needs = [needs] if isinstance(needs, str) else needs
        if naam in SNEL:
            assert "if" not in job, f"{naam} is snel en mag nooit overgeslagen worden"
            assert not set(needs) & ZWAAR, f"snelle job {naam} verdwijnt op ccr door een zware need"
        else:
            assert job.get("if") == zwaar_if, f"zware job {naam} wijkt af van de zware voorwaarde"
        for need in needs:  # poortketen: elke need bestaat en draait minstens zo vaak als de job zelf
            assert need in jobs and jobs[need].get("if") in (None, zwaar_if), (naam, need)


@pytest.mark.parametrize("event, ref, zwaar, annuleren", GEVALLEN)
def test_zware_voorwaarde_en_concurrency(event, ref, zwaar, annuleren):
    data = laad()
    assert evalueer(data["jobs"]["build"]["if"], event, ref) is zwaar
    conc = data["concurrency"]
    assert "github.event_name" in conc["group"] and "github.event.pull_request.number" in conc["group"]
    assert evalueer(conc["cancel-in-progress"], event, ref) is annuleren
