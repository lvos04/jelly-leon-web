/**
 * Jelly Leon: teksten van de skip-haken (B03-076). Alleen Nederlands en Engels; andere talen houden de upstream-tekst
 * `MediaSegmentSkipPrompt`. Waarden zijn vaste tekst (veilig voor `innerHTML`).
 */
export const SKIP_TEXTS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
    nl: {
        Intro: 'Sla intro over',
        Recap: 'Sla samenvatting over',
        Outro: 'Sla aftiteling over',
        Preview: 'Sla vooruitblik over',
        Commercial: 'Sla reclame over'
    },
    en: {
        Intro: 'Skip intro',
        Recap: 'Skip recap',
        Outro: 'Skip credits'
    }
};

export const SKIP_TOOLTIP_GROUP = 'In een groep vraagt Jelly Leon eerst';
