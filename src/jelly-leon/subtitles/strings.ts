/* eslint-disable @typescript-eslint/naming-convention -- sleutels zijn de waarden van de server-API (snake_case) */
/**
 * Jelly Leon: teksten van de dialoog "Ondertitels (Jelly Leon)" (W2, S-P5-120) en de correctie-editor (W3, S-P5-121).
 * Eigen stringbestand: de upstream-stringbestanden in `src/strings` blijven ongewijzigd.
 */

/** De toon van een status: bepaalt de kleur. Een onbekende waarde is altijd `onbekend` (grijs), nooit groen. */
export type Tone = 'goed' | 'wacht' | 'fout' | 'uit' | 'onbekend';

/** `nl_status` uit `GET /media/v1/subtitles/items/{itemId}` (bouwplan B03 F3.5.2 route 1). */
export const NL_STATUS: Readonly<Record<string, { text: string, tone: Tone }>> = {
    menselijk_aanwezig: { text: 'Nederlandse ondertitels aanwezig', tone: 'goed' },
    machine_gepubliceerd: { text: 'Nederlandse machinevertaling gepubliceerd', tone: 'goed' },
    te_beoordelen: { text: 'Vertaling wacht op beoordeling', tone: 'wacht' },
    in_wachtrij: { text: 'Vertaling staat in de wachtrij', tone: 'wacht' },
    wacht_op_mediaguard: { text: 'Wacht op het zoeken naar ondertitels', tone: 'wacht' },
    wacht_op_spoorkeuze: { text: 'Wacht op een keuze van het bronspoor', tone: 'wacht' },
    niet_mogelijk: { text: 'Nederlandse ondertitels zijn hier niet mogelijk', tone: 'fout' },
    uit: { text: 'Vertalen staat uit', tone: 'uit' },
    geblokkeerd: { text: 'Geblokkeerd', tone: 'fout' },
    onbekend: { text: 'Status onbekend', tone: 'onbekend' }
};

/** `status` van een vertaling (SubtitleVertaling, route 1 en 5). */
export const TRANSLATION_STATUS: Readonly<Record<string, { text: string, tone: Tone }>> = {
    concept: { text: 'Concept', tone: 'wacht' },
    te_beoordelen: { text: 'Te beoordelen', tone: 'wacht' },
    gepubliceerd: { text: 'Gepubliceerd', tone: 'goed' },
    afgekeurd: { text: 'Afgekeurd', tone: 'fout' },
    verborgen: { text: 'Verborgen', tone: 'uit' },
    vervangen_door_menselijk: { text: 'Vervangen door menselijke ondertitels', tone: 'uit' },
    opnieuw_controleren: { text: 'Opnieuw controleren', tone: 'wacht' },
    wees: { text: 'Bron ontbreekt (wees)', tone: 'fout' }
};

export const UNKNOWN_STATUS = { text: 'Onbekende status', tone: 'onbekend' as Tone };

/** Herkomst van een spoor (SubtitleSpoor.origin). */
export const ORIGIN_WORDS: Readonly<Record<string, string>> = {
    ingebed: 'ingebed',
    extern_media: 'extern bestand',
    jelly_leon_machine: 'machinevertaling',
    jelly_leon_sync: 'gesynchroniseerde kopie'
};

/** Synchronisatie-uitkomst van een spoor (SubtitleSpoor.sync_verdict). */
export const SYNC_WORDS: Readonly<Record<string, string>> = {
    geaccepteerd: 'loopt gelijk',
    niet_te_synchroniseren: 'niet te synchroniseren',
    vermoedelijke_knip: 'vermoedelijk andere knip',
    andere_versie: 'andere versie',
    niet_gemeten: 'synchronisatie niet gemeten'
};

/** Bevindingen per cue (SubtitleCues.items[].flags). */
export const FLAG_WORDS: Readonly<Record<string, string>> = {
    lege_cue: 'lege cue',
    tps_boven_doel: 'te snel te lezen',
    te_veel_regels: 'te veel regels',
    regel_te_lang: 'regel te lang',
    onvertaald: 'onvertaald'
};

