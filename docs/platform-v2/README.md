# TrueNAS Home Platform V2 — documentatie voor `jelly-leon-web`

Bron: uitvoeringspakket `TrueNAS_Home_Platform_V2_VOLLEDIG_2026-11-09.zip` (peildatum 9 november 2026).

**Rol van deze repo (vast besluit):** Fork van jellyfin/jellyfin-web — sinds P4-0 (2026-11-09) op **v12.4**
(herbasis vanaf v10.11.11, `docs/adr/ADR-0011-upgrade-12x-webclient.md`).

Hier staan alleen de eigen B-, I-, A- en promptdocumenten plus de gedeelde architectuur (`00_START`, `01_ARCHITECTUUR`, `05_TESTS`). Het volledige pakket en de Excel staan in `lvos04/ai-server-manager` onder `docs/platform-v2/`.

Onbekende NAS-gegevens (D01–D18) worden nooit met voorbeeldwaarden ingevuld; ze worden via de onboarding-wizard in de web-UI vastgelegd.

## B03 2.0 — universele mediaserver (goedgekeurd door de gebruiker op 2026-11-09)

- `02_BOUWPLANNEN/B03_UNIVERSELE_MEDIASERVER.md` (versie 2.0), `02_BOUWPLANNEN/B03_FASERING.md` en
  `02_BOUWPLANNEN/B03_BESLUITEN.md` zijn byte-gelijke kopieën uit `lvos04/ai-server-manager` (bron-commit `0f390bf`;
  `B03_BESLUITEN.md` sinds 2026-11-10 op `c63b32e`, met de besluiten van de gebruiker na contract 1.3), net als
  `00_START/INHOUDSOPGAVE.md`. Nooit hier bewerken: een nieuwe stand overnemen = opnieuw byte-gelijk kopiëren.
- **HARDE EIS van de gebruiker:** alle kijkgeschiedenis (gezien-status, hervatpunten, favorieten, beoordelingen, onthouden
  spoorkeuzes, gebruikers, rechten) en de MediaGuard-voortgang blijven altijd beschikbaar (bouwplan §10.9 en B03-015). Geen
  cutover zonder vóór/na-rapport per gebruiker en uitdrukkelijk akkoord van de gebruiker op elk verschil; de bestaande
  installatie blijft ongewijzigd als terugval.
- **Huidige mediaserver: Emby.** De overname vanuit Emby (B03-015, JLT-70…74) heeft prioriteit P0 en begint al in golf 0;
  de overnametool hoort bij jelly-leon. Emby blijft ongewijzigd draaien tot de gebruiker na de controlelijst "Emby
  verwijderen" (bouwplan §10.9.2) zelf besluit.
- Deze repo voert de webdelen uit (webhaken, webplugins, `config.json`-generator); welke rijen dat zijn, staat in
  `waarvan_uitvoerend` van `EXCEL_TAKEN_PER_REPO.json` in ai-server-manager (`docs/platform-v2/08_EXCEL/b03/`).
- ADR-nummers in die kopieën: een kaal ADR-0001…0011 is een ADR van **jelly-leon** (de server-fork; bijlage C van het
  bouwplan), behalve waar "web" of "jelly-leon-web" erbij staat (bv. "web ADR-0001" = de uitbreidingsladder van deze
  repo); "ADR-0016…0020 in `docs/adr/`" zijn van ai-server-manager. De voorstellen ADR-B03-01…13 staan in jelly-leon als
  ADR-0015…0024 (overzicht in `lvos04/jelly-leon` `docs/adr/README.md`).
- `EXCEL_TAKEN.json` bevat de volledige B03-set: B03-001…079 (de uitgebreide rijen B03-004/005/007/009/010/013 vervangen
  de oude rijen; de oude tekst staat er letterlijk vooraan in) en de testrijen JLT-01…74 (conventie van ai-server-manager:
  Fase `P6 - E2E`, Soort `Testen`, startstatus en bewijsrijen in `Afhankelijkheid`). Nooit `Gereed` of `Geslaagd`.

## Platformcontract 1.4

