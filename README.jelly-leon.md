# jelly-leon-web

Webclient van **Jelly Leon** (TrueNAS Home Platform V2, project B03 "Universele mediaserver") — een fork van
[`jellyfin/jellyfin-web`](https://github.com/jellyfin/jellyfin-web), sinds P4-0 op **v12.4** (daarvoor v10.11.11), met
volledige upstream-historie. De [Forgejo-repository](https://git.medialeon.nl/leon/jelly-leon-web) bevat de bouwinstructies in [`README.md`](README.md). Licentie:
GPL-2.0-or-later (zie [`LICENSE`](LICENSE)); gebaseerd op Jellyfin, met dank aan alle
[upstream-bijdragers](CONTRIBUTORS.md).

> Technische identiteit blijft **Jellyfin** (`jellyfin-web` 12.4.0, clientnaam "Jellyfin Web" richting de server);
> alleen de **zichtbare naam** is "Jelly Leon" (browsertitel en PWA-naam, patch JLW-0002 — de enige merkwijziging).

De [Linux-CI](https://git.medialeon.nl/leon/jelly-leon-web/actions?workflow=jelly-leon-web-ci.yml) bouwt en test de webclient. Forgejo controleert wekelijks op compatibiliteit met nieuwe upstream-tags. Het pushen van een geteste reviewbranch en publicatie naar Cloudflare Pages vereisen elk een handmatige start.

## Contractronde 1.3 (2026-11-10) — [`ADR-0012`](docs/adr/ADR-0012-contract-1-3.md)

- [`PLATFORM_CONTRACTEN.md`](docs/platform-v2/PLATFORM_CONTRACTEN.md) (`contracts 1.3`) en
  [`CONTRACT_1.3_CONFORMITEIT.md`](docs/platform-v2/CONTRACT_1.3_CONFORMITEIT.md): contractkopie byte-gelijk aan
  `lvos04/ai-server-manager@e88a290` (aanvulling C-12, blijft contracts 1.3); de drifttest
  (`tools/jelly-leon-web/contract_drift.py`) pint ze, met de 1.2-lijst als historie (C1.3-JLW-01).
- `EVIDENCE.json` volgt §11 van 1.3 en wordt daarop gecontroleerd in de CI (C1.3-JLW-02): o.a. `Niet getest` alleen
  bij `Niet gestart`, iGPU-bewijs alleen met het hardwarevoorbehoud, elke `NIET GEVALIDEERD` uit `blokkade` ook in
  `validatie`, contractpunten alleen als ze in de gekopieerde lijst staan.
- GitHub-CI geslaagd op de ronde (run 42812887508, 8/8 jobs, drifttest online tegen de bron). Bij de hervatting op
  2026-11-11 is alles onafhankelijk opnieuw gemeten (drifttest offline/lokale bron/online, forkcontrole, 226 tool-tests,
  23 tegenproeven op tijdelijke kopieën) — zie
  [`c13-hervatting-herverificatie.json`](docs/platform-v2/test-evidence/c13-hervatting-herverificatie.json) en
  [`c13-github-ci-run-42812887508.json`](docs/platform-v2/test-evidence/c13-github-ci-run-42812887508.json).
  De algemene punten C1.3-ALG-01…03 staan nu ook als eigen regels in `EVIDENCE.json`.
- Onafhankelijke review op 2026-11-11: alles opnieuw gedraaid zoals de CI (forkregels, lint, stylelint, typecheck,
  164 unit-tests, productiebuild, smoketest fork 45/45 en stock 39/39, upgradeproef 50/50 — alles in de simulator). Twee
  reparaties in de forktools: een onleesbare bron is voor de drifttest nu een omgevingsfout (exit 3) in plaats van
  "drift", en een afwijkende schrijfwijze van `NIET GEVALIDEERD (…)` in `blokkade` ontloopt de controle niet meer
  (nu 250 tool-tests) — zie
  [`c13-review-qa.json`](docs/platform-v2/test-evidence/c13-review/c13-review-qa.json).
- Geen functionele wijziging aan de webclient; niets op een echte NAS getest.

## Stand P4-0 (B03-014 webdeel, 2026-11-09) — [`ADR-0011`](docs/adr/ADR-0011-upgrade-12x-webclient.md)

- **Herbasis op v12.4** met `tools/jelly-leon-web/upstream_sync.py` (0 conflicten), forkversie `12.4.0-jl.0`.
- **Twee core-patches** ([`PATCHES.md`](docs/platform-v2/PATCHES.md)): JLW-0001 (repository-guard op het nieuwe
  upstream-bestand `workflow_run.yml`) en JLW-0002 (zichtbare naam "Jelly Leon").
- **Toolchain Node 24.22.2 / npm 11.19.1** (v12.4 eist node ≥ 24, npm ≥ 11); Node-image en serverimage 12.4 op
  digest in `tools/jelly-leon-web/baseline.json` → `toolchain` (één bron, CI-gecontroleerd). De CI-build draait in
  die Node-image.
- **Layouts:** Modern is standaard, Legacy via de upstream-instelling; de smoketest test beide.
- **Haakpunten** van de geplande webhaken op v12.4 met ankercontrole: [`UPSTREAM_GEDRAG.md`](docs/platform-v2/UPSTREAM_GEDRAG.md)
  (UG-WEB-1…19). Nog geen enkele B03-haak gebouwd (P4-0 bouwt geen functies).
- Gemeten (lokaal, Node 24.22.2): `npm ci`, eslint 0 fouten, stylelint, tsc, vitest 164/164, productiebuild + es-check
  (ook in de Node-image op digest), web-client-smoketest fork 45/45 en stock 39/39 (Modern + Legacy, herstart,
  terugzetten) tegen `jellyfin/jellyfin:12.4` en de tool-tests. GitHub-CI geslaagd (run 42681489156, 8/8 jobs), met
  de **upgradeproef 10.11.11 → 12.4: kijkgegevens van 5 gebruikers vóór = na (0 verschillen)**, hervatten in de
  browser en terugzetten; de oude stock-image weigert de gemigreerde data níet zichtbaar (aanmelden HTTP 500, geen
  blijvende schade) — JLT-61 (b) Sim-mislukt, op te lossen in de jelly-leon-image. Zie
  [`BOUWVERIFICATIE_P4-0.md`](docs/platform-v2/BOUWVERIFICATIE_P4-0.md).
- Niet gevalideerd: echte NAS, echte tv's/telefoons (D15), een echte run van `upstream-sync.yml`. De image van
  `lvos04/jelly-leon` moet deze stand nog overnemen (andere repo; zie ADR-0011 "Gevolgen").
- **Onafhankelijke review P4-0** ([`BOUWVERIFICATIE_P4-0.md`](docs/platform-v2/BOUWVERIFICATIE_P4-0.md) §8): alles
  opnieuw lokaal (171 tool-tests, vitest 164/164, build, smoketest fork 45/45 en stock 39/39) en de upgradeproef nu ook
  lokaal, **50/50**: daarbij gerepareerd dat de gast in beide layouts op het juiste punt hervat (gemeten), dat
  **onthouden spoorkeuzes** per item vóór = na zijn (testfilm met 2 audio- en 2 ondertitelsporen) en dat de proef zelf
  geen kijkgegevens verandert; de stock-smoketest draait nu ook in CI (runs 42686982044 en 42688123496, 8/8; upgradeproef
  op GitHub 50/50).

## Eerdere stand (P0 + contractronde 1.2, 2026-11-09, op v10.11.11)

- 0 core-patches: de broncode is identiek aan upstream v10.11.11 ([`PATCHES.md`](docs/platform-v2/PATCHES.md)).
- Forkregels, upstream-sync en CI: [`tools/jelly-leon-web/`](tools/jelly-leon-web), [`.forgejo/workflows/jelly-leon-web-ci.yml`](.forgejo/workflows/jelly-leon-web-ci.yml),
  [`.forgejo/workflows/upstream-sync.yml`](.forgejo/workflows/upstream-sync.yml).
- Lokaal gemeten: `npm ci`, eslint, stylelint, tsc, vitest (160/160), productiebuild, es-check, 50 tool-tests en de
  web-client-smoketest (fork 30/30 incl. herstart en terugzetten, Chromium tegen de officiële server) — zie
  [`BOUWVERIFICATIE_P0.md`](docs/platform-v2/BOUWVERIFICATIE_P0.md) §7 (review).
- Jelly Leon Web-CI op GitHub geslaagd (runs 42601333719 en 42610233474, 7/7 jobs, smoketest 30/30 op een GitHub-runner).
- Contract 1.2 (2026-11-09): [`PLATFORM_CONTRACTEN.md`](docs/platform-v2/PLATFORM_CONTRACTEN.md) en
  [`CONTRACT_1.2_CONFORMITEIT.md`](docs/platform-v2/CONTRACT_1.2_CONFORMITEIT.md) byte-gelijk overgenomen met drifttest
  (`tools/jelly-leon-web/contract_drift.py`, CI), strengere bewijsregels voor `EVIDENCE.json` (§11) — ADR-0010.
  JW3: op de eigen bouwmachine werkt `npm ci` (ook het `classList.js`-archief van GitHub) zonder omweg; volledige
  build, 68 tool-tests en smoketest fork 30/30 / stock 24/24 opnieuw lokaal geslaagd
  ([`BOUWVERIFICATIE_P0.md`](docs/platform-v2/BOUWVERIFICATIE_P0.md) §8). JW1 (12.x) volgt in een eigen fase vóór P4.
- Onafhankelijke review contract 1.2: alles opnieuw zoals de CI (75 tool-tests, vitest 160/160, build, smoketest
  fork 30/30 / stock 24/24); bewijscontrole fail-closed gemaakt ([`BOUWVERIFICATIE_P0.md`](docs/platform-v2/BOUWVERIFICATIE_P0.md) §9).
- Niet gevalideerd: echte tv's/telefoons (D15), echte NAS, een echte run van `upstream-sync.yml`.

## Documenten

| Document | Inhoud |
|---|---|
| [`docs/platform-v2/FORK_STRATEGIE.md`](docs/platform-v2/FORK_STRATEGIE.md) | hoe B03-uitbreidingen in de webclient komen (plugin/configuratie eerst, kleine haken) |
| [`docs/platform-v2/INVENTARIS.md`](docs/platform-v2/INVENTARIS.md) | bouwsysteem, Node, tests, lint, i18n, routes, delta-matrix |
| [`docs/platform-v2/PATCHES.md`](docs/platform-v2/PATCHES.md) | patchregister (CI-gecontroleerd) |
| [`docs/adr/`](docs/adr/README.md) | architectuurbesluiten ADR-0001…0012 (ADR-0011: upgrade naar 12.x; ADR-0012: contract 1.3) |
| [`docs/platform-v2/UPSTREAM_GEDRAG.md`](docs/platform-v2/UPSTREAM_GEDRAG.md) | register van upstream-gedrag, webdeel (haakpunten, ankercontrole) |
| [`docs/platform-v2/BOUWVERIFICATIE_P4-0.md`](docs/platform-v2/BOUWVERIFICATIE_P4-0.md) | metingen van P4-0 op v12.4 (commando's en uitkomsten) |
| [`docs/platform-v2/PLATFORM_CONTRACTEN.md`](docs/platform-v2/PLATFORM_CONTRACTEN.md) | platformcontract 1.4 (kopie, bron: `lvos04/ai-server-manager`; conformiteitslijsten `CONTRACT_1.4_CONFORMITEIT.md` en `CONTRACT_1.3_CONFORMITEIT.md`) |
| [`docs/platform-v2/EVIDENCE.json`](docs/platform-v2/EVIDENCE.json) | bewijs per Excel-ID (contract §11) |
| [`deploy/truenas/CUSTOM_APP.md`](deploy/truenas/CUSTOM_APP.md) | waarom er geen eigen Custom App is (zit in `jelly-leon`) |

## Ontwikkelen

```sh
npm ci                      # Node 24.22.2 / npm 11.19.1 (baseline.json → toolchain; ADR-0011)
npm test                    # vitest
npm run lint && npm run stylelint && npm run build:check
npm run build:production    # → dist/
# venv buiten de repo: upstream-eslint lint "./" en negeert geen .venv in de werkmap
python3.12 -m venv ~/.venvs/jelly-leon-web && ~/.venvs/jelly-leon-web/bin/pip install -r tools/jelly-leon-web/requirements-dev.txt
PY=~/.venvs/jelly-leon-web/bin/python
$PY tools/jelly-leon-web/patch_register_check.py
$PY tools/jelly-leon-web/check_fork_consistency.py
$PY tools/jelly-leon-web/workflow_check.py --overzicht
$PY tools/jelly-leon-web/upstream_gedrag_check.py --overzicht
$PY tools/jelly-leon-web/contract_drift.py            # --online (GitHub) of --bron-map ../ai-server-manager
$PY -m pytest -q -c tools/jelly-leon-web/pytest.ini tools/jelly-leon-web/tests
$PY tools/jelly-leon-web/e2e/web_smoke.py --modus fork --uitvoer /tmp/web-smoke   # vraagt Docker + Chromium
$PY tools/jelly-leon-web/e2e/upgrade_proef.py --uitvoer /tmp/upgrade          # 10.11.11 → 12.4, kijkgegevens vóór = na
```

Installatie gebeurt nooit vanuit deze repo: de webclient zit in de standaard TrueNAS Custom App `jelly-leon`
(`ghcr.io/lvos04/jelly-leon`), die het platform via de TrueNAS-API installeert.