/** Exacte tekst als vertalen uit staat (nl_status `uit`, motor `uit` of 501 `capability_unavailable`). */
export const TRANSLATION_OFF_TEXT = 'Vertalen staat uit op deze server. Synchroniseren en controleren werken wel.';

/** Exacte tekst bij 412 (optimistische gelijktijdigheid). */
export const CONFLICT_412_TEXT = 'Iemand anders heeft dit intussen aangepast. Herlaad en probeer opnieuw.';

export const SUB_STRINGS = {
    entry: 'Ondertitels (Jelly Leon)',
    title: 'Ondertitels (Jelly Leon)',
    close: 'Sluiten',
    loading: 'Laden…',
    loadError: 'De ondertitelstatus kan nu niet geladen worden.',
    retry: 'Opnieuw proberen',
    empty: 'Nog geen ondertitelsporen of vertalingen voor dit item.',
    noRights: 'Je kunt hier alleen de status bekijken; aanvragen en beoordelen vraagt het recht ondertitelbeheer.',
    unknownStatus: 'De server meldt een status die deze webclient niet kent.',
    reasonPrefix: 'Reden:',
    waitUntil: 'Verwacht vanaf',
    requestTranslation: 'Maak Nederlandse vertaling',
    requestSync: 'Maak gesynchroniseerde kopie',
    correct: 'Corrigeer',
    approve: 'Goedkeuren',
    approveHint: 'Goedkeuren publiceert de vertaling direct voor iedereen die dit item mag zien.',
    reject: 'Afkeuren',
    hide: 'Verberg',
    restore: 'Herstel',
    sourcesHeading: 'Bronkandidaten',
    translationsHeading: 'Vertalingen en kwaliteitscontrole',
    noSources: 'Geen ondertitelsporen gevonden.',
    noTranslations: 'Nog geen vertaling.',
    revision: 'revisie',
    quality: 'kwaliteit',
    qualityUnknown: 'kwaliteit niet gemeten',
    feedbackQuestion: 'Klopt deze vertaling?',
    feedbackGood: 'Goed',
    feedbackBad: 'Slecht',
    feedbackThanks: 'Bedankt, je reactie is verstuurd.',
    jobQueued: 'Vertaling aangevraagd; in de wachtrij op positie',
    jobWaiting: 'De vertaling staat in de wachtrij en begint zodra de server eraan toe is.',
    jobRunning: 'Bezig met vertalen:',
    jobDone: 'De vertaling is gemaakt. Ze wacht nu op beoordeling.',
    jobFailed: 'Vertalen is mislukt.',
    jobCode: 'Foutcode:',
    reviewDone: 'De beoordeling is opgeslagen.',
    syncUnsupported: 'Deze server kan een gesynchroniseerde kopie nog niet op aanvraag maken.',
    // Editor (W3)
    editorTitle: 'Ondertitels corrigeren',
    colTime: 'Tijd',
    colSource: 'Bron',
    colDutch: 'Nederlands',
    colCps: 'Tekens per seconde',
    colLines: 'Regels',
    colActions: 'Acties',
    dutchLabel: 'Nederlandse tekst van cue',
    playFromHere: 'Speel vanaf hier',
    playBlocked: 'Je hebt wijzigingen die nog niet zijn opgeslagen. Sla ze eerst op of gooi ze weg; daarna kun je afspelen.',
    playFailed: 'Afspelen lukte niet.',
    filterFlags: 'Alleen bevindingen',
    filterMemory: 'Uit geheugen',
    filterNote: 'De filters gelden voor de getoonde pagina.',
    noCues: 'Geen cues op deze pagina die bij de filters passen.',
    previous: 'Vorige pagina',
    next: 'Volgende pagina',
    pageInfo: 'Pagina',
    offsetLabel: 'Tijdverschuiving voor alle cues (ms)',
    offsetMinus: '−100 ms',
    offsetPlus: '+100 ms',
    offsetMinusLabel: 'Tijdverschuiving 100 milliseconden eerder',
    offsetPlusLabel: 'Tijdverschuiving 100 milliseconden later',
    save: 'Opslaan',
    saving: 'Opslaan…',
    nothingToSave: 'Er zijn geen wijzigingen om op te slaan.',
    discard: 'Wijzigingen weggooien',
    closeConfirm: 'Je hebt wijzigingen die nog niet zijn opgeslagen. Wil je de editor sluiten en ze weggooien?',
    closeKeepEditing: 'Verder bewerken',
    closeDiscard: 'Sluiten en weggooien',
    reload: 'Herlaad (je wijzigingen gaan verloren)',
    changesCount: 'Gewijzigde cues:',
    savedRevision: 'Opgeslagen als revisie',
    qcScore: 'Kwaliteitscontrole: score',
    qcBlockers: 'blokkades:',
    qcNone: 'geen',
    tooLongLine: 'Regel langer dan 42 tekens',
    tooManyLines: 'Meer dan 2 regels',
    tooFast: 'Meer dan 17 tekens per seconde',
    findings: 'Bevindingen:',
    fromMemory: 'uit vertaalgeheugen',
    glossaryHeading: 'Woordenlijst: voorstellen',
    glossaryNone: 'Geen voorstellen voor de woordenlijst.',
    glossaryCount: 'keer teruggezet',
    glossaryNoTranslate: 'niet vertalen',
    glossaryApply: 'Gekozen voorstellen toepassen',
    glossaryNothingChosen: 'Kies eerst een of meer voorstellen.',
    glossaryConfirm: 'Weet je het zeker? Deze termen gaan in de woordenlijst en gelden voor volgende vertalingen:',
    glossaryConfirmYes: 'Ja, toepassen',
    glossaryConfirmNo: 'Annuleren',
    glossaryApplied: 'De woordenlijst is bijgewerkt.',
    noEditRight: 'Je hebt geen recht om ondertitels te corrigeren.'
};

