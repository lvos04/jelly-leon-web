# Patchregister jelly-leon-web (core-patches op upstream-bestanden)

Basis: `jellyfin/jellyfin-web` **v12.4** (`0a580ce8df89282dfd120b6d5efb8e106da23bd5`, zie
`tools/jelly-leon-web/baseline.json`; herbasis van P4-0, ADR-0011). Elke wijziging aan een bestand **buiten** de
fork-eigen paden (`tools/jelly-leon-web/fork_paths.txt`) ten opzichte van die basis is een **core-patch** en moet hier
staan (ADR-0001, ADR-0002). `tools/jelly-leon-web/patch_register_check.py` controleert dat in CI (job *Forkregels*):

- een niet-geregistreerd gewijzigd, toegevoegd, verwijderd of hernoemd upstream-bestand → CI faalt;
- een geregistreerd bestand dat niet (meer) afwijkt → CI faalt (register verouderd, bv. na upstream-acceptatie);
- `LICENSE` en `CONTRIBUTORS.md` mogen **nooit** afwijken (GPL-credits);
- een patch op `package.json` moet het veld **Technische identiteit** invullen: `name` blijft `jellyfin-web` en `version`
  blijft de upstream-versie (ADR-0003/ADR-0005; `check_fork_consistency.py` bewaakt dat apart).

**Volgorde vóór een core-patch** (ADR-0001): server/upstream-configuratie → bestaande upstream-plugin → eigen
serverplugin (`lvos04/jelly-leon`, `plugins/`) met een configuratiepagina → web-configuratie (`config.json`:
`menuLinks`, `plugins`) → fork-eigen code in `src/jelly-leon/` of `src/plugins/jellyLeon/` → pas dan een kleine,
geïsoleerde haak in een upstream-bestand (liefst één regel die fork-eigen code aanroept).

**Vorm per patch** (de checker leest deze tabelvelden): kop `## JLW-NNNN — titel`; `Status` ∈ `actief` |
`upstream-aangeboden` | `vervallen`; `Bestanden` met elk pad tussen backticks; verplicht ook `Doel`,
`Waarom geen plugin/configuratie`, `Upstream-PR-kans` en `Test`. Aanbevolen: `Sinds`, `B03-taak`, `Wijziging`,
`Bekend bij volgende sync`.

**Nummering** (bouwplan B03 §10.11): een JLW-nummer wordt pas toegekend als de patch echt bestaat, in volgorde. De
P0-planning noemde drie *geplande* haken "JLW-0001…0003"; die nummers zijn nooit aan een echte patch gegeven en zijn
vervallen. De haken heten nu met hun werknaam uit het bouwplan (H-ITEMDETAILS, H-ROUTE, H-PLAYBACKINFO, …) en krijgen
een nummer bij de echte patch. Daardoor zijn **JLW-0001** (guard) en **JLW-0002** (zichtbare naam) de eerste twee
echte patches; "opvolger van JLW-0001" in het bouwplan betekent dus H-ITEMDETAILS (zie ADR-0011 in deze repo).

## Overzicht

| ID | Titel | Soort | Status |
|---|---|---|---|
| JLW-0001 | Repository-guard op upstream-workflow `workflow_run.yml` | workflow-guard (veiligheid) | actief |
| JLW-0002 | Zichtbare naam "Jelly Leon" (titel, PWA-manifest, standaardpaginatitel) | merk (alleen zichtbare naam) | actief |
| JLW-0003 | Bronverwijzingen naar Forgejo | documentatie en pakketmetadata | actief |
| JLW-0004 | Haak H-HOME: startschermrij "Aanbevolen voor jou" en sectie "Anime" | haak (één import en één aanroep) | actief |
| JLW-0005 | CLAUDE.md met repo-specifieke kennis | documentatie (geen code) | actief |
| JLW-0006 | Haak H-SYNCPLAY-MENU: extra items in het SyncPlay-menu (Modern) | haak (één import en één aanroep, render-slot) | actief |
| JLW-0007 | Haak H-ITEMDETAILS: kwaliteitslabel op de detailpagina | haak (één import en één aanroep) | actief |
| JLW-0008 | Haak H-DEVICEPROFILE: rolbepaling, capability-probe en profieladvies | haak (één import en één aanroep) | actief |
| JLW-0009 | Haak H-PLAYBACKINFO: blok "Jelly Leon" in Playback Info | haak (één import en één aanroep) | actief |
| JLW-0010 | Haak H-ROUTE: eigen gebruikersroutes "Dit apparaat" en scènezoeker (Modern en Legacy) | haak (één import en één aanroep per layout) en routepagina | actief |
| JLW-0011 | Haak H-SKIPTEXT: knoptekst per segmenttype op de skip-knop | haak (één import en één aanroep) | actief |
| JLW-0012 | Haak H-SEGACTION: standaardactie en voorkeur per gebruiker voor segmenten | haak (één import en één aanroep) | actief |
| JLW-0013 | Haak H-SYNCPLAY-SKIP: in een SyncPlay-groep eerst vragen in plaats van overslaan | haak (één import en één aanroep) | actief |
| JLW-0014 | Haak H-LIVETV-EDITOR: overlapwaarschuwing in de opname-editor | haak (één import en één aanroep) | actief |
| JLW-0015 | Haak H-LIVETV-RECORDINGS: opnamestatus op het opnamescherm van Live TV | haak (één import en één aanroep) | actief |
| JLW-0016 | Haak H-LIVETV-CREATE: overlapwaarschuwing vóór het aanmaken van een opname | haak (één import en één aanroep, plus de afbreekregel) | actief |

## JLW-0001 — Repository-guard op upstream-workflow `workflow_run.yml`

| Veld | Waarde |
|---|---|
| Status | actief |
| Sinds | 2026-11-09 (P4-0, herbasis op v12.4) |
| B03-taak | B03-014 (webdeel), B03-013 (upstream-sync) |
| Doel | Het in v12.0 toegevoegde upstream-bestand `.github/workflows/workflow_run.yml` geeft `JF_BOT_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` en `CLOUDFLARE_API_TOKEN` door aan herbruikbare workflows (automation, Cloudflare Pages-deploy) zonder repository-guard. In de fork mogen die jobs nooit draaien (geen deploy, geen bot, geen lege geheimen). |
| Bestanden | `.github/workflows/workflow_run.yml` |
| Wijziging | 2 regels: job `automation` krijgt `if: ${{ github.repository == 'jellyfin/jellyfin-web' }}`; de `if:` van job `deploy` wordt `github.repository == 'jellyfin/jellyfin-web' && github.event.workflow_run.conclusion == 'success'`. Job `metadata` (alleen `GITHUB_TOKEN`, alleen lezen) blijft ongewijzigd. |
| Waarom geen plugin/configuratie | Upstream-workflows staan buiten de fork-eigen paden; uitzetten via de GitHub-instellingen is onzichtbaar in de repo en wordt bij een sync niet gecontroleerd. Een guard in hetzelfde patroon als upstream zelf gebruikt (`push.yml`, `pull_request.yml`) is de kleinste zichtbare, door CI bewaakte wijziging (ADR-0007). |
| Upstream-PR-kans | Redelijk: upstream bewaakt de deploy-jobs in `push.yml` en `pull_request.yml` al met dezelfde guard; in `workflow_run.yml` ontbreekt hij. Nog niet aangeboden (R2: alleen na besluit van de gebruiker). |
| Test | `tools/jelly-leon-web/workflow_check.py` (CI-job *forkregels* én de sync-job van `upstream-sync.yml`): zonder deze patch faalt de controle met 10 onbewaakte geheimgebruiken (gemeten na de herbasis, 2026-11-09). `tests/test_workflow_check.py::test_upstream_workflow_run_v124_without_guard_fails_and_jlw_0001_fixes_it`; de guard moet een conjunct op het hoogste niveau zijn (`::test_guard_must_be_top_level_conjunct`). |
| Bekend bij volgende sync | Wijzigt upstream de `if:`-regels of jobnamen, dan geeft de herbasis een conflict (exit 2) of faalt `workflow_check.py`; guard dan op de nieuwe regels zetten. Vervalt als upstream de guard zelf toevoegt (de checker meldt dan "wijkt niet meer af"). |

