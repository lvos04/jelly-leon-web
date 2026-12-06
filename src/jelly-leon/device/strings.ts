/* eslint-disable @typescript-eslint/naming-convention -- sleutels volgen de waarden uit de server-API (F5.5.1) */
/**
 * Jelly Leon: teksten van het scherm "Dit apparaat" (W4) en de bevestigingsproef (W5), bouwplan B03 §F5.6.1.
 * Eigen stringbestand: de upstream-stringbestanden in `src/strings` blijven ongewijzigd.
 */
export const DEVICE_STRINGS = {
    menuLink: 'Dit apparaat',
    menuLinkHint: 'Wat Jelly Leon over het afspelen op dit apparaat heeft gemeten en geleerd',
    title: 'Dit apparaat',
    loading: 'Gegevens ophalen…',
    error: 'De gegevens van dit apparaat zijn nu niet op te halen.',
    errorTrace: 'Foutcode voor de beheerder',
    retry: 'Opnieuw proberen',
    moduleOff: 'Dit onderdeel is niet beschikbaar op deze server.',
    empty: 'Nog niets gemeten — start een video of kies \'Opnieuw testen\'',
    probeUnsupported: 'Deze browser kan zijn mogelijkheden niet melden',
    kidNoRights: 'Op een kinderprofiel kun je hier niets wijzigen. Je ziet alleen wat dit apparaat kan.',
    role: 'Rol van dit apparaat',
    roles: {
        jelly_leon_web: 'Jelly Leon-web',
        jelly_leon_app: 'Jelly Leon-app',
        official_app_serverweb: 'Officiële app — profiel ongewijzigd',
        stock_native: 'Standaard client',
        unknown: 'Onbekend'
    },
    capabilities: 'Gemeten mogelijkheden',
    capabilitiesNone: 'In deze sessie is nog niets gemeten. Kies \'Opnieuw testen\'.',
    capabilitiesNoneKid: 'In deze sessie is nog niets gemeten.',
    colFormat: 'Formaat',
    colSupported: 'Kan afspelen',
    colSource: 'Bron',
    colDate: 'Datum',
    yes: 'ja',
    no: 'nee',
    unknown: 'onbekend',
    screen: 'Scherm',
    screenHdr: 'HDR-scherm',
    audioChannels: 'Audiokanalen',
    rules: 'Regels',
    rulesNone: 'Er zijn nog geen regels voor dit apparaat.',
    states: {
        waargenomen: 'waargenomen',
        voorgesteld: 'voorgesteld',
        bevestigd: 'bevestigd',
        actief: 'actief',
        ingetrokken: 'afgewezen',
        te_herbevestigen: 'opnieuw bevestigen'
    },
    kinds: {
        restrict: 'Beperking',
        enable: 'Verruiming'
    },
    since: 'sinds',
    decidedBy: {
        user: 'door jou',
        admin: 'door de beheerder'
    },
    retest: 'Opnieuw testen',
    retestBusy: 'Bezig met testen…',
    retestDone: 'Opnieuw getest. De server verwerkt de meting.',
    retestFailed: 'Opnieuw testen lukte niet.',
    trial: 'Bevestigingsproef',
    reject: 'Regel afwijzen',
    rejected: 'De regel is afgewezen.',
    forget: 'Vergeet dit apparaat',
    forgetConfirm: 'Alles wat Jelly Leon over dit apparaat heeft gemeten en geleerd, wordt gewist. Doorgaan?',
    forgetDone: 'Dit apparaat is vergeten.',
    forgetFailed: 'Vergeten lukte niet.',
    optInLabel: 'Jelly Leon-advies gebruiken op dit apparaat',
    optInHelp: 'Verandert hoe deze app afspeelt; uit = zoals standaard Jellyfin.',
    optInExcluded: 'Dit apparaat is uitgesloten van Jelly Leon-advies.',
    optInFailed: 'De instelling is niet gewijzigd.',
    errors: {
        decision_exists: 'Over deze regel is al beslist.',
        test_session_required: 'Bevestigen kan pas na een gelukte proef. De regel blijft voorgesteld.',
        device_excluded: 'Dit apparaat is uitgesloten van Jelly Leon-advies.',
        kid_profile: 'Op een kinderprofiel kan dit niet.',
        stale: 'De gegevens waren verouderd en zijn opnieuw opgehaald. Probeer het nog eens.',
        generic: 'Dat lukte niet.'
    },
    // W5: bevestigingsproef.
    trialTitle: 'Bevestigingsproef',
    trialIntro: 'Jelly Leon speelt 8 seconden van een eigen titel met deze instelling. Daarna stellen we drie vragen.',
    trialCandidate: 'Instelling',
    trialChoose: 'Kies een titel',
    trialSearching: 'Titels zoeken…',
    trialNoTitle: 'Geen titel met dit formaat gevonden',
    trialStart: 'Proef starten',
    trialPlaying: 'De proef speelt…',
    trialNotDirect: 'De proef speelde niet direct af; daarom telt zij niet. De regel blijft voorgesteld.',
    trialQuestions: [
        'Zag je beeld?',
        'Zijn de kleuren normaal (niet flets, niet te donker)?',
        'Hoor je geluid?'
    ],
    trialConfirm: 'Bevestigen',
    trialReject: 'Afwijzen',
    trialConfirmed: 'Bevestigd.',
    trialRejected: 'Afgewezen.',
    trialRejectedTechnical: 'Afgewezen (technisch): het afspelen in de proef mislukte.',
    effects: {
        deny: 'geen Direct Play',
        allow: 'Direct Play toegestaan',
        remux: 'liever ompakken',
        audio_transcode: 'liever geluid omzetten',
        video_transcode: 'liever beeld omzetten',
        on: 'aan',
        off: 'uit',
        maxAudioChannels: 'hooguit {0} audiokanalen',
        conditions: 'extra voorwaarden'
    },
    options: {
        supportsHdr10: 'HDR10',
        supportsHlg: 'HLG',
        supportsDolbyVision: 'Dolby Vision',
        supportsDts: 'DTS',
        supportsTrueHd: 'TrueHD',
        enablePgsRender: 'PGS-ondertitels tekenen'
    },
    scopeAll: 'alle bestanden',
    close: 'Sluiten',
    cancel: 'Annuleren'
} as const;

/** Leesbare namen van de probe-methoden (kolom "Bron"). */
export const METHOD_NAMES: Readonly<Record<string, string>> = {
    mediaCapabilities: 'MediaCapabilities',
    canPlayType: 'canPlayType',
    isTypeSupported: 'isTypeSupported',
    MediaCodecList: 'MediaCodecList',
    AudioCapabilities: 'AudioCapabilities'
};
/* eslint-enable @typescript-eslint/naming-convention */
