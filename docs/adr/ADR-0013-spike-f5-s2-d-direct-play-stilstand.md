# ADR-0013 — Spike F5-S2 (d): stilstand en label bij Direct Play (voorwaardelijk)

- **Status:** Aanvaard als voorwaardelijk besluit (2026-11-30, herstel van gate golf 2, punt G2-09). De spike is
  uitgevoerd in stap S-G2-36. Er is geen module in productie genomen en er is niets geactiveerd.
- **Context:** F5-S2 vraagt per spike een besluit in een ADR. Voor spike (d) stond de uitkomst alleen in
  `docs/platform-v2/PATCHES.md` (kop "Spike F5-S2 (d)") en in EVIDENCE B03-017. Vraag van de spike: kan de
  webclient een stilgevallen lokale Direct Play-video herkennen en dat tonen, zonder extra upstream-haak?

## Besluit

1. **Uitkomst: voorwaardelijk.** Vanaf `playbackstart` kan de webclient een stilgevallen lokale Direct Play-video
   herkennen zonder extra upstream-haak. Na acht seconden op dezelfde afspeelpositie verschijnt het label
   **Direct Play onderbroken**, als de videobediening open is. Een gewone pauze onderbreekt de meting. Hervatten,
   voortgang en terugspoelen geven de speler opnieuw acht seconden.
2. **Aanpak.** De proefmodule `src/jelly-leon/deviceProfile/stallObserver.ts` leest bij het verstrijken van de timer
   opnieuw positie, pauzestand en afspeelmethode, zodat de detectie ook werkt als `timeupdate` uitblijft. Het event
   `SHOW_VIDEO_OSD` op `document` toont of verbergt het label op `document.body`. Stoppen, een spelerwissel, een fout
   of afmelden ruimt de meting op. Alleen de zelfstandige proef `src/jelly-leon/deviceProfile/stallObserver.test.ts`
   laadt de module; geen upstream-bestand importeert haar.
3. **Voorwaarden (waarom dit niet "ja" is).**
   - De meetgrens ligt bij `playbackstart`. In het HTML-videopad van v12.4 verstuurt `playbackmanager.js` dat event
     nadat de belofte van `player.play()` is afgehandeld. Een start die in `player.play()` blijft wachten valt dus
     vóór de meting en wordt niet herkend. Herstel hiervan is niet gebouwd; het hoort bij golf 4.
   - Het activeren van de module in de webplugin is niet gedaan; dat hoort ook bij golf 4.
   - Het bewijs is een unittest in de eigen testomgeving. Echte browsers op tv's: **NIET GEVALIDEERD (hardware)**.
4. **Wat dit besluit niet doet.** Het koppelt de module niet aan een patch- of haaknummer en wijzigt het
   patchregister niet; zodra de module echt wordt ingehaakt, volgt een eigen JLW-nummer volgens ADR-0002.

## Gevolgen

- Spike (d) is hiermee besloten, voorwaardelijk. De uitkomst mag niet worden gelezen als "stilstand bij Direct Play
  wordt volledig herkend".
- Bewijs: `docs/platform-v2/PATCHES.md` (kop "Spike F5-S2 (d)"), `docs/platform-v2/EVIDENCE.json` B03-017 en de
  proef `stallObserver.test.ts`.