## JLW-0002 — Zichtbare naam "Jelly Leon" (titel, PWA-manifest, standaardpaginatitel)

| Veld | Waarde |
|---|---|
| Status | actief |
| Sinds | 2026-11-09 (P4-0; BG-02: de eerste Jelly Leon-release is op 12.x) |
| B03-taak | B03-001 (branding, ADR-0003), B03-014 (webdeel), contract 1.2 JW2 |
| Doel | De webclient heet zichtbaar "Jelly Leon": browsertitel, `<meta name="application-name">`, de naam en korte naam van de PWA (`manifest.json`) en de standaardtitel die `libraryMenu.js` zet zolang de servernaam nog niet bekend is. Dit is de **enige** merkwijziging. |
| Bestanden | `src/index.html`, `src/manifest.json`, `src/scripts/libraryMenu.js` |
| Wijziging | 5 regels, elk exact `Jellyfin` → `Jelly Leon`: `index.html` (application-name, `<title>`), `manifest.json` (`name`, `short_name`), `libraryMenu.js` (`let documentTitle = 'Jelly Leon';`). Niets toegevoegd of weggehaald. |
| Technische identiteit | Niet geraakt: `package.json` (`jellyfin-web` 12.4.0), clientnaam `appName` "Jellyfin Web" en `__PACKAGE_JSON_VERSION__` richting de server, `MediaBrowser`-autorisatieheader, localStorage-sleutels (`jellyfin_credentials`), routes, `config.json`-structuur, upstream-stringbestanden (teksten als "Jellyfin Server" blijven), het Jellyfin-logo en de favicons. Gecontroleerd door de smoketest (`/Sessions`: Client "Jellyfin Web" 12.4.0). |
| Waarom geen plugin/configuratie | Stap 1 (server): `BrandingOptions` kent alleen login-disclaimer, eigen CSS en splashscreen; de servernaam (`ServerName`) verschijnt in 12.x wel in de werkbalk en titel, maar is per installatie instelbaar en geen productnaam. Stap 3 (`config.json`): `webSettings.js` kent alleen `includeCorsCredentials`, `multiserver`, `themes`, `menuLinks`, `servers`, `plugins` — geen naam. `index.html` en `manifest.json` zijn statische upstream-bestanden die webpack ongewijzigd uitlevert. Een eigen naamconfiguratie toevoegen zou een grotere patch zijn dan deze vijf regels. |
| Upstream-PR-kans | Nihil (eigen merk). |
| Test | `check_fork_consistency.py` (CI *forkregels* en sync): in de bestanden uit `baseline.json` → `zichtbare_naam` is elke afwijkende regel exact de upstream-regel met "Jellyfin" → "Jelly Leon", regelaantal gelijk, en de naam is echt toegepast (`tests/test_patch_register_and_consistency.py::test_zichtbare_naam_*`). Web-client-smoketest: fork-build serveert titel, application-name en manifest "Jelly Leon"; de stock-webclient "Jellyfin"; na terugzetten naar stock weer "Jellyfin" en daarna vooruit weer "Jelly Leon" (`test-evidence/p40-web-smoke/`). |
| Bekend bij volgende sync | Verandert upstream een van deze regels, dan geeft de 3-weg-toepassing van de herbasis een conflict (exit 2) of meldt `check_fork_consistency.py` een afwijking die geen pure naamwijziging is; dan de regel opnieuw beoordelen. Logo/woordmerk (afbeelding in `@jellyfin/ux-web`) blijft Jellyfin tot de gebruiker een eigen logo kiest (followup). |

## JLW-0003 — Bronverwijzingen naar Forgejo

| Veld | Waarde |
|---|---|
| Status | actief |
| Doel | De clone-instructie, badges en npm-metadata verwijzen naar de Forgejo-repository van de webfork. |
| Bestanden | `README.md`, `package.json` |
| Technische identiteit | De pakketnaam en versie volgen de upstream-basis. Alleen het veld `repository` wijst naar de fork. |
| Waarom geen plugin/configuratie | Git en npm lezen deze gegevens uit de README en de pakketmetadata. |
| Upstream-PR-kans | Fork-specifiek. |
| Test | `patch_register_check.py` controleert de geregistreerde bestanden. `check_fork_consistency.py` bewaakt de pakketidentiteit en het lockbestand. |

## JLW-0004 — Haak H-HOME: startschermrij "Aanbevolen voor jou" en sectie "Anime"

