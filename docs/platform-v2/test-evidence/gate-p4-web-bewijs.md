# Gate P4: bewijs van het webdeel (jelly-leon-web)

Samenvatting voor Gate P4 punt 2 (rapportpad per gate-rij). Dit bestand bevat geen nieuwe metingen: per rij staat de bestaande tekst uit `docs/platform-v2/EVIDENCE.json` (stand van commit 6597e64a39) letterlijk overgenomen, met de testbestanden die die tekst noemt en hun pad in deze repo.

Alles is alleen met simulators en lokale testgegevens getoetst (Chromium headless, officiële serverimage 12.4 op digest, server-API in de browser nagebootst). Echte NAS, echte module op de server en echte apparaten: NIET GEVALIDEERD, zoals per rij vermeld.

## JLT-14

- validatie: Sim-getest; Unit-getest; NIET GEVALIDEERD (echte NAS); NIET GEVALIDEERD (hardware)
- bewijs: Deel web (S-G4-20 en S-G4-45): zie B03-036; web_smoke.py --aanbevelingen rij tegen een lokale jelly-leon-image 39/39 (rij) en 45/45 (rij en dialogen) en zonder module (stock 12.4) 47/47
- blokkade: (leeg)
- opmerking: Deel web; het serverdeel staat in de repo jelly-leon.

Verwezen rij B03-036 (letterlijk):

- validatie: Sim-getest; Unit-getest; NIET GEVALIDEERD (echte NAS); NIET GEVALIDEERD (hardware)
- bewijs: S-G4-20, core-patch JLW-0004 (haak H-HOME in src/components/homesections/homesections.js, handler src/jelly-leon/recommendations/): 43 unit-tests homeRow.test.ts (alle toestanden van W-1, posities, 404/501/401/403 gelijk aan stock, 503/time-out/netwerk alleen de regel, Niet interessant + ongedaan maken, geen eigen opslag in de browser) en 3 haaktests homesectionsHook.test.ts (foutgrens: tien upstream-secties blijven bij een gooiende of afwijzende handler); tools/jelly-leon-web/e2e/web_smoke.py: fork-build tegen stock 12.4 47/47 en stock 41/41 (geen eigen rij, tien upstream-secties), fork-build tegen een lokale jelly-leon-image met de module Recommendations aan 39/39 (rij 'Aanbevolen voor jou' in Modern en Legacy, Chromium). S-G4-45, dialogen W-2, W-3 en W-4 (src/jelly-leon/recommendations/: dialog.ts, whyDialog.ts, onboardingDialog.ts, settingsDialog.ts, dialogs.scss, geen nieuwe haak of route): 19 unit-tests dialogs.test.ts (redenen uit /why, geen dialoog bij show_reasons=false, alleen de titels van /onboarding/candidates, 412 overschrijft niets, wissen zonder exact WIS doet geen verzoek, wissen raakt alleen de aanbevelings-API, 404/501 geeft 'Niet beschikbaar.') en 3 nieuwe proeven in homeRow.test.ts (menu opent W-2, knop 'Aanbevelingen aanpassen' opent W-4, koude-startkaart opent W-3); web_smoke.py --aanbevelingen rij kreeg per layout drie stappen: dialogen openen, sluiten en wissen tegen een lokale jelly-leon-image (45/45 stappen), voor/na-proef dat de dialogen niets in kijkgegevens schrijven (UserData gelijk, 0 schrijfverzoeken buiten de aanbevelings-API, 0 kijkgegevensroutes) en W-5 (upstream-blok 'Meer zoals dit' aanwezig en ongewijzigd)
- blokkade: (leeg)
- opmerking: Rij en dialogen W-2 tot en met W-4 in Chromium; drie browsers in S-G4-39. Lokaal gemeten in de toestand cold (zonder kijkgeschiedenis); kaarten met echte aanbevelingen, de dialoog W-2 en het opslaan van W-3 en W-4 alleen in unit-tests. De huidige serverplugin levert in settings/me alleen household_share_mine, household_use_others, evaluation_opt_out en locked_fields: de dialoog toont een veld alleen als de server het levert (de overige schakelaars verschijnen zodra de server ze kent). W-5 is op de testserver niet als rij te tonen (alleen een muziekitem; het upstream-blok bestaat wel).

