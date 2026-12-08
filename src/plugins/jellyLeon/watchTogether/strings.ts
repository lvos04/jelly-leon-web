/**
 * Jelly Leon: teksten van de webplugin Watch Together (B03-024, bouwplan B03 §F1.6.1 W1, W4 en W7).
 * Eigen stringbestand: de upstream-stringbestanden in `src/strings` blijven ongewijzigd.
 */
export const WT_STRINGS = {
    menuParticipants: 'Deelnemers en synchronisatie',
    menuLoading: 'Watch Together laden…',
    unreachable: 'Watch Together is nu niet bereikbaar; samen kijken werkt gewoon door',
    catchingUp: 'Je loopt achter; we halen je zo in',
    dialogTitle: 'Deelnemers en synchronisatie',
    close: 'Sluiten',
    loading: 'Laden…',
    loadFailed: 'De deelnemers zijn nu niet op te halen.',
    noParticipants: 'Er zijn geen deelnemers bekend.',
    decoratorInactive: 'Privé-groepen en haperbeleid zijn uitgeschakeld (beheerder)',
    you: '(jij)',
    unknownValue: '—',
    notMeasured: 'nog niet gemeten',
    columnName: 'Naam',
    columnNetwork: 'Netwerk',
    columnPing: 'Ping',
    columnDrift: 'Drift',
    columnPlayback: 'Afspelen',
    network: {
        lan: 'Thuis',
        vpn: 'VPN',
        extern: 'Buiten',
        onbekend: 'Onbekend'
    } as Record<string, string>,
    admissionTitle: 'Capaciteit voor deze groep',
    admissionSummary: (direct: number, total: number, transcode: number, free: number) =>
        `${direct} van ${total} deelnemers spelen direct af; ${transcode} moet omzetten; capaciteit nu ${free}`,
    admissionUnknown: 'Capaciteit onbekend (planner niet bereikbaar)',
    admissionBlockedReason: 'De beheerder laat een groepsstart bij volle capaciteit niet toe.',
    startAnyway: 'Toch starten',
    cancel: 'Annuleren',
    playDirect: 'Direct',
    playTranscode: 'Transcode'
} as const;
