# CLAUDE.md: jelly-leon-web

Algemene regels: de CLAUDE.md van de werkmap (repo orchestrator).

## Wat dit is

Fork van `jellyfin-web` 12.4 (volledige upstream-historie) met geregistreerde patches. Node/TypeScript, webpack, vitest.
Technische identiteit blijft Jellyfin; alleen de zichtbare naam is "Jelly Leon" (patch JLW-0002). Geen eigen image: de
build gaat als vastgezette webclient in de image van `jelly-leon`.

## Mappen

- `src/`, `webpack.*.js`, `vite.config.ts`, `eslint.config.mjs`: upstream-code en -bouw; wijzig er niets buiten het patchregister.
- `tools/jelly-leon-web/`: forktools (`check_fork_consistency.py`, `patch_register_check.py`, `contract_drift.py`,
  `workflow_check.py`, `upstream_gedrag_check.py`, `upstream_sync.py`, `forgejo-npm.sh`, `fork_paths.txt`, `tests/`, `e2e/`).
- `docs/platform-v2/` (`PATCHES.md` = patchregister, `FORK_STRATEGIE.md`, `EVIDENCE.json`, contractkopie), `docs/adr/`,
  `deploy/truenas/CUSTOM_APP.md`, `.forgejo/workflows/`.

## Commando's (zoals de CI, `.forgejo/workflows/jelly-leon-web-ci.yml`)

- Forkregels: `python tools/jelly-leon-web/check_fork_consistency.py`, `patch_register_check.py`,
  `contract_drift.py --bron-map <map>`, `workflow_check.py --overzicht`, `upstream_gedrag_check.py --overzicht`,
  `python -m pytest -q -c tools/jelly-leon-web/pytest.ini tools/jelly-leon-web/tests`.
- Kwaliteit (Node 24, `npm ci` via `forgejo-npm.sh`): `npm run lint`, `npm run stylelint`, `npm run build:check`, `npm test`.
- Productie: `npm run build:production`, daarna `npm run build:es-check` (ES5-controle); artefact als tarball met sha256.
- Daarna in de CI: smoketest met fork-build en stock-web op een digest-gepinde serverimage en een upgradeproef per gebruiker.

## Zwaar (stackslot)

`build:production` en `build:es-check`, de smoketest en upgradeproef (Chromium plus serverimage in docker), en een
volledige `npm ci`. Via `.lokaal/stackslot nice -n 10 <cmd>`. De forktools en lint zijn licht.

## Interfaces (deel 2 van het projectoverzicht)

- **Contractkopie 1.3** (`docs/platform-v2/PLATFORM_CONTRACTEN.md`), bewaakt door `contract_drift.py`. Nooit lokaal aanpassen;
  bijwerken is een orchestratiestap (skill `contractkopie-pins`). Geen Hub-API, geen validatorpin, geen poorten.
- **jelly-leon:** de build komt als vastgezette webclient in de serverimage; een wijziging hier bereikt gebruikers pas
  via een nieuwe build in die repo. Serverimage voor proeven: `jellyfin/jellyfin:12.4` op digest (`JLW_SERVER_IMAGE`).
- Schermen van de Hub horen in de Hub, niet in deze webclient (ADR-0004).

## Valkuilen

- Elke afwijking van upstream moet in `docs/platform-v2/PATCHES.md` staan en echt afwijken; anders faalt `patch_register_check.py`.
  Eigen paden staan in `fork_paths.txt`.
- Eigen code wordt alleen via forktools-tests bewaakt; de upstream-vitest-suite is het enige vangnet voor patches.
- `cloudflare-pages.yml` (handmatig) publiceert een preview naar een externe dienst: nooit starten.
- `upstream-sync.yml` loopt wekelijks en merget upstream-tags in `sync/<tag>`; geen handmatige merges op de hoofdbranch.
- Kijkgegevens van gebruikers moeten de upgrade overleven (upgradeproef); wijzig die proef niet om hem groen te krijgen.
- Alles alleen met simulators gevalideerd.

## CI-belasting (sinds 2026-11-30)

- `jelly-leon-web-ci.yml` heeft geen padfilter (de forkregels toetsen elk bestand, ook `.md`). Snelle set op elke push
  naar `ccr-**`: forkregels en kwaliteit (lint, stylelint, build:check, test). Zwaar (productiebuild, smoketest,
  upgradeproef) alleen bij PR, push naar `main`/`hotfix-*` (en `sync/**`, `release*`), tags en `workflow_dispatch`.
  Bewaakt door `tools/jelly-leon-web/tests/test_ci_belasting.py`.
- **Afvinkroute:** definitief afvinken op ccr vereist een groene `workflow_dispatch`-run met de volledige set, of de
  groene PR: `ci.sh start jelly-leon-web ccr-c133d7a0-kuz1cv jelly-leon-web-ci.yml` en daarna
  `VOLLEDIG=1 ci.sh wacht jelly-leon-web <getoonde tip-sha>`. Een handmatige run wordt niet geannuleerd. Nooit
  `cloudflare-pages.yml` of `upstream-sync.yml` daarvoor starten.
- `[skip ci]` alleen bij commits zonder code- of configwijziging (geen `src/`, `tools/`, workflows, `package*.json`,
  `docs/platform-v2/EVIDENCE.json`, contractkopie of patchregister).
