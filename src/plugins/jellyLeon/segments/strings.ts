/* eslint-disable @typescript-eslint/naming-convention -- sleutels volgen de waarden uit de server-API (F6.5.4) */
/**
 * Jelly Leon: teksten van de segmentenplugin (B03-075, B03-076; bouwplan B03 §F6.6.1). Eigen stringbestand: de
 * upstream-stringbestanden in `src/strings` blijven ongewijzigd. Alleen Nederlands; waarden zijn vaste tekst.
 */
export const SEG_STRINGS = {
    hint: 'Na de aftiteling volgt nog een scène',
    close: 'Sluiten',
    // Kijkers: "Klopt niet".
    wrongButton: 'Klopt niet',
    wrongTitle: 'Wat klopt er niet?',
    reportKinds: {
        wrong_start: 'Begint te vroeg of te laat',
        not_a_segment: 'Geen intro',
        missing: 'Intro gemist',
        skipped_content: 'Inhoud overgeslagen'
    } as Record<string, string>,
    reportSent: 'Bedankt, je melding is verstuurd.',
    reportRateLimited: 'Je hebt vandaag al veel meldingen gedaan',
    reportFailed: 'Melding versturen mislukt',
    // Editors: correctiepaneel.
    panelButton: 'Segmenten',
    panelTitle: 'Segmenten',
    loading: 'Laden…',
    empty: 'Geen segmenten gevonden',
    loadFailed: 'Segmenten laden mislukt',
    noRights: 'Geen rechten om segmenten te corrigeren',
    shadow: 'Nog niet zichtbaar voor kijkers',
    startHere: 'Begin hier',
    endHere: 'Einde hier',
    save: 'Opslaan',
    confirm: 'Klopt',
    reject: 'Klopt niet',
    undo: 'Ongedaan maken',
    postCredit: 'Post-credit-scène hier',
    newSegment: 'Nieuw segment',
    reload: 'Opnieuw laden',
    stale: 'Iemand anders wijzigde dit; opnieuw laden',
    saveFailed: 'Opslaan mislukt — niets gewijzigd',
    traceId: 'trace_id',
    source: 'Bron',
    confidence: 'Zekerheid',
    sources: {
        manual: 'handmatig',
        confirmed: 'bevestigd',
        chapter: 'hoofdstuk',
        audio: 'geluid',
        recurring: 'terugkerend'
    } as Record<string, string>,
    // Voorkeur per gebruiker.
    prefButton: 'Mijn overslaan-voorkeur',
    prefFailed: 'Voorkeur niet opgeslagen',
    prefSaved: 'Voorkeur opgeslagen',
    types: {
        intro: 'Intro',
        recap: 'Samenvatting',
        credits: 'Aftiteling',
        preview: 'Vooruitblik',
        commercial: 'Reclame'
    } as Record<string, string>,
    actions: {
        ask: 'Vragen',
        skip: 'Overslaan',
        none: 'Niets',
        default: 'Standaard'
    } as Record<string, string>
} as const;
/* eslint-enable @typescript-eslint/naming-convention */
