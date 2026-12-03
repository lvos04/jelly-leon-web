/**
 * Jelly Leon: teksten van het kwaliteitslabel op de detailpagina (B03-057 W4). Eigen stringbestand: de
 * upstream-stringbestanden in `src/strings` blijven ongewijzigd.
 */
export const QUALITY_STRINGS = {
    /** Beheerder: "Kwaliteit: 1 probleem – beeld rond 29:01". */
    adminPrefix: 'Kwaliteit:',
    problemOne: 'probleem',
    problemMany: 'problemen',
    around: 'rond',
    /** Gebruiker (alleen als de server een label teruggeeft, `Quality.ShowLabelToUsers`). */
    userKnownProblem: 'Bekend probleem met dit bestand; de beheerder is op de hoogte.'
};

/** Categorie van een bevinding (bouwplan B03 §F4.5.2, `QualityFinding.category`) als woord in het label. */
export const QUALITY_CATEGORY_WORDS: Readonly<Record<string, string>> = {
    video: 'beeld',
    audio: 'geluid',
    taal: 'taal',
    ondertitel: 'ondertitels',
    opslag: 'opslag'
};
