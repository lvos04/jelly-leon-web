/* eslint-disable @typescript-eslint/naming-convention -- rol-sleutels volgen ClientRole uit het API-contract */
/**
 * Jelly Leon: Nederlandse teksten voor het apparaatprofiel (B03-065, S-G4-21).
 * Eigen stringbestand: de upstream-stringbestanden in `src/strings` blijven ongewijzigd.
 */
export const DEVICE_PROFILE_STRINGS = {
    roles: {
        jelly_leon_web: 'Jelly Leon-web',
        jelly_leon_app: 'Jelly Leon-app',
        official_app_serverweb: 'Officiële app — profiel ongewijzigd',
        stock_native: 'Standaard client',
        unknown: 'Onbekend apparaat'
    },
    probeOversized: 'Proberapport is groter dan 64 KiB en wordt niet verstuurd.',
    probeUnavailable: 'Deze browser kan zijn mogelijkheden niet melden.'
} as const;
/* eslint-enable @typescript-eslint/naming-convention */
