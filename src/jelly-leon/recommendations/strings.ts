/* eslint-disable @typescript-eslint/naming-convention -- de JSON-velden van de server-API (B03-035) zijn snake_case */
/**
 * Jelly Leon: teksten van de startschermrij "Aanbevolen voor jou" (B03-036, bouwplan B03 §F2.6.1 W-1).
 * Eigen stringbestand: de upstream-stringbestanden in `src/strings` blijven ongewijzigd.
 */
export const REC_STRINGS = {
    rowTitle: 'Aanbevolen voor jou',
    coldStart: 'Vertel ons wat je leuk vindt',
    emptyFiltered: 'Er is niets nieuws binnen je profielinstellingen.',
    notComputed: 'Aanbevelingen worden voorbereid.',
    paused: 'Aanbevelingen staan op pauze.',
    resume: 'Hervatten',
    unavailable: 'Aanbevelingen zijn nu niet beschikbaar.',
    menuWhy: 'Waarom aanbevolen?',
    menuNotInterested: 'Niet interessant',
    menuMoreLikeThis: 'Meer zoals dit',
    menuLessLikeThis: 'Minder zoals dit',
    menuNothingFromSeries: 'Niets meer uit deze serie/collectie',
    whyNone: 'Er is nu geen reden beschikbaar.',
    hidden: 'Niet interessant opgeslagen.',
    undo: 'Ongedaan maken',
    saved: 'Opgeslagen.',
    saveFailed: 'Opslaan is niet gelukt.',
    undoFailed: 'Ongedaan maken is niet gelukt.',
    resumeFailed: 'Hervatten is nu niet mogelijk.',
    // Dialogen W-2 tot en met W-4 (S-G4-45)
    dialogUnavailable: 'Niet beschikbaar.',
    dialogLoading: 'Laden...',
    close: 'Sluiten',
    whyTitle: 'Waarom aanbevolen?',
    whyExcluded: 'Je hebt dit als niet interessant gemarkeerd.',
    adjustButton: 'Aanbevelingen aanpassen',
    onboardingTitle: 'Wat kijk je graag?',
    onboardingSave: 'Opslaan',
    onboardingSkip: 'Overslaan',
    onboardingNone: 'Er zijn nu geen titels om uit te kiezen.',
    settingsTitle: 'Aanbevelingen aanpassen',
    lockedByAdmin: 'Ingesteld door de beheerder',
    conflict: 'De instellingen zijn intussen gewijzigd. Opnieuw laden?',
    reload: 'Opnieuw laden',
    feedbackTitle: 'Niet interessant',
    feedbackEmpty: 'Je hebt nog niets als niet interessant gemarkeerd.',
    more: 'Meer tonen',
    forgetTitle: 'Wis mijn aanbevelingsgegevens',
    forgetInfo: 'Je kijkgeschiedenis in Jelly Leon blijft bewaard; alleen je aanbevelingsvoorkeuren worden gewist. '
        + 'Kopieën van vóór een update en exports verdwijnen uiterlijk na 30 dagen. Typ WIS om te bevestigen.',
    forgetDone: 'Je aanbevelingsgegevens zijn gewist.',
    forgetFailed: 'Wissen is niet gelukt.',
    householdInfo: 'Wat jij kijkt telt alleen mee als minstens 3 andere huishoudleden ook delen. Je ziet nooit wie wat keek.',
    settingLabels: {
        enabled: 'Aanbevelingen aan',
        home_row_position: 'Plaats van de rij',
        include_types: 'Typen',
        anime_mode: 'Anime-modus',
        history_paused: 'Geschiedenis pauzeren',
        show_reasons: 'Redenen tonen',
        exploration_level: 'Verrassingsniveau',
        household_share_mine: 'Mijn kijkgedrag delen met mijn huishouden',
        household_use_others: 'Het kijkgedrag van mijn huishouden gebruiken',
        evaluation_opt_out: 'Mijn geschiedenis niet gebruiken voor evaluaties'
    },
    positions: {
        top: 'Bovenaan',
        after_resume: 'Na "Verder kijken"',
        after_nextup: 'Na "Volgende"',
        bottom: 'Onderaan',
        off: 'Niet tonen'
    },
    types: { movie: 'Films', series: 'Series', anime: 'Anime' },
    animeModes: { auto: 'Automatisch', always: 'Altijd', never: 'Nooit' },
    exploration: { default: 'Standaard', low: 'Laag', mid: 'Midden', high: 'Hoog' }
} as const;
/* eslint-enable @typescript-eslint/naming-convention */
