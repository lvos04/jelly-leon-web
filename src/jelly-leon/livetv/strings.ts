/** Jelly Leon: teksten van de Live TV-uitbreidingen (B03-012 webdeel). Eigen stringbestand; `src/strings` blijft ongewijzigd. */
export const LIVETV_STRINGS = {
    overlapTitle: 'Let op: overlap met andere opnames',
    overlapNoTuner: 'Er is geen vrije tuner voor deze opname.',
    tunerCapacity: 'Tuner vol (maximaal gelijktijdig:',
    gpuCapacity: 'GPU-capaciteit vol (maximaal gelijktijdig:',
    upstreamTimer: 'Live TV-timer',
    confirmRecord: 'Toch opnemen',
    confirmCancel: 'Annuleren',
    conflictsHeading: 'Conflicterende opnames:',
    statusTitle: 'Opnamestatus (Jelly Leon)',
    statusEmpty: 'Geen opnames gepland.',
    statusError: 'Opnamestatus kon niet worden geladen.',
    pathMissing: 'Opnamemap is nog niet ingesteld.',
    tuners: 'Tuners',
    gpuSlots: 'GPU-plekken'
};

/** Statuswoorden van de server (`LiveTvOpname.status`) zoals getoond. */
export const LIVETV_STATUS_WORDS: Readonly<Record<string, string>> = {
    gepland: 'Gepland',
    bezig: 'Bezig',
    voltooid: 'Voltooid',
    mislukt: 'Mislukt',
    gestopt: 'Gestopt',
    vervallen: 'Vervallen'
};