Testbestanden:

- `tools/jelly-leon-web/e2e/web_smoke.py`
- `src/jelly-leon/recommendations/homeRow.test.ts`
- `src/jelly-leon/recommendations/dialogs.test.ts`

## JLT-38

- validatie: Sim-getest; Unit-getest; NIET GEVALIDEERD (hardware)
- bewijs: Deel web (S-G3-25): kwaliteitslabel op de detailpagina in Modern en Legacy (Chromium) via JLW-0007; zie B03-057 (jelly-leon-web).
- blokkade: NIET GEVALIDEERD (hardware): officiële en eigen Android-app, tv-browsers; clientmatrix en Hub-kaart volgen in golf 4.
- opmerking: deel web; clientmatrix en Hub-kaart volgen in golf 4

Verwezen rij B03-057 (letterlijk):

- validatie: Sim-getest; Unit-getest; NIET GEVALIDEERD (echte NAS); NIET GEVALIDEERD (hardware)
- bewijs: Webdeel (S-G3-25), W4 label op de detailpagina: core-patch JLW-0007 (haak H-ITEMDETAILS, 2 regels in src/apps/legacy/controllers/itemDetails/index.js, reloadFromItem; Modern en Legacy) met handler src/jelly-leon/quality/itemLabel.ts (bron GET /media/v1/quality/items/{itemId}, Q2; alleen het item-ID in het verzoek). 29 vitest-proeven: itemLabel.test.ts (beheerderslabel 'Kwaliteit: 1 probleem – beeld rond 29:01', gebruikerslabel alleen bij label 'bekend_probleem'; geen label en geen consolefout bij label null, geen of gesloten/onderdrukte bevindingen, ander item, ongeldig antwoord, 404/403/501/500/netwerk; herladen en trager eerder antwoord; tekst in plaats van HTML) en itemDetailsHook.test.ts (plaatsing in reloadFromItem, faalt zonder de patch; foutgrens met gooiende en afwijzende handler). 9 tooltests test_web_smoke_quality.py. Browser (Chromium, fork-build tegen stock 12.4 op digest, eigen containers jl-s-g3-25-*): web_smoke.py --kwaliteit mock 52/52 (Modern en Legacy: label bij een bevinding; geen label bij 404, 403, 500, ongeldig antwoord en label uit; afspeelknop blijft; geen fout van de paginacode) en --kwaliteit afwezig 51/51 (stock-server zonder plugin, Q2 404: geen label en geen fout van de paginacode, met herstart en terugzetten); controlegroep --modus stock 42/42 (de 404-netwerkregel van de browser tegen een stock-server is aanvaard bekend gedrag, besluit regisseur, net als bij H-HOME; de upstream-consolefout 'Cannot read properties of undefined (reading 'Name')' op deze detailpagina komt ook in stock voor).
- blokkade: NIET GEVALIDEERD (echte NAS): echte serverplugin met Q2 voor gebruikers (Quality.ShowLabelToUsers) en echte bevindingen; NIET GEVALIDEERD (hardware): echte tv's, telefoons en browsers op apparaten; zie STAPPEN_P6.md, N-P6-09.
- opmerking: Alleen het webdeel van W4; pluginpagina W1-W3 is het serverdeel (jelly-leon, S-G3-16). De route Q2 is in de browser gemockt; de serverplugin geeft Q2 nu alleen aan beheerders (gebruikers krijgen daar geen label: fail-closed). BG-24: label voor gebruikers standaard uit, geen 'Meld een probleem' en geen regel 'Steekproef: geen fouten gevonden' in deze stap.

Testbestanden:

- `src/jelly-leon/quality/itemLabel.test.ts`
- `tools/jelly-leon-web/tests/test_web_smoke_quality.py`
- `tools/jelly-leon-web/e2e/web_smoke.py`

## JLT-41