| Veld | Waarde |
|---|---|
| Status | actief |
| Sinds | 2026-11-30 (S-G4-20, golf 4; BG-15 optie 1: rij via een kleine geregistreerde webhaak, Modern en Legacy) |
| B03-taak | B03-036 (deel rij en kaartmenu), JLT-14 (deel web), B03-002 (webdeel: sectie Anime, S-G3-31) |
| Doel | Het startscherm krijgt de eigen rij "Aanbevolen voor jou" (plus hooguit twee extra rijen) uit `GET /media/v1/recommendations/home` van de serverplugin (B03-035), met het eigen kaartmenu (bouwplan B03 §F2.6.1 W-1). |
| Bestanden | `src/components/homesections/homesections.js` |
| Wijziging | 2 regels in `loadSections`, gedeeld door Modern en Legacy: `import { jlHook } from 'jelly-leon/hooks';` en, direct nadat de lege secties staan, `void jlHook('home.sections', { elem, apiClient, user, userSettings });`. Fire-and-forget: het startscherm wacht er nooit op. De handler is `src/jelly-leon/recommendations/homeRow.ts` (dynamische import via de haakmodule); die roept naast de rij ook de sectie "Anime" aan (`src/jelly-leon/library/animeRow.ts`, S-G3-31). De sectie gebruikt dezelfde haak en dezelfde twee upstream-regels: geen nieuwe haak. |
| Foutgrens | `jlHook` keert altijd terug (onbekende naam, mislukte import, fout in de handler). De handler zet zijn eigen sectie naast de upstream-secties en raakt die niet aan: bij 404, 501, 401, 403 of "uit" verdwijnt de eigen sectie zonder spoor (DOM gelijk aan stock); bij 503, time-out van 3 s of een andere fout blijft alleen de regel "Aanbevelingen zijn nu niet beschikbaar." Tegen een stock-server (geen plugin) is het resultaat 404: geen rij. |
| Waarom geen plugin/configuratie | Stap 1-3 (server, upstream-plugin, `config.json`): jellyfin-web 12.x kent geen uitbreidingspunt voor startschermsecties; `HomeSectionType` is een vaste lijst die de server ook vastlegt (`DisplayPreferences`). Een webplugin via `config.json` krijgt geen toegang tot `loadSections`. Fork-eigen code alleen (stap 4) bereikt het startscherm niet zonder één aanroep in de upstream-controller. |
| Upstream-PR-kans | Klein: upstream heeft geen haaksysteem voor startschermsecties. |
| Test | `src/jelly-leon/recommendations/homesectionsHook.test.ts` (de echte `loadSections` met de echte haakmodule: de handler krijgt de context, het startscherm wacht niet en blijft staan als de handler gooit of afwijst; zonder deze patch faalt de proef). `src/jelly-leon/recommendations/homeRow.test.ts` (alle toestanden van W-1, de foutgrens, het kaartmenu en geen schrijven in browseropslag) en de opening van de dialogen W-2 tot en met W-4 (S-G4-45; die dialogen in `dialog.ts`, `whyDialog.ts`, `onboardingDialog.ts` en `settingsDialog.ts` gebruiken deze haak niet en voegen geen haak of route toe; proeven in `dialogs.test.ts`). Browser: `tools/jelly-leon-web/e2e/web_smoke.py` (zonder aanbevelingsmodule: geen eigen rij en tien upstream-secties; met `--aanbevelingen rij` tegen een Jelly Leon-image: de rij staat er; met `--anime afwezig` geen sectie Anime en tien upstream-secties, met `--anime mock` staat de sectie er met één kaart, de ID's als tekst en zonder uitgevoerde HTML). Sectie Anime: `src/jelly-leon/library/animeRow.test.ts` (laden, leeg, 404/501/401/403 gelijk aan stock, 503/422/time-out/netwerk alleen de regel, tekst in plaats van HTML, volgende pagina, fout in de kaartopbouw) en de aanroep in `homeRow.test.ts`; de proeven van de e2e-controle staan in `tools/jelly-leon-web/tests/test_web_smoke_anime.py`. Ankercontrole UG-WEB-7 in `UPSTREAM_GEDRAG.md`. |
| Bekend bij volgende sync | Verandert upstream `loadSections` of de opbouw `.section<n>` van de secties, dan geeft de herbasis een conflict of faalt UG-WEB-7; de plaatsing (`placeRow` in `homeRow.ts`) volgt de sectievolgorde van `getAllSectionsToShow` en moet dan mee. |

## JLW-0006 — Haak H-SYNCPLAY-MENU: extra items in het SyncPlay-menu (Modern)

| Veld | Waarde |
|---|---|
| Status | actief |
| Sinds | 2026-12-01 (S-G3-24, golf 3; BG-14 zonder besluit: alleen de weergave Modern) |
| B03-taak | B03-024 (webdeel, W1 en W4), JLT-01/JLT-02 (deel web) |
| Doel | Het SyncPlay-menu van de Modern-werkbalk krijgt de eigen Watch Together-items (bouwplan B03 §F1.6.1 W1): nu *Deelnemers en synchronisatie* (W4, `GET /media/v1/watch/groups/{id}/diagnostics`); de andere items van W1 volgen met hun serverfuncties. |
| Bestanden | `src/apps/modern/components/AppToolbar/menus/SyncPlayMenu.tsx` |
| Wijziging | 2 regels: `import { JlHookSlot } from 'jelly-leon/hooks/JlHookSlot';` en, direct na `{menuItems}` in `<Menu>`, `<JlHookSlot name='syncplay.menu' ctx={{ open, isSyncPlayEnabled, currentGroup, onMenuClose, apiClient: __legacyApiClient__ }} />`. De handler is `src/plugins/jellyLeon/watchTogether/menu.tsx` (dynamische import via de haakmodule). Legacy (`src/plugins/syncPlay/ui/groupSelectionMenu.js`) blijft ongewijzigd tot besluit BG-14 (WT-B5). |
| Foutgrens | Twee lagen: de error boundary van `JlHookSlot` (onbekende naam, mislukte import, gooiend onderdeel → niets) en een eigen boundary in `menu.tsx` (fout in de fork-items → niets + één toast "Watch Together is nu niet bereikbaar; samen kijken werkt gewoon door"). De upstream-items blijven altijd staan. Capabilities 404/501 (stock-server, module uit): geen eigen items en geen melding. |
| Waarom geen plugin/configuratie | Stap 1-3 (server, upstream-plugin, `config.json`): een webplugin via `config.json` bereikt de SyncPlay-kern (plugin-instance, events) maar niet de inhoud van het React-menu; jellyfin-web 12.x kent geen uitbreidingspunt voor menu-items. Het zaad en de telemetrie draaien daarom zonder haak in de webplugin `src/plugins/jellyLeon/watchTogether/plugin.ts`; alleen de menu-items vragen één render-slot in het upstream-menu. |
| Upstream-PR-kans | Klein: upstream heeft geen haaksysteem voor menu-items. |
| Test | `src/jelly-leon/watchTogether/syncPlayMenuHook.test.tsx` (de echte `SyncPlayMenu` met de echte haakmodule: het slot krijgt de menucontext; een gooiend fork-onderdeel laat precies de upstream-items staan; zonder deze patch falen beide proeven). `src/jelly-leon/watchTogether/menu.test.tsx` (toestanden van W1: laden, 404/501, onbereikbaar, eigen foutgrens; W4 met namen als tekst en "—" voor niet-gemeten velden). Ankercontrole UG-WEB-8 in `UPSTREAM_GEDRAG.md`. |
| Bekend bij volgende sync | Verandert upstream de opbouw van `SyncPlayMenu` (de `<Menu>` met `{menuItems}`) of de hook `useSyncPlay`, dan geeft de herbasis een conflict of faalt UG-WEB-8; de context van het slot moet dan mee. |

## JLW-0007 — Haak H-ITEMDETAILS: kwaliteitslabel op de detailpagina

| Veld | Waarde |
|---|---|
| Status | actief |
| Sinds | 2026-12-03 (S-G3-25, golf 3; BG-24 zonder besluit: label voor gebruikers standaard uit via `Quality.ShowLabelToUsers` op de server) |
| B03-taak | B03-057 (webdeel, W4 label), EX36 (deel web), JLT-38 (deel web) |
| Doel | De detailpagina (Modern en Legacy laden dezelfde controller) krijgt het kwaliteitslabel uit `GET /media/v1/quality/items/{itemId}` (Q2) van de serverplugin, direct onder de tweede inforegel. Beheerder: "Kwaliteit: 1 probleem – beeld rond 29:01" (aantal open bevindingen, categorie en tijdcode van de eerste). Gebruiker: alleen als de server `label: "bekend_probleem"` teruggeeft "Bekend probleem met dit bestand; de beheerder is op de hoogte." Geen "Meld een probleem" (BG-24: melden uit). Dit is de ene B03-009-haak van het bouwplan: de knop en dialoog van B03-009/F3 worden later extra afnemers van dezelfde haak, zonder tweede patch. |
| Bestanden | `src/apps/legacy/controllers/itemDetails/index.js` |
| Wijziging | 2 regels: `import { jlHook } from 'jelly-leon/hooks';` en, in `reloadFromItem` direct na `renderTrackSelections(page, instance, item);`, `void jlHook('itemdetails.reload', { page, item, user, apiClient });`. Fire-and-forget: de detailpagina wacht er nooit op. De handler is `src/jelly-leon/hooks/itemDetails.ts` (dynamische import via de haakmodule): die verdeelt de aanroep over de afnemers `src/jelly-leon/quality/itemLabel.ts` (teksten in `src/jelly-leon/quality/strings.ts`) en, sinds S-P5-120, `src/jelly-leon/subtitles/entry.ts` (ingang "Ondertitels (Jelly Leon)" naar de dialoog W2 en de correctie-editor W3, B03-048/B03-049); elke afnemer met een eigen foutgrens. Geen tweede upstream-wijziging. Het verzoek bevat alleen het item-ID. |
| Foutgrens | `jlHook` keert altijd terug (onbekende naam, mislukte import, fout in de handler). De verdeler roept elke afnemer in een eigen `try/catch` aan: een gooiende afnemer laat de andere en de pagina staan. Het kwaliteitslabel zet alleen een eigen element met klasse `jlQualityLabel` (tekst via `textContent`) en raakt de upstream-elementen niet aan. De ondertitelafnemer voegt één eigen knop (klasse `jlSubtitlesEntry`) toe aan de upstream-container `.mainDetailButtons`; die container en de upstream-knoppen erin worden verder niet gewijzigd. Zonder geldig antwoord van route 1 voor hetzelfde item (404 kind, stock of module uit, 501, 403, 5xx, netwerkfout) of zonder `.mainDetailButtons` komt er geen knop en geen melding. 404 (module uit, stock-server, item dat de gebruiker niet mag zien: EX36), 401, 403, 501, 5xx, netwerkfout, een ongeldig antwoord, een antwoord voor een ander item of `label: null` (instelling uit): geen label en geen melding, de pagina is gelijk aan upstream. Een trager antwoord van een eerdere aanroep zet geen label meer. |
| Waarom geen plugin/configuratie | Stap 1-3 (server, upstream-plugin, `config.json`): jellyfin-web 12.x kent geen uitbreidingspunt op de detailpagina; een webplugin via `config.json` krijgt geen toegang tot `reloadFromItem` of de pagina-DOM bij het laden van een item. Fork-eigen code alleen (stap 4) weet niet wanneer de detailpagina een item toont zonder één aanroep in de upstream-controller. |
| Upstream-PR-kans | Klein: upstream heeft geen haaksysteem voor de detailpagina. |
| Test | `src/jelly-leon/quality/itemDetailsHook.test.ts` (plaatsing: precies één import en één niet-ge-awaite aanroep in `reloadFromItem`, faalt zonder deze patch; de echte haakmodule met de echte tabelregel geeft de context door en keert terug als de handler gooit of afwijst). `src/jelly-leon/quality/itemLabel.test.ts` (label voor beheerder en gebruiker, alle negatieve antwoorden zonder label en zonder consolefout, alleen het item-ID in het verzoek, herladen en een trager eerder antwoord, tekst in plaats van HTML). Browser: `tools/jelly-leon-web/e2e/web_smoke.py --kwaliteit afwezig` (stock-server, Q2 404: geen label, geen fout van de paginacode) en `--kwaliteit mock` (de browser beantwoordt Q2: label bij een bevinding; geen label bij 404, 403, 500, een ongeldig antwoord en label uit; Modern en Legacy); proeven van de controle in `tools/jelly-leon-web/tests/test_web_smoke_quality.py`. Ondertitels: `src/jelly-leon/subtitles/subtitles.test.ts` (ingang, W2, een gooiende afnemer laat het label en de pagina staan) en `src/jelly-leon/subtitles/editor.test.ts` (W3); browser `tools/jelly-leon-web/e2e/web_smoke.py --ondertitels afwezig|mock`. Ankercontrole UG-WEB-1 t/m UG-WEB-3 (haakpunt) en UG-WEB-20 (plek van het label, `.itemMiscInfo-secondary` in `index.html`) in `UPSTREAM_GEDRAG.md`. |
| Bekend bij volgende sync | Verandert upstream `reloadFromItem` (naam, parameters of de aanroep `renderTrackSelections`) of de sjabloonregel `.itemMiscInfo-secondary`, dan geeft de herbasis een conflict of faalt UG-WEB-1 (signatuur van `reloadFromItem`) of UG-WEB-20 (`.itemMiscInfo-secondary` in `index.html`); zonder `.itemMiscInfo-secondary` toont de handler geen label (de pagina blijft werken). Hernoemt of verplaatst upstream de knoppencontainer `.mainDetailButtons` (in `index.html` van de detailpagina), dan komt er stil geen ingang "Ondertitels (Jelly Leon)" (de pagina blijft werken); daar is nog geen ankercontrole voor, dus bij elke sync `.mainDetailButtons` nalopen. |

## JLW-0008 — Haak H-DEVICEPROFILE: rolbepaling, capability-probe en profieladvies

| Veld | Waarde |
|---|---|
| Status | actief |
| Sinds | 2026-12-06 (S-G4-21, golf 4; BG-26: officiële apps standaard ongewijzigd upstream, advies alleen na opt-in) |
| B03-taak | B03-065 (webdeel 1: rolbepaling, probe E2 en profieladvies E1 samenvoegen), JLT-42 (deel web), JLT-48 (deel webprofiel) |
| Doel | `getDeviceProfile` bepaalt de clientrol (`jelly_leon_web`, `jelly_leon_app` met `jellyLeonBuild === true`, of `official_app_serverweb`), haalt het profieladvies op via `GET /media/v1/devices/self/advice` (E1, ETag-cache in geheugen), voert hooguit eenmaal per clientversie een capability-probe uit (≤ 2 s, ≤ 64 KiB naar `PUT /media/v1/devices/self/probe`, E2) en voegt uitsluitend bevestigde en beperkende regels samen met het upstream-profiel. |
| Bestanden | `src/components/apphost.js` |
| Wijziging | Eén import (`import { jlHook } from 'jelly-leon/hooks';`) en één aanroep `jlHook('deviceProfile', { item, profileBuilder, buildProfile, nativeShell: window.NativeShell, appVersion: __PACKAGE_JSON_VERSION__ })` in `function getDeviceProfile(item)`, die zowel het browserpad (`profileBuilder(getBaseProfileOptions(item))`) als het pad via `window.NativeShell.AppHost.getDeviceProfile` dekt terwijl de daaropvolgende instellingen (`maxVideoWidth`, voorkeurscodecs) ongewijzigd blijven. De handler staat in `src/jelly-leon/deviceProfile/deviceProfileHook.ts` (dynamische import via de haakmodule) met modules voor rolbepaling (`role.ts`), probe (`probe.ts`), samenvoegen (`merge.ts`), API (`api.ts`) en teksten (`strings.ts`). |
| Foutgrens | `Promise.resolve().then(() => jlHook(...)).catch(() => undefined)` in `apphost.js` plus `try/catch` in `jlHook`: bij een onbekende haaknaam, mislukte import, fout in de handler, module uit (`advice_active: false`), 404/501/503 of time-out op E1 (1,5 s) valt `getDeviceProfile` direct terug op `buildProfile()`, wat byte-gelijk het ongewijzigde upstream-profiel levert. Een officiële app zonder marker `jellyLeonBuild` en zonder opt-in (E8b uit) keert direct terug zonder enig verzoek naar E1 of E2 en laat `profileBuilder()` ongewijzigd. |
| Opt-in officiële app (E8b) | Fail-closed uit: de opt-in wordt alleen gelezen uit de lokale sleutel `jl_device_client_advice:<deviceId>`. Er is nog geen schrijver: het scherm "Dit apparaat" (S-G4-41, `PUT /media/v1/devices/self/correction`) of S-G4-30 zet die lokale stand. Tot dan krijgt een officiële app (`official_app_serverweb`) nooit advies en blijft het profiel byte-gelijk upstream, ook als E8b op de server aan staat. Er wordt nooit vooraf een E1-verzoek gestuurd. |
| Samenvoegregels (I1) | `restrict`-regels geven geen `audioChannels` aan de upstreambouwer (upstream zet het niet, een grens zou verruimen); `MaxAudioChannels` en `AudioChannels`-voorwaarden worden na het bouwen alleen verlaagd tot `min(bestaand, max)`. Een bevestigde `supportsHdr10`-verruiming zonder eigen bevestigde `supportsHlg`-regel houdt HLG op de upstreamwaarde, omdat upstream `supportsHlg` afleidt van `supportsHdr10`. Getoetst met de echte `browserDeviceProfile` in `merge.upstream.test.ts`. |
| Waarom geen plugin/configuratie | Stap 1-3 (server, upstream-plugin, `config.json`): jellyfin-web 12.x kent geen uitbreidingspunt of hook rond `appHost.getDeviceProfile` en `browserDeviceProfile.js`. Een webplugin via `config.json` kan de `builderOpts` (`supportsHdr10`, `supportsDolbyVision`, `supportsDts`, `supportsTrueHd`, `enablePgsRender`) en `CodecProfiles`/`DirectPlayProfiles` niet vóór `PlaybackInfo` aanpassen zonder één aanroep in `getDeviceProfile`. |
| Upstream-PR-kans | Klein: upstream heeft geen haaksysteem voor apparaatprofielen. |
| Test | `src/jelly-leon/deviceProfile/deviceProfileHook.test.ts` (echte `appHost.getDeviceProfile` en echte haakmodule; byte-gelijk aan upstream bij module uit, bij nagebootste `NativeShell` zonder marker en zonder opt-in met 0 verzoeken aan E1/E2, bij 404/501/time-out en bij een geforceerde fout; herkenning `jellyLeonBuild === true`; `probe_requested` eenmaal per clientversie). `src/jelly-leon/deviceProfile/merge.test.ts` (beperkende regels, bevestigde vs. onbevestigde verruiming, negatief c). `src/jelly-leon/deviceProfile/probe.test.ts` (MediaCapabilities/matchMedia/canPlayType/AudioContext, time-out ≤ 2 s, weigering > 64 KiB, negatief e). `src/jelly-leon/deviceProfile/role.test.ts` (rolbepaling en opt-in). Browser: `tools/jelly-leon-web/e2e/web_smoke.py --apparaatprofiel afwezig|mock` (`tests/test_web_smoke_device_profile.py`). Ankercontrole UG-WEB-10 in `UPSTREAM_GEDRAG.md`. |
| Bekend bij volgende sync | Verandert upstream de signatuur of opzet van `function getDeviceProfile(item)` of `window.NativeShell.AppHost.getDeviceProfile`, dan faalt UG-WEB-10 of geeft de herbasis een conflict; de omhulling `buildProfile` en de haakaanroep moeten dan mee. |

## JLW-0009 — Haak H-PLAYBACKINFO: blok "Jelly Leon" in Playback Info

| Veld | Waarde |
|---|---|
| Status | actief |
| Sinds | 2026-12-06 (S-G4-22, golf 4) |
| B03-taak | B03-065 (webdeel 2: uitleg bij de afspeelbeslissing), B03-067 (kwaliteitslabel en uitleg), JLT-47 (webdeel) |
| Doel | Playback Info toont na de upstream-regels een blok "Jelly Leon" uit `GET /media/v1/playback/sessions/{playSessionId}/explain` (E5, W2): rol van de client, methode, terugval, redenen, toegepaste regels, node, routering en werkklasse (alleen bij omzetten), geluid, ondertitels en bandbreedte. Alleen uitleg: de afspeelbeslissing verandert niet. |
| Bestanden | `src/components/playerstats/playerstats.js` |
| Wijziging | Eén import (`import { appendJellyLeonInfo } from 'plugins/jellyLeon/playback/playbackInfo';`) en één aanroep `appendJellyLeonInfo(sessionStats, session, player);` in `getTranscodingStats` (de PlaySessionId komt van de lokale speler; de serversessie uit `/Sessions` bevat hem niet), na het blok `TranscodingInfo.TranscodeReasons` en vóór `return sessionStats;`. De rest (stall-detectie, terugval, melding, OSD-label, E3/E4) staat in de fork-eigen webplugin `src/plugins/jellyLeon/playback/` (geladen via `config.json` → `plugins`) en raakt geen upstream-bestand. |
| Foutgrens | `appendJellyLeonInfo` is synchroon en vangt elke fout zelf (`try/catch`): bij plugin niet geladen, module uit of stock-server (E1 nooit beantwoord), E5 404, 501 of time-out (3 s), of een fout in de forkcode blijft de lijst exact zoals upstream hem maakte. Het E5-antwoord komt uit een cache (10 s) en verschijnt bij de volgende tekenronde; alle waarden zijn HTML-veilig gemaakt (upstream tekent met `innerHTML`). |
| Waarom geen plugin/configuratie | Stap 1-4: Playback Info (`playerstats.js`) heeft in 12.x geen uitbreidingspunt; een webplugin kan geen regels aan `getTranscodingStats` toevoegen zonder deze ene aanroep. Het label en de terugval komen wél zonder upstream-wijziging (OSD-event `SHOW_VIDEO_OSD`, `error`-event van de speler: UG-WEB-21 t/m 23). |
| Upstream-PR-kans | Klein: upstream heeft geen haaksysteem voor Playback Info. |
| Test | `src/jelly-leon/playback/playbackInfo.test.ts` (eerst "Gegevens ophalen…", daarna de uitleg; 500 met `trace_id`; negatief b: 404, 501 en time-out laten het upstream-blok ongewijzigd; negatief a: plugin of module uit zonder verzoek; negatief c: geforceerde fout). `src/jelly-leon/playback/explain.test.ts` (W1/W2, BG-29 a, HTML-veiligheid), `controller.test.ts` en `stall.test.ts` (webplugin). Browser: `tools/jelly-leon-web/e2e/terugval_proef.py` (JLT-41). Ankercontrole UG-WEB-6 in `UPSTREAM_GEDRAG.md`. |
| Bekend bij volgende sync | Verandert upstream `getTranscodingStats` (signatuur, het blok `TranscodeReasons` of de vorm `{ label, value }` van `sessionStats`), dan faalt UG-WEB-6 of geeft de herbasis een conflict; de aanroep moet dan mee. |

## JLW-0010 — Haak H-ROUTE: eigen gebruikersroutes "Dit apparaat" en scènezoeker (Modern en Legacy)

| Veld | Waarde |
|---|---|
| Status | actief |
| Sinds | 2026-12-06 (S-G4-41, golf 4) |
| B03-taak | B03-066 (W4 scherm "Dit apparaat", W5 bevestigingsproef), JLT-42 (deel web), B03-008 (scènezoeker, webdeel, S-G4-50) |
| Doel | Eigen gebruikersroute `#/jellyleon/apparaat` voor het scherm "Instellingen → Afspelen → Dit apparaat" (rol, gemeten mogelijkheden, regels uit E6, knoppen voor E2/E7/E8, opt-in E8b en de bevestigingsproef). Het menupunt staat alleen op de upstream-pagina "Afspelen" als module Devices op deze server antwoordt. |
| Bestanden | `src/apps/modern/routes/asyncRoutes/user.ts`, `src/apps/legacy/routes/asyncRoutes/user.ts`, `src/apps/legacy/routes/jellyLeon/device.tsx`, `src/apps/legacy/routes/jellyLeon/scenes.tsx` |
| Wijziging | Per layout één import (`import { jlUserRoutes } from 'jelly-leon/hooks/routes';`) en één aanroep `...jlUserRoutes()` aan het eind van `ASYNC_USER_ROUTES` (de vorige laatste regel kreeg een komma). Nieuw bestand `src/apps/legacy/routes/jellyLeon/device.tsx` (één regel: `export { default } from 'jelly-leon/device/DevicePage';`): `importRoute` laadt een route zonder type uit `src/apps/legacy/routes/<page>` (UG-WEB-24), voor beide layouts. De rest staat in `src/jelly-leon/hooks/routes.ts` en `src/jelly-leon/device/`. |
| Foutgrens | `jlUserRoutes()` is synchroon, gooit nooit en importeert bij het laden niets dat kan falen; bij een fout komt er geen eigen route bij en blijven de upstream-routes gelijk. Het scherm zelf laadt pas bij navigatie. Het menupunt komt via een luisteraar op `viewshow` (UG-WEB-25) op de pagina `mypreferencesplayback` (UG-WEB-26) en alleen na E6 200 voor de eigen gebruiker; bij 404, 501, een fout of de pagina van een andere gebruiker blijft de pagina exact upstream. |
| Waarom geen plugin/configuratie | Stap 1-4: `config.json` → `menuLinks` zet alleen links in het zijmenu, niet in de instellingen, en een webplugin kan geen route aan de React-router toevoegen; `ASYNC_USER_ROUTES` is per layout een vaste lijst. Zonder deze aanroep bestaat de route niet. |
| Upstream-PR-kans | Klein: upstream heeft geen uitbreidingspunt voor routes. |
| Test | `src/jelly-leon/hooks/routes.test.ts` (precies één import en één aanroep per bestand, upstream-routes behouden plus de eigen route in beide layouts, kopie per aanroep, foutgrens geeft `[]`, menupunt alleen op de pagina Afspelen). `src/jelly-leon/device/menuLink.test.ts` (negatief g: 404, 501, 500 en een andere gebruiker laten de pagina exact gelijk). `src/jelly-leon/device/page.test.ts` en `trial.test.ts` (toestanden, knoppen, negatieve gevallen a-f). Browser: `tools/jelly-leon-web/e2e/web_smoke.py --dit-apparaat mock` (fork) en `--dit-apparaat afwezig` (fork en stock); tooltests in `tools/jelly-leon-web/tests/test_web_smoke_this_device.py`. Ankercontrole UG-WEB-4, 5 en 24 t/m 26 in `UPSTREAM_GEDRAG.md`. |
| Bekend bij volgende sync | Verandert upstream `ASYNC_USER_ROUTES`, `importRoute` (map of standaardtype), de `viewshow`-gebeurtenis of de pagina `mypreferencesplayback`, dan faalt UG-WEB-4/5/24/25/26 of geeft de herbasis een conflict. De scènezoeker (B03-008, S-G4-50) gebruikt dezelfde aanroep: één extra regel in `JL_USER_ROUTES` (`jellyleon/scenes`, pagina `jellyLeon/scenes`) en een tweede tak in de `viewshow`-luisteraar; geen nieuwe haak en geen nieuw upstream-bestand. Het menupunt "Zoeken in ondertitels" komt bovenaan de upstream-zoekpagina (`#searchPage`, UG-WEB-27/28) en alleen als `GET /media/v1/search` antwoordt; bij 404, 501, 401, 403, een fout of een ongeldig antwoord blijft de zoekpagina exact upstream. Tests: `src/jelly-leon/scenes/scenes.test.ts` en `hooks/routes.test.ts`; browser: `web_smoke.py --scenes afwezig|mock`. |

## JLW-0011 — Haak H-SKIPTEXT: knoptekst per segmenttype op de skip-knop

| Veld | Waarde |
|---|---|
| Status | actief |
| Sinds | 2026-12-07 (S-G4-23, golf 4; besluit BG-31 optie a1) |
| B03-taak | B03-076 (webdeel: knoppen), JLT-55 (deel web) |
| Doel | De skip-knop toont per segmenttype een eigen tekst: Nederlands "Sla intro over", "Sla samenvatting over", "Sla aftiteling over", "Sla vooruitblik over", "Sla reclame over"; Engels "Skip intro", "Skip recap", "Skip credits". Andere talen en andere typen houden de upstream-tekst `MediaSegmentSkipPrompt`. |
| Bestanden | `src/components/playback/skipsegment.ts` |
| Wijziging | Eén import (`import { jlSkipText } from 'jelly-leon/segments/skipHooks';`) en één aanroep in `setButtonText`: `jlSkipText(this.currentSegment.Type, this.skipElement) ?? globalize.translate(...)`; de upstream-tekst blijft de terugval. In een SyncPlay-groep zet dezelfde aanroep ook de tooltip "In een groep vraagt Jelly Leon eerst" op de knop. Teksten: `src/jelly-leon/segments/strings.ts`. |
| Foutgrens | `jlSkipText` is synchroon en vangt elke fout zelf (`try/catch`) en geeft dan `null`: de upstream-tekst blijft. Zolang module Segments op deze server niet antwoordt (stock-server, module uit, 404/501 op route 17) geeft hij ook `null`: tekst en gedrag zijn dan gelijk aan upstream. De teksten zijn vaste tekst (veilig voor `innerHTML`). |
| Waarom geen plugin/configuratie | Stap 1-4: de knoptekst staat in `setButtonText` van upstream en `config.json`, de serverplugin en een webplugin hebben daar geen uitbreidingspunt; de taalbestanden (`src/strings`) bewust niet gewijzigd (`MediaSegmentSkipPrompt` blijft voor alle andere talen). |
| Upstream-PR-kans | Klein: upstream kent geen eigen knopteksten per segmenttype. |
| Test | `src/jelly-leon/segments/skipHooks.test.ts` (tekst per type en taal, de echte `SkipSegment`-knop, module uit = upstream, foutgrens, tooltip). Browser: `tools/jelly-leon-web/e2e/skip_proef.py` (Modern en Legacy). Ankercontrole UG-WEB-29 in `UPSTREAM_GEDRAG.md`. |
| Bekend bij volgende sync | Verandert upstream `setButtonText` (de knoptekst of de pijlspan), dan faalt UG-WEB-29 of geeft de herbasis een conflict; de aanroep moet dan mee. |

## JLW-0012 — Haak H-SEGACTION: standaardactie en voorkeur per gebruiker voor segmenten

| Veld | Waarde |
|---|---|
| Status | actief |
| Sinds | 2026-12-07 (S-G4-23, golf 4; besluit BG-31) |
| B03-taak | B03-076 (webdeel), B03-007 (punt clients: web), JLT-55 (deel web) |
| Doel | De standaardactie voor Intro, Recap en Outro is "Vragen om over te slaan" (nooit automatisch overslaan). De voorkeur per gebruiker uit route 17 (`GET /media/v1/segments/preferences/me`) telt alleen als standaard, dus alleen als er op dit apparaat geen uitdrukkelijke upstream-instelling `segmentTypeAction__<type>` bestaat. |
| Bestanden | `src/apps/legacy/features/playback/utils/mediaSegmentSettings.ts` |
| Wijziging | Eén import (`import { jlDefaultAction } from 'jelly-leon/segments/skipHooks';`) en één aanroep in `getMediaSegmentAction`: `return action ? action as MediaSegmentAction : jlDefaultAction(type, defaultAction);`. Het bestand wordt door Modern en Legacy gebruikt (ook door `playbackSettings.js`). |
| Foutgrens | `jlDefaultAction` is synchroon, gooit nooit en geeft bij elke fout de upstream-standaard. Het leest alleen: het schrijft nooit een `segmentTypeAction`-sleutel en gebruikt geen persistente browseropslag (de voorkeur staat 5 minuten in het geheugen, per gebruiker). Een eigen keuze in de upstream-instellingen wint altijd (de aanroep komt er niet bij). Zolang route 17 niet antwoordt (stock-server, module uit, 404/501) blijft de upstream-standaard (Recap doet niets). De eerste afspeelstart na het openen van de pagina gebruikt de standaard als het antwoord nog niet binnen is; de volgende start gebruikt de voorkeur. |
| Waarom geen plugin/configuratie | Stap 1-4: de upstream-instellingen kennen alleen `userSettings` en de vaste `DEFAULT_ACTIONS`; een standaard per server of per gebruiker is er niet, en schrijven in `segmentTypeAction` is verboden (het zou de eigen keuze van de gebruiker overschrijven). |
| Upstream-PR-kans | Klein: upstream heeft geen serverstandaard voor segmentacties. |
| Test | `src/jelly-leon/segments/skipHooks.test.ts` (standaardactie per type, voorkeur ask/skip/none, eigen keuze wint, geen schrijfacties in `localStorage`, module uit = upstream, andere gebruiker erft niets, foutgrens). Browser: `tools/jelly-leon-web/e2e/skip_proef.py`. Ankercontrole UG-WEB-30 in `UPSTREAM_GEDRAG.md`. |
| Bekend bij volgende sync | Verandert upstream `getMediaSegmentAction` (de aanroep `userSettings.get(getId(type), false)` of de terugkeerwaarde), dan faalt UG-WEB-30 of geeft de herbasis een conflict; de aanroep moet dan mee. Slaat de gebruiker de pagina "Afspelen" op, dan schrijft upstream de getoonde waarden (ook de standaard) als eigen keuze: dat is het upstream-gedrag van die pagina en geen schrijfactie van de fork. |

## JLW-0013 — Haak H-SYNCPLAY-SKIP: in een SyncPlay-groep eerst vragen in plaats van overslaan

| Veld | Waarde |
|---|---|
| Status | actief |
| Sinds | 2026-12-07 (S-G4-23, golf 4; besluit BG-31) |
| B03-taak | B03-076 (webdeel), JLT-55 (deel web) |
| Doel | In een SyncPlay-groep gedraagt "Overslaan" zich als "Vragen om over te slaan" (ook voor kinderen): het apparaat springt niet vanzelf, maar toont de skip-knop. Een klik geeft één groeps-seek naar `EndTicks` (de upstream-SyncPlay-kern vertaalt de seek van de speler naar één groepsverzoek). |
| Bestanden | `src/apps/legacy/features/playback/utils/mediaSegmentManager.ts` |
| Wijziging | Eén import (`import { jlAskInsteadOfSkip } from 'jelly-leon/segments/skipHooks';`) en één aanroep in `skipSegment`, in de tak met `EndTicks`: `if (jlAskInsteadOfSkip()) { this.promptToSkip(mediaSegment); return; }`. De tooltip op de knop zet H-SKIPTEXT (JLW-0011). |
| Foutgrens | `jlAskInsteadOfSkip` is synchroon, gooit nooit en geeft bij elke fout `false`: de upstream-sprong gebeurt dan. Ook `false` buiten een groep en zolang module Segments niet antwoordt (stock-server, module uit). |
| Waarom geen plugin/configuratie | Stap 1-4: `skipSegment` is de enige plek waar upstream de automatische sprong uitvoert; een webplugin kan de actie per segment niet onderscheppen zonder deze aanroep. |
| Upstream-PR-kans | Klein: upstream heeft geen groepsregel voor automatisch overslaan. |
| Test | `src/jelly-leon/segments/skipHooks.test.ts` (buiten een groep: sprong; in een groep: geen sprong, wel de knop; module uit; foutgrens; teruggezocht segment blijft genegeerd). Browser: `tools/jelly-leon-web/e2e/skip_proef.py` (twee websessies in één groep: één groeps-seek). Ankercontrole UG-WEB-31 in `UPSTREAM_GEDRAG.md`. |
| Bekend bij volgende sync | Verandert upstream `skipSegment` (de tak met `EndTicks` of de aanroep `playbackManager.seek`), dan faalt UG-WEB-31 of geeft de herbasis een conflict; de aanroep moet dan mee. |

## JLW-0014 — Haak H-LIVETV-EDITOR: overlapwaarschuwing in de opname-editor

| Veld | Waarde |
|---|---|
| Status | actief |
| Sinds | 2026-12-08 (S-G4-54, golf 4) |
| B03-taak | B03-012 (webdeel), EX38 |
| Doel | De opname-editor (opvulminuten van een geplande opname) toont een waarschuwing vóór het opslaan als de server (`POST /media/v1/livetv/overlap-check`, alleen beheerder) voor elke tuner overlap meldt: de beperkingen (tuner- of GPU-capaciteit) en de conflicterende opnames. Controleert opnieuw bij elke wijziging van de opvulminuten en stuurt `exclude_timer_id` (id van de bewerkte timer) mee, zodat een geplande opname niet met zichzelf botst. De server telt ook upstream-timers mee (`source: upstream_timer`, `tuner_id` kan `null` zijn). Alleen informatie: opslaan blijft altijd mogelijk. De waarschuwing vóór het plannen zelf is JLW-0016. |
| Bestanden | `src/components/recordingcreator/recordingeditor.js` |
| Wijziging | Eén import (`import { jlHook } from 'jelly-leon/hooks';`) en één aanroep `void jlHook('livetv.recording', { context, item, apiClient: ... });` in `renderTimer`. De code staat in `src/jelly-leon/livetv/`. |
| Foutgrens | Fire-and-forget; de haakmodule vangt elke fout. Bij module uit of stock-server (404), niet-beheerder (403), netwerk-/serverfout, een ongeldig antwoord of geen overlap blijft de dialoog gelijk aan upstream (geen extra element). Alleen `createElement` + `textContent`, geen browseropslag. |
| Waarom geen plugin/configuratie | Stap 1-4: de editor is een dialoog zonder uitbreidingspunt; een webplugin kent het tijdstip van het renderen niet. |
| Upstream-PR-kans | Klein: upstream kent de overlapcontrole van de serverplugin niet. |
| Test | `src/jelly-leon/livetv/livetv.test.ts` (waarschuwing met beperkingen en conflicten, geen waarschuwing zonder overlap, opvulminuten, negatief a: 404, 403, 500, ongeldig antwoord; negatief b: geforceerde fout). Browser: `tools/jelly-leon-web/e2e/livetv_proef.py`. Ankercontrole UG-WEB-32 in `UPSTREAM_GEDRAG.md`. |
| Bekend bij volgende sync | Verandert upstream `renderTimer` (de velden `txtPrePaddingMinutes` en `txtPostPaddingMinutes`, `loading.hide()`), dan faalt UG-WEB-32 of geeft de herbasis een conflict; de aanroep moet dan mee. |

## JLW-0015 — Haak H-LIVETV-RECORDINGS: opnamestatus op het opnamescherm van Live TV

| Veld | Waarde |
|---|---|
| Status | actief |
| Sinds | 2026-12-08 (S-G4-54, golf 4) |
| B03-taak | B03-012 (webdeel) |
| Doel | De opnamen-tab van Live TV toont bovenaan "Opnamestatus (Jelly Leon)": tuners, GPU-plekken, aantallen per status en de lijst (gepland, bezig, voltooid, mislukt, gestopt, vervallen) uit `GET /media/v1/livetv/status` en `/recordings` (alleen beheerder). |
| Bestanden | `src/apps/legacy/controllers/livetv/livetvrecordings.js` |
| Wijziging | Eén import (`import { jlHook } from 'jelly-leon/hooks';`) en één aanroep `void jlHook('livetv.recordings', { tabContent, apiClient: ApiClient });` in `renderTab`. Modern en Legacy laden dezelfde controller. |
| Foutgrens | Als JLW-0014. Bij 404, 403, fout of ongeldig antwoord op de statusroute komt er niets bij; faalt alleen de lijst, dan één foutregel. |
| Waarom geen plugin/configuratie | Stap 1-4: de tab heeft geen uitbreidingspunt. |
| Upstream-PR-kans | Klein. |
| Test | `src/jelly-leon/livetv/livetv.test.ts` (laden, lijst met statussen, leeg, fout; negatief a en b). Browser: `tools/jelly-leon-web/e2e/livetv_proef.py`. Ankercontrole UG-WEB-33 in `UPSTREAM_GEDRAG.md`. |
| Bekend bij volgende sync | Verandert upstream `renderTab` van de opnamen-tab of het element `#recordingsTab`, dan faalt UG-WEB-33 of geeft de herbasis een conflict; de aanroep moet dan mee. |

## JLW-0016 — Haak H-LIVETV-CREATE: overlapwaarschuwing vóór het aanmaken van een opname

| Veld | Waarde |
|---|---|
| Status | actief |
| Sinds | 2026-12-08 (S-G4-54 ronde 2, golf 4) |
| B03-taak | B03-012 (webdeel), EX38 |
| Doel | Upstream maakt de timer aan op het moment van de klik op "Opnemen". Vlak vóór `createLiveTvTimer` vraagt de haak `POST /media/v1/livetv/overlap-check` (alleen beheerder; de server telt plugin-opnames én upstream-timers) voor elke tuner. Melden alle tuners overlap, dan opent een bevestigingsdialoog (upstream `confirm`) met de beperking en de conflicterende opnames/timers; knoppen "Toch opnemen" (de timer wordt aangemaakt) en "Annuleren" (geen timer). |
| Bestanden | `src/components/recordingcreator/recordinghelper.js` (functie createRecording; alle plekken die een enkele opname aanmaken gaan hierlangs: programmadialoog, opnameknop, snelmenu) |
| Wijziging | Eén import (`import { jlHook } from 'jelly-leon/hooks';`), één aanroep `await jlHook('livetv.create', { item, apiClient }) === false` en daarbij de afbreekregel `return loading.hide()` (alleen bij Annuleren; de callback is daarvoor `async`). Reeksopnames (`isSeries`) worden niet getoetst. De code staat in `src/jelly-leon/livetv/beforeCreate.ts`. |
| Foutgrens | `jlHook` geeft bij elke fout `undefined` en wijst nooit af; alleen een uitdrukkelijk `false` (Annuleren) breekt het aanmaken af. 404 (module uit of stock-server), 403, netwerk-/serverfout (4 s time-out per aanroep), ongeldig antwoord, geen overlap of een dialoog die niet laadt: upstream neemt gewoon op, exact als stock. Op een stock-server kost dit één extra 404-verzoek vóór het aanmaken. Serverteksten gaan geëscaped in de dialoog; geen browseropslag. |
| Waarom geen plugin/configuratie | Stap 1-4: `createRecording` heeft geen uitbreidingspunt en moet het aanmaken kunnen uitstellen. |
| Upstream-PR-kans | Klein. |
| Test | `src/jelly-leon/livetv/livetv.test.ts` (bevestiging met conflicten en beperking, doorgaan, annuleren, escape, geen overlap, 404/403/500/ongeldig, lege context, hooktabel). Browser: `tools/jelly-leon-web/e2e/livetv_proef.py` (stateful simulatie van het S-G4-53-contract: 1e opname geen dialoog, 2e overlappende opname dialoog vóór het aanmaken, annuleren maakt geen timer, bewerken met `exclude_timer_id` geen zelfconflict). Ankercontrole UG-WEB-34 in `UPSTREAM_GEDRAG.md`. |
| Bekend bij volgende sync | Verandert upstream `createRecording` (de volgorde `getNewLiveTvTimerDefaults` en `createLiveTvTimer`), dan faalt UG-WEB-34 of geeft de herbasis een conflict; de aanroep en de afbreekregel moeten dan mee. |

## Geplande haken op de 12.x-basis (nog NIET uitgevoerd — alleen planning)

Herbeoordeeld op v12.4 (2026-11-09). De haakpunten staan met een sync-blokkerende ankercontrole in
[`UPSTREAM_GEDRAG.md`](UPSTREAM_GEDRAG.md) (webdeel, `tools/jelly-leon-web/upstream_gedrag_check.py`): verdwijnt of
verhuist een ankerpunt bij een upstream-sync, dan faalt CI vóórdat er een haak bestaat. Elke haak wordt één regel
`jlHook('naam', ctx)` naar één fork-eigen module `src/jelly-leon/hooks` (dynamische import, try/catch), bouwplan §10.11.

De haakmodule bestaat nu (stap S-G1-60, B03-017 webdeel): `src/jelly-leon/hooks/index.ts` (`jlHook('naam', ctx)`:
handler opzoeken in een eigen tabel, laden met een dynamische `import()`, aanroepen binnen `try/catch`; een onbekende
naam, een mislukte import of een fout in de handler laat de aanroeper altijd staan) en
`src/jelly-leon/hooks/JlHookSlot.tsx` (render-slot met een eigen error boundary). De eerste geplaatste haak is H-HOME
(JLW-0004, S-G4-20), daarna H-SYNCPLAY-MENU (JLW-0006, S-G3-24), H-ITEMDETAILS (JLW-0007, S-G3-25), H-DEVICEPROFILE (JLW-0008, S-G4-21), H-PLAYBACKINFO (JLW-0009, S-G4-22) H-ROUTE (JLW-0010, S-G4-41), H-SKIPTEXT (JLW-0011), H-SEGACTION (JLW-0012) H-SYNCPLAY-SKIP (JLW-0013, S-G4-23), H-LIVETV-EDITOR (JLW-0014), H-LIVETV-RECORDINGS (JLW-0015) en H-LIVETV-CREATE (JLW-0016, S-G4-54); de andere werknamen hieronder zijn nog planning. Elke haak hierna komt per functie, met een eigen
regel `JLW-NNNN` in dit register.

| Werknaam (bouwplan §10.11) | P0-planning | Upstream-bestand op v12.4 (haak) | Voor | Herbeoordeling 12.x |
|---|---|---|---|---|
| H-ITEMDETAILS | "JLW-0001" in `src/controllers/itemDetails/index.js` | `src/apps/legacy/controllers/itemDetails/index.js` (`reloadFromItem`) | B03-009 knop, F3 dialoog, F4 label | Verhuisd. Modern én Legacy laden dezelfde controller (`apps/{modern,legacy}/routes/legacyRoutes/user.ts` → `itemDetails/index`, `ViewManagerPage.tsx` importeert uit `apps/legacy/controllers/`): één haak volstaat. Geplaatst als JLW-0007 (S-G3-25, label W4); ondertitelingang W2/W3 als tweede afnemer (S-P5-120/121). |
| H-ROUTE | "JLW-0002" in `src/apps/stable/routes/asyncRoutes/user.ts` of `SearchResults.tsx` | `src/apps/modern/routes/asyncRoutes/user.ts` én `src/apps/legacy/routes/asyncRoutes/user.ts` (`ASYNC_USER_ROUTES`) | B03-008 scènezoeker, F5 "Dit apparaat" | `apps/stable` heet nu `apps/legacy`, `experimental` heet `modern`; per layout een eigen routelijst, dus één routeregel per layout (of één gedeelde fork-eigen routelijst die beide lijsten aanvult). Zoekresultaten: `src/apps/legacy/features/search/components/SearchResults.tsx` (beide layouts). Geplaatst als JLW-0010 (S-G4-41). |
| H-PLAYBACKINFO | "JLW-0003" in `src/components/playerstats/playerstats.js` | idem, functie `getTranscodingStats` (na het blok `TranscodingInfo.TranscodeReasons`) | B03-004/005, F5 W2 | De uitgecommentarieerde regel `HardwareAccelerationType` uit 10.11 bestaat in v12.4 niet meer (gemeten); de haak komt aan het eind van de sessiestatistieken. Geplaatst als JLW-0009 (S-G4-22). |
| H-HOME | — | `src/components/homesections/homesections.js` (`export function loadSections`) | F2 startschermrij | Gedeeld door beide layouts. Geplaatst als JLW-0004. |
| H-SYNCPLAY-MENU | — | `src/apps/modern/components/AppToolbar/menus/SyncPlayMenu.tsx` | F1 W1 | Alleen Modern tenzij BG-14. Geplaatst als JLW-0006. |
| H-DEVICEPROFILE | — | `src/components/apphost.js` (`function getDeviceProfile`) | F5 probe/advies | Dekt browserpad en NativeShell. Geplaatst als JLW-0008 (S-G4-21). |
| H-SKIPTEXT | — | `src/components/playback/skipsegment.ts` (`setButtonText`) | F6 knopteksten | Geplaatst als JLW-0011 (S-G4-23). |
| H-SEGACTION | — | `src/apps/legacy/features/playback/utils/mediaSegmentSettings.ts` (`DEFAULT_ACTIONS`, `getMediaSegmentAction`) | F6 Recap-standaard | Schrijft niets. Geplaatst als JLW-0012 (S-G4-23). |
| H-SYNCPLAY-SKIP | — | `src/apps/legacy/features/playback/utils/mediaSegmentManager.ts` (`skipSegment`) | F6/F1 groepsskip | Geplaatst als JLW-0013 (S-G4-23). |

Deze werknamen krijgen pas een JLW-nummer als de haak echt bestaat; tot dan blijft het register hierboven de enige
bron van waarheid en faalt CI op elke andere afwijking.

### Spike F5-S2 (d) — stilstand en label bij Direct Play (S-G2-36)

**Uitkomst voorwaardelijk.** Vanaf `playbackstart` kan de webclient een stilgevallen lokale
Direct Play-video herkennen zonder extra upstream-haak. Na acht seconden op dezelfde afspeelpositie
verschijnt **Direct Play onderbroken** als de videobediening open is. Een gewone pauze onderbreekt
de meting. Hervatten, voortgang en terugspoelen geven de speler opnieuw acht seconden.

De proefmodule `src/jelly-leon/deviceProfile/stallObserver.ts` leest bij het verstrijken van de timer
opnieuw de positie, pauzestand en afspeelmethode. Zo werkt de detectie ook als `timeupdate` uitblijft.
Modern en Legacy gebruiken dezelfde videocontroller. Het event `SHOW_VIDEO_OSD` op `document` toont
of verbergt het label op `document.body`. Stoppen, een spelerwissel, een fout of afmelden ruimt de
meting op. Alleen de zelfstandige proef `stallObserver.test.ts` laadt de module.

De meetgrens ligt bij `playbackstart`. In het HTML-videopad van v12.4 verstuurt `playbackmanager.js`
dit event nadat de belofte van `player.play()` is afgehandeld. Zolang die eerste aanroep wacht, geven
deze events geen starttijd voor de acht seconden. Herstel en het activeren van de webplugin horen bij
golf 4. NIET GEVALIDEERD (hardware): echte browsers op tv's.

## JLW-0005 — CLAUDE.md met repo-specifieke kennis

| Veld | Waarde |
|---|---|
| Status | actief |
| Doel | Werkwijze- en kennisbestand voor Claude Code-sessies in deze repo. Het is documentatie zonder codegedrag. |
| Bestanden | `CLAUDE.md` |
| Waarom geen plugin/configuratie | Claude Code leest dit bestand alleen vanuit de root van de repository. |
| Upstream-PR-kans | Geen. Het bestand hoort bij de fork. |
| Test | `tools/jelly-leon-web/patch_register_check.py` controleert dat het bestand geregistreerd is en afwijkt van de upstream-basis. |
