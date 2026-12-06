/**
 * Jelly Leon: van een E5-antwoord naar het kwaliteitslabel (W1) en de regels van het blok "Jelly Leon" (W2).
 * Puur: geen DOM, geen verzoeken. Het label en de uitleg tonen alleen wat de server besloot; ze veranderen de
 * afspeelbeslissing nooit (bouwplan B03 §F5.6.1, S-G4-22 bouwpunt 6).
 */
import escapeHtml from 'escape-html';

import type { Explain } from './api';
import { PB_STRINGS } from './strings';

const CODECS: Record<string, string> = { h264: 'H.264', hevc: 'HEVC', h265: 'HEVC', av1: 'AV1', vp9: 'VP9', vp8: 'VP8', mpeg2video: 'MPEG-2' };

function codecName(codec: unknown): string {
    if (typeof codec !== 'string' || !/^[\w.-]{1,32}$/.test(codec)) return '';
    return CODECS[codec.toLowerCase()] ?? codec.toUpperCase();
}

function channelsName(n: unknown): string {
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1) return '?';
    return ({ 1: 'mono', 2: 'stereo', 6: '5.1', 8: '7.1' } as Record<number, string>)[n] ?? `${n} kanalen`;
}

/** "Omgezet: 1080p H.264 (software)" (W1); hoogte uit de bron, codec van het doel als de aanroeper die kent. */
function convertedText(explain: Explain, gpu: boolean, targetCodec?: string): string {
    const height = explain.combination?.max_height;
    const parts = [
        typeof height === 'number' && Number.isInteger(height) && height > 0 ? `${height}p` : '',
        codecName(targetCodec) || codecName(explain.combination?.video_codec)
    ].filter(Boolean);
    return `Omgezet: ${parts.length ? parts.join(' ') + ' ' : ''}(${gpu ? 'GPU' : 'software'})`;
}

/**
 * De tekst van het kwaliteitslabel, of `null` (geen label). BG-29 a: alleen als beeld of geluid afwijkt van het
 * origineel; dat beslist de server (`quality_label` is `null` bij het origineel). Teksten uit W1.
 */
export function qualityLabelText(explain: Explain | undefined, targetCodec?: string): string | null {
    const label = explain?.quality_label;
    if (!explain || !label || typeof label !== 'object') return null;
    const gpu = !!explain.hardware?.acceleration && explain.hardware.acceleration !== 'none';
    switch (label.code) {
        case 'subtitle_burned_in':
            return PB_STRINGS.labels.subtitleBurnedIn;
        case 'dolby_vision_converted':
            return PB_STRINGS.labels.dolbyVisionToHdr10;
        case 'hdr_to_sdr':
            return gpu ? PB_STRINGS.labels.hdrToSdrGpu : convertedText(explain, false, targetCodec);
        case 'video_transcoded':
        case 'software_transcode':
            return convertedText(explain, gpu, targetCodec);
        case 'audio_downmix':
            return `Geluid omgezet: ${channelsName(explain.audio?.channels_from)} → ${channelsName(explain.audio?.channels_to)}`;
        default:
            // Een code die deze client nog niet kent: de Nederlandse tekst van de server, anders geen label.
            return typeof label.text_nl === 'string' && label.text_nl.length > 0 ? label.text_nl.slice(0, 80) : null;
    }
}

export interface StatRow {
    label: string;
    value: string;
}

function text(value: unknown): string {
    return typeof value === 'string' ? value : '';
}

function list(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string' && v.length > 0) : [];
}

/**
 * De regels van het blok "Jelly Leon" in Playback Info. Upstream zet `label` en `value` met `innerHTML` in de pagina:
 * daarom is elke waarde hier HTML-veilig gemaakt (alleen `<br/>` tussen lijstregels komt van deze code zelf).
 */
export function explainRows(explain: Explain): StatRow[] {
    const s = PB_STRINGS.info;
    const rows: StatRow[] = [ { label: `<b>${escapeHtml(s.title)}</b>`, value: '' } ];
    const add = (label: string, value: string) => {
        if (value) rows.push({ label: escapeHtml(label), value });
    };
    const method = text(explain.method);
    add(s.role, escapeHtml(PB_STRINGS.roles[text(explain.role)] ?? PB_STRINGS.roles.unknown));
    add(s.method, escapeHtml(PB_STRINGS.methods[method] ?? method));
    add(s.fallbackFrom, escapeHtml(PB_STRINGS.methods[text(explain.fallback_from)] ?? text(explain.fallback_from)));
    add(s.reasons, list(explain.reasons_nl).map(escapeHtml).join('<br/>'));
    add(s.rules, list(explain.rules_nl).map(escapeHtml).join('<br/>'));
    if (method === 'Transcode') {
        const hw = explain.hardware ?? {};
        add(s.node, escapeHtml(PB_STRINGS.nodes[text(hw.lane_role)] ?? PB_STRINGS.nodes.unknown));
        add(s.routing, escapeHtml(PB_STRINGS.routing[text(hw.routing)] ?? ''));
        add(s.workClass, escapeHtml(text(hw.work_class)));
    }
    const audio = explain.audio ?? {};
    const downmix = `downmix ${channelsName(audio.channels_from)} → ${channelsName(audio.channels_to)}`;
    add(s.audio, escapeHtml(audio.action === 'downmix' ? downmix : PB_STRINGS.audio[text(audio.action)] ?? ''));
    const sub = explain.subtitle ?? {};
    const delivery = PB_STRINGS.subtitles[text(sub.delivery)] ?? '';
    add(s.subtitles, escapeHtml(delivery && sub.burn_in_reason ? `${delivery}: ${text(sub.burn_in_reason)}` : delivery));
    const kbps = explain.bandwidth?.bitrate_test_kbps;
    const measured = typeof kbps === 'number' && Number.isFinite(kbps) && kbps > 0;
    add(s.bandwidth, measured ? escapeHtml(`${(kbps / 1000).toFixed(1)} Mbit/s (${PB_STRINGS.lastMeasurement})`) : '');
    return rows;
}

/** Eén regel bij een fout van E5 (geen 404/501/time-out): NL-melding met `trace_id` (W2). */
export function errorRows(traceId?: string): StatRow[] {
    return [
        { label: `<b>${escapeHtml(PB_STRINGS.info.title)}</b>`, value: '' },
        { label: escapeHtml(PB_STRINGS.info.error), value: traceId ? escapeHtml(`trace_id ${traceId}`) : '' }
    ];
}

/** Regel tijdens het laden (W2 "Gegevens ophalen…"). */
export function loadingRows(): StatRow[] {
    return [ { label: `<b>${escapeHtml(PB_STRINGS.info.title)}</b>`, value: escapeHtml(PB_STRINGS.info.loading) } ];
}