- validatie: Sim-getest; Unit-getest; NIET GEVALIDEERD (hardware)
- bewijs: Deel web (S-G4-22): hele terugval gemeten van het hangende Direct Play-streamverzoek tot beeld via omzetten (E3 ok met fallback_from), testfilm H.264/AAC mp4 60 s, Direct Play in de browser vastgehouden: n=10 (5 Modern, 5 Legacy), p95 8434 ms, max 8434 ms, grens 12000 ms; een ontbrekende meting telt als mislukt (V-005). Commando: web_smoke.py --modus fork --afspelen mock --terugval-runs 5 (Chromium 153 headless + officiële serverimage 12.4 op digest, Modern en Legacy, E1/E3/E4/E5 lokaal in de browser beantwoord) 69/69 stappen; --modus stock --afspelen afwezig 45/45. Unit: stall.test.ts (nepklok).
- blokkade: web in Chromium; drie browsers in S-G4-39; echte tv's en HDR-schermen NIET GEVALIDEERD (hardware).
- opmerking: Alleen Chromium headless tegen de stock-serverimage met lokaal beantwoorde E1/E3/E5; de echte module Devices en echte apparaten volgen.

Testbestanden:

- `src/jelly-leon/playback/stall.test.ts`
- `tools/jelly-leon-web/e2e/web_smoke.py`

## JLT-42

- validatie: Sim-getest; Unit-getest; NIET GEVALIDEERD (hardware)
- bewijs: Deel web (S-G4-21): capability-probe (src/jelly-leon/deviceProfile/probe.ts) met MediaCapabilities, matchMedia, canPlayType, Canvas2D en AudioContext, afgekapt op ≤ 2 s en geweigerd boven 64 KiB, eenmaal per clientversie naar PUT /media/v1/devices/self/probe (E2) met Idempotency-Key. Bewezen in probe.test.ts, deviceProfileHook.test.ts en Chromium-smoketest web_smoke.py --modus fork --apparaatprofiel mock (55/55 stappen in Modern en Legacy, probe 5467 B met role=jelly_leon_web en juiste layout). Deel web (S-G4-41): bevestigingsproef W5 (src/jelly-leon/device/trial.ts): een verruimende regel telt alleen tijdens de proef (setTrialRule in deviceProfileHook.ts) en blijft 'voorgesteld' tot E7 confirm na een gelukte Direct Play-proefsessie; zonder gelukte sessie 409 test_session_required (regel blijft voorgesteld), fout bij afspelen geeft 'afgewezen (technisch)', kinderprofiel krijgt geen bevestigknop. Bewezen in trial.test.ts, page.test.ts, deviceProfileHook.test.ts en web_smoke.py --dit-apparaat mock (59/59, Modern en Legacy).
- blokkade: NIET GEVALIDEERD (hardware): echte browsermatrix op doelapparaten (tv-browsers, WebKit, Android en telefoons); web in Chromium; echte beoordeling van beeld en geluid door een mens op echte apparaten NIET GEVALIDEERD (hardware).
- opmerking: Alleen Chromium-headless in simulator en jsdom-unit-tests; overige browsers/toestellen volgen bij apparaatvalidatie.

Testbestanden:

- `src/jelly-leon/deviceProfile/probe.test.ts`
- `src/jelly-leon/deviceProfile/deviceProfileHook.test.ts`
- `src/jelly-leon/device/trial.test.ts`
- `src/jelly-leon/device/page.test.ts`
- `tools/jelly-leon-web/e2e/web_smoke.py`

## JLT-47

- validatie: Sim-getest; Unit-getest; NIET GEVALIDEERD (hardware)
- bewijs: Webdeel (S-G4-22): het W1-label kiest per E5-antwoord de tekst (HDR → SDR omgezet (GPU), Dolby Vision → HDR10, Ondertitel ingebrand, Omgezet: <hoogte> <codec> (software|GPU), Geluid omgezet: 5.1 → stereo) en toont niets bij het origineel (BG-29 a), getoetst in explain.test.ts en controller.test.ts; in de browser het label na omzetten (Modern en Legacy).
- blokkade: webdeel; beoordeling van beeld op een echt HDR-scherm NIET GEVALIDEERD (hardware)
- opmerking: webdeel; beoordeling van beeld op een echt HDR-scherm NIET GEVALIDEERD (hardware)

Testbestanden:

- `src/jelly-leon/playback/explain.test.ts`
- `src/jelly-leon/playback/controller.test.ts`

## JLT-48

- validatie: Sim-getest; Unit-getest; NIET GEVALIDEERD (echte NAS); NIET GEVALIDEERD (hardware)
- bewijs: Deel web (S-G4-21): rolbepaling en samenvoeging van profieladvies E1 (role.ts, merge.ts, deviceProfileHook.ts, haak JLW-0008 in src/components/apphost.js). Officiële app (NativeShell zonder eigen booleaanse eigenschap jellyLeonBuild === true en zonder opt-in) verstuurt 0 verzoeken naar E1/E2 en behoudt exact het upstreamprofiel; eigen app (jellyLeonBuild === true) gebruikt rol jelly_leon_app; browser gebruikt jelly_leon_web. Bewezen in role.test.ts, merge.test.ts, deviceProfileHook.test.ts en web_smoke.py --modus fork --apparaatprofiel mock (55/55) en --apparaatprofiel afwezig (51/51) in Modern en Legacy.
- blokkade: NIET GEVALIDEERD (echte NAS): koppeling met echte module Devices (E1/E2) op de NAS; NIET GEVALIDEERD (hardware): echte officiële apps en tv-clients.
- opmerking: Alleen het webprofiel- en NativeShell-contractdeel; clientmatrix en echte server volgen buiten deze lokale simulatorstap.

Testbestanden:

- `src/jelly-leon/deviceProfile/role.test.ts`
- `src/jelly-leon/deviceProfile/merge.test.ts`
- `src/jelly-leon/deviceProfile/deviceProfileHook.test.ts`
- `tools/jelly-leon-web/e2e/web_smoke.py`

## JLT-54

- validatie: Sim-getest; Unit-getest; NIET GEVALIDEERD (echte NAS)
- bewijs: Webdeel (S-G4-46): fork-eigen plugin src/plugins/jellyLeon/segments (plugin, controller, api, strings, scss); geen core-patch, geen persistente browseropslag. Hint 'Na de aftiteling volgt nog een scène' (5 s, sluitbaar, aria-live) alleen bij een protected-interval uit GET /media/v1/segments/{itemId}; 'Klopt niet' (POST .../reports, soorten wrong_start, not_a_segment, missing, skipped_content; 429-tekst; niet voor kinderprofielen); correctiepaneel 'Segmenten' voor editors (POST .../corrections en .../undo met If-Match en Idempotency-Key; 412 en afwijzing met trace_id; schaduwmelding); 'Mijn overslaan-voorkeur' (PUT /preferences/me, ververst direct het geheugen van skipHooks; fout: 'Voorkeur niet opgeslagen'). Ook S-G4-23-K1: userId-controle voor de inflight-uitgang in skipHooks.ts. Unit: segmentsPlugin.test.ts en skipHooks.test.ts, negatief a t/m f. npm run test 586/586, lint 0 fouten, build:check, stylelint, build:production en escheck exit 0, pytest 350/350. E2E (segmenten_proef.py): --modus fork --segmenten mock 74/74 stappen exit 0; --modus fork en --modus stock --segmenten afwezig 44/44 exit 0 (Modern en Legacy; routes in de browser nagebootst).
- blokkade: NIET GEVALIDEERD (echte NAS): alleen simulator.
- opmerking: deel speler Let op: de plugin staat nog niet in web-config.jellyleon.json van jelly-leon (plugins: []) en de server geeft protected momenteel alleen terug bij view=candidate; dat is werk voor de jelly-leon-baan, de E2E bootste dit na.

Testbestanden:

- `src/jelly-leon/segments/segmentsPlugin.test.ts`
- `src/jelly-leon/segments/skipHooks.test.ts`
- `tools/jelly-leon-web/e2e/segmenten_proef.py`

## JLT-55

- validatie: Sim-getest; Unit-getest; NIET GEVALIDEERD (echte NAS)
- bewijs: Deel web (S-G4-23): unit- en Chromium-proeven van de drie skip-haken (JLW-0011, 0012, 0013); zie B03-076 voor de uitkomsten (negatief a t/m e).
- blokkade: NIET GEVALIDEERD (echte NAS): alleen simulator; hint, correctiepaneel en voorkeurmenu: zie B03-076 (S-G4-46).
- opmerking: deel web

