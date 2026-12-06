/**
 * Jelly Leon: de tabel "Gemeten mogelijkheden" van het scherm "Dit apparaat" (W4).
 *
 * E6 geeft de gemeten mogelijkheden niet terug; de tabel toont daarom de laatste probe van deze browser in deze sessie
 * (uit de haak H-DEVICEPROFILE of uit "Opnieuw testen"). De meting staat alleen in het geheugen: geen localStorage,
 * sessionStorage of IndexedDB (geen persistente browseropslag buiten het contract van S-G4-21).
 */
import type { ProbeConfig, ProbeReport } from 'jelly-leon/deviceProfile/types';

import { METHOD_NAMES } from './strings';

let lastReport: ProbeReport | undefined;

/** Onthoudt de laatste probe van deze browser (alleen in het geheugen). */
export function rememberProbeReport(report: ProbeReport | undefined): void {
    lastReport = report;
}

export function lastProbeReport(): ProbeReport | undefined {
    return lastReport;
}

export interface CapabilityRow {
    format: string;
    supported: boolean | undefined;
    source: string;
    measuredAt: string;
}

const CODECS: ReadonlyArray<readonly [RegExp, string]> = [
    [ /avc1/, 'H.264' ],
    [ /hvc1|hev1/, 'HEVC' ],
    [ /dvh1\.05/, 'Dolby Vision 5' ],
    [ /dvh1\.08/, 'Dolby Vision 8.1' ],
    [ /dav1/, 'Dolby Vision (AV1)' ],
    [ /vp09/, 'VP9' ],
    [ /av01/, 'AV1' ],
    [ /mp4a\.40/, 'AAC' ],
    [ /ec-3/, 'E-AC-3' ],
    [ /ac-3/, 'AC-3' ],
    [ /opus/, 'Opus' ],
    [ /flac/, 'FLAC' ],
    [ /dts/, 'DTS' ],
    [ /mlpa/, 'TrueHD' ]
];

function range(config: ProbeConfig): string {
    if (config.transfer_function === 'hlg') return 'HLG';
    if (config.transfer_function === 'pq') return config.hdr_metadata_type === 'smpteSt2094-40' ? 'HDR10+' : 'HDR10';
    if (config.transfer_function === 'srgb') return 'SDR';
    return '';
}

/** Een leesbare naam voor een geprobeerd formaat: codec, bereik, kanalen en hoogte. */
export function formatLabel(config: ProbeConfig): string {
    const type = String(config.content_type ?? '');
    const codec = CODECS.find(([ re ]) => re.test(type))?.[1] ?? type.slice(0, 40);
    const parts = [ codec ];
    // Dolby Vision draagt zijn bereik al in de naam.
    if (!codec.startsWith('Dolby Vision')) {
        const r = range(config);
        if (r) parts.push(r);
    }
    if (config.height) parts.push(`${config.height}p`);
    if (config.channels) parts.push(`${config.channels} kan.`);
    if (config.spatial_rendering) parts.push('ruimtelijk');
    return parts.join(' · ');
}

/** De rijen van de tabel; leeg als er in deze sessie niets gemeten is. */
export function capabilityRows(report: ProbeReport | undefined): CapabilityRow[] {
    if (!report || !Array.isArray(report.results)) return [];
    return report.results.map(result => ({
        format: formatLabel(result.config ?? {}),
        supported: typeof result.supported === 'boolean' ? result.supported : undefined,
        source: METHOD_NAMES[result.method] ?? String(result.method ?? ''),
        measuredAt: report.measured_at
    }));
}