/** Leesbare Nederlandse meldingen per foutcode van de server. */
export const ERROR_TEXT = {
    e403: 'Je hebt geen recht op deze actie.',
    e404: 'Dit item of deze vertaling is niet (meer) gevonden.',
    e409: 'Dit botst met de huidige toestand op de server. Herlaad en probeer opnieuw.',
    e409InProgress: 'Dit verzoek wordt nog verwerkt. Wacht even en kijk dan opnieuw.',
    e409Queued: 'Er staat al een vertaling voor dit item in de wachtrij.',
    e409Revision: 'Er is intussen een nieuwere revisie. Herlaad en probeer opnieuw.',
    e409Depublish: 'Het gepubliceerde bestand kon niet veilig worden weggehaald; er is niets gewijzigd.',
    e409NotPublished: 'Je kunt alleen een gepubliceerde vertaling beoordelen.',
    e409Queue: 'De wachtrij is nu niet beschikbaar. Probeer het later opnieuw.',
    e412: CONFLICT_412_TEXT,
    e422: 'De server weigerde dit verzoek als ongeldig.',
    e422Quality: 'Goedkeuren kan niet: de kwaliteitscontrole blokkeert deze vertaling.',
    e422NoSource: 'Er is geen extern Engels SRT-bestand om uit te vertalen.',
    e422Image: 'Een beeldondertitel kan niet vertaald worden.',
    e422Language: 'Alleen Engels naar Nederlands kan vertaald worden.',
    e428: 'De versiecontrole ontbrak in dit verzoek. Herlaad en probeer opnieuw.',
    e501: TRANSLATION_OFF_TEXT,
    e503: 'De server is tijdelijk niet beschikbaar.',
    e503Retry: 'Probeer het over {s} seconden opnieuw.',
    e503RetrySoon: 'Probeer het zo opnieuw.',
    other: 'Dat lukte nu niet. Probeer het later opnieuw.'
};
/* eslint-enable @typescript-eslint/naming-convention */