Verwezen rij B03-076 (letterlijk):

- validatie: Sim-getest; Unit-getest; NIET GEVALIDEERD (echte NAS)
- bewijs: Webdeel (S-G4-23, besluit BG-31 optie a1): drie haken met elk een eigen JLW-nummer: H-SKIPTEXT (JLW-0011, setButtonText in src/components/playback/skipsegment.ts), H-SEGACTION (JLW-0012, getMediaSegmentAction) en H-SYNCPLAY-SKIP (JLW-0013, skipSegment); elk één import en één aanroep met foutgrens; code in src/jelly-leon/segments/. Ankers UG-WEB-29 t/m 31. Knoppen: nl 'Sla intro/samenvatting/aftiteling/vooruitblik/reclame over', en 'Skip intro/recap/credits'; andere talen en module uit houden de upstream-tekst. Standaardactie Intro, Recap en Outro is 'Vragen' (nooit automatisch overslaan); voorkeur uit route 17 telt alleen als standaard, alleen lezen, geen persistente opslag; eigen upstream-keuze wint. In een SyncPlay-groep vraagt Jelly Leon eerst (tooltip 'In een groep vraagt Jelly Leon eerst'), één groeps-seek. vitest 557/557 (skipHooks.test.ts 32 tests); Chromium Modern en Legacy met web_smoke.py --modus fork --overslaan mock 81/81 (knop springt naar EndTicks, scène na de aftiteling speelt door, geen nieuwe segmentTypeAction__*, eigen keuze wint, geforceerde fout laat upstream-knop werken, twee websessies in één SyncPlay-groep: geen sprong zonder klik, één Seek, beide binnen 500 ms), --overslaan afwezig 47/47 en --modus stock --overslaan afwezig 47/47 (tekst en gedrag gelijk aan upstream). Segmenten en route 17 zijn in de browser nagebootst (lokaal); de serverimage is de officiële 12.4. pytest 350/350. | Webdeel (S-G4-46): fork-eigen plugin src/plugins/jellyLeon/segments (plugin, controller, api, strings, scss); geen core-patch, geen persistente browseropslag. Hint 'Na de aftiteling volgt nog een scène' (5 s, sluitbaar, aria-live) alleen bij een protected-interval uit GET /media/v1/segments/{itemId}; 'Klopt niet' (POST .../reports, soorten wrong_start, not_a_segment, missing, skipped_content; 429-tekst; niet voor kinderprofielen); correctiepaneel 'Segmenten' voor editors (POST .../corrections en .../undo met If-Match en Idempotency-Key; 412 en afwijzing met trace_id; schaduwmelding); 'Mijn overslaan-voorkeur' (PUT /preferences/me, ververst direct het geheugen van skipHooks; fout: 'Voorkeur niet opgeslagen'). Ook S-G4-23-K1: userId-controle voor de inflight-uitgang in skipHooks.ts. Unit: segmentsPlugin.test.ts en skipHooks.test.ts, negatief a t/m f. npm run test 586/586, lint 0 fouten, build:check, stylelint, build:production en escheck exit 0, pytest 350/350. E2E (segmenten_proef.py): --modus fork --segmenten mock 74/74 stappen exit 0; --modus fork en --modus stock --segmenten afwezig 44/44 exit 0 (Modern en Legacy; routes in de browser nagebootst).
- blokkade: NIET GEVALIDEERD (echte NAS): web in Chromium; drie browsers in S-G4-39.
- opmerking: Eerste afspeelstart na het laden van de webclient kan de voorkeur missen als route 17 nog niet antwoordde; de voorkeur wordt bij elke getoonde pagina voorgeladen. Let op: de plugin staat nog niet in web-config.jellyleon.json van jelly-leon (plugins: []) en de server geeft protected momenteel alleen terug bij view=candidate; dat is werk voor de jelly-leon-baan, de E2E bootste dit na.

Testbestanden:

- `src/jelly-leon/segments/skipHooks.test.ts`
- `tools/jelly-leon-web/e2e/web_smoke.py`