- [`PLATFORM_CONTRACTEN.md`](PLATFORM_CONTRACTEN.md) (`contracts 1.4`) en
  [`CONTRACT_1.4_CONFORMITEIT.md`](CONTRACT_1.4_CONFORMITEIT.md) zijn **byte-gelijke kopieën** uit
  `lvos04/ai-server-manager` (bron van waarheid) op `ai-server-manager@59e30bf` (C1.4-ALG-01, Gate P5 G-35); de
  1.3-lijst [`CONTRACT_1.3_CONFORMITEIT.md`](CONTRACT_1.3_CONFORMITEIT.md) houdt de bestaande punten voor deze repo; de 1.2-lijst
  [`CONTRACT_1.2_CONFORMITEIT.md`](CONTRACT_1.2_CONFORMITEIT.md) blijft als historie staan, byte-gelijk aan dezelfde
  bron-commit. Nooit hier bewerken: een nieuwe stand overnemen = opnieuw byte-gelijk kopiëren en bron-commit + sha256 in
  `tools/jelly-leon-web/contract_drift.py` bijwerken. De drifttest (`contract_drift.py`, tests in
  `tools/jelly-leon-web/tests/test_contract_drift.py`) draait in de CI-job *forkregels* online tegen de bron.
- Verwijzingen in de kopieën naar `ai-server-manager:<pad>` (bv. `ai-server-manager:docs/adr/ADR-0027-contract-1-3.md`)
  gaan over bestanden in `ai-server-manager`, niet over de ADR's van deze repo.
- Wat 1.3 voor deze repo betekent (C1.3-JLW-01/02, C1.3-ALG-01…05, repowerk C07):
  [`docs/adr/ADR-0012-contract-1-3.md`](../adr/ADR-0012-contract-1-3.md); 1.2 (JW1–JW3, A1–A7):
  [`docs/adr/ADR-0010-contract-1-2.md`](../adr/ADR-0010-contract-1-2.md).
- `EVIDENCE.json` volgt §11 van 1.3; `tools/jelly-leon-web/check_fork_consistency.py` bewaakt dat in de CI (ook de
  regels voor contractpunten `C1.3-…`/`C1.2-…` en reviews `REVIEW-jelly-leon-web-…`).

## Bestanden

- `PLATFORM_CONTRACTEN.md` (kopie, `contracts 1.4`)
- `CONTRACT_1.4_CONFORMITEIT.md` (kopie)
- `CONTRACT_1.3_CONFORMITEIT.md` (kopie)
- `CONTRACT_1.2_CONFORMITEIT.md` (kopie, historie)
- `00_START/BESLUITEN_EN_ONBEKENDEN.md`
- `00_START/INHOUDSOPGAVE.md`
- `00_START/INHOUD_CONTROLE.json`
- `00_START/LEES_MIJ_EERST.md`
- `00_START/SHA256SUMS.txt`
- `01_ARCHITECTUUR/01_PROJECTCHARTER.md`
- `01_ARCHITECTUUR/02_DATA_EIGENAARSCHAP.md`
- `01_ARCHITECTUUR/03_RISICO_AUTONOMIE.md`
- `01_ARCHITECTUUR/04_GEGEVENS_EN_STORAGE.md`
- `01_ARCHITECTUUR/05_OPERATIES_EN_UPDATES.md`
- `01_ARCHITECTUUR/06_FASERING_EN_GATES.md`
- `01_ARCHITECTUUR/07_API_EN_EVENTSCHEMA.md`
- `01_ARCHITECTUUR/08_UI_EN_INTERACTIES.md`
- `02_BOUWPLANNEN/B03_UNIVERSELE_MEDIASERVER.md` (versie 2.0, kopie)
- `02_BOUWPLANNEN/B03_FASERING.md` (kopie)
- `02_BOUWPLANNEN/B03_BESLUITEN.md` (kopie)
- `03_INSTALLATIE/I06_JELLYFIN.md`
- `03_INSTALLATIE/I24_UNIVERSELE_MEDIASERVER.md`
- `04_BESTAANDE_APPS/A17_JELLYFIN.md`
- `05_TESTS/GEBRUIKERSWENSEN_TRACEERBAARHEID.md`
- `05_TESTS/INTEGRALE_E2E_TESTMATRIX.md`
- `06_TEMPLATES/PROMPTS_PER_APP/PROMPT_B03_UNIVERSELE_MEDIASERVER.md`
