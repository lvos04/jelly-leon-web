/* eslint-disable @typescript-eslint/naming-convention -- E5-velden zijn snake_case */
import { describe, expect, it } from 'vitest';

import type { Explain } from 'plugins/jellyLeon/playback/api';
import { errorRows, explainRows, qualityLabelText } from 'plugins/jellyLeon/playback/explain';

function explain(over: Partial<Explain>): Explain {
    return {
        method: 'Transcode',
        role: 'jelly_leon_web',
        combination: { container: 'mkv', video_codec: 'hevc', video_range: 'SDR', audio_codec: 'ac3', audio_channels: 6, max_height: 1080 },
        hardware: { acceleration: 'none', lane_role: 'software', routing: 'passthrough' },
        audio: { action: 'direct', channels_from: 6, channels_to: 6 },
        subtitle: { delivery: null },
        bandwidth: {},
        quality_label: null,
        ...over
    };
}

describe('kwaliteitslabel: keuze per geval uit W1 (BG-29 a)', () => {
    it.each([
        [ 'origineel (Direct Play)', { method: 'DirectPlay', quality_label: null } ],
        [ 'origineel HDR10 (Direct Play)', { method: 'DirectPlay', combination: { video_range: 'HDR10' }, quality_label: null } ],
        [ 'origineel Dolby Vision 8.1', { method: 'DirectPlay', combination: { video_range: 'DOVIWithHDR10', dv_profile: 8 }, quality_label: null } ],
        [ 'remux, beeld en geluid origineel', { method: 'DirectStream', quality_label: null } ]
    ])('should show no label for %s', (_name, over) => {
        expect(qualityLabelText(explain(over as Partial<Explain>))).toBeNull();
    });

    it.each([
        [ 'hdr_to_sdr', { acceleration: 'qsv' }, undefined, 'HDR → SDR omgezet (GPU)' ],
        [ 'hdr_to_sdr', { acceleration: 'none' }, 'h264', 'Omgezet: 1080p H.264 (software)' ],
        [ 'dolby_vision_converted', { acceleration: 'qsv' }, undefined, 'Dolby Vision → HDR10' ],
        [ 'subtitle_burned_in', { acceleration: 'qsv' }, undefined, 'Ondertitel ingebrand' ],
        [ 'software_transcode', { acceleration: 'none' }, 'h264', 'Omgezet: 1080p H.264 (software)' ],
        [ 'software_transcode', { acceleration: 'none' }, undefined, 'Omgezet: 1080p HEVC (software)' ],
        [ 'video_transcoded', { acceleration: 'qsv' }, 'h264', 'Omgezet: 1080p H.264 (GPU)' ]
    ])('should map %s (%o, doel %s) to "%s"', (code, hardware, target, text) => {
        expect(qualityLabelText(explain({ quality_label: { code, text_nl: 'servertekst' }, hardware }), target)).toBe(text);
    });

    it('should map a downmix to "Geluid omgezet: 5.1 → stereo"', () => {
        const e = explain({ quality_label: { code: 'audio_downmix' }, audio: { action: 'downmix', channels_from: 6, channels_to: 2 } });
        expect(qualityLabelText(e)).toBe('Geluid omgezet: 5.1 → stereo');
    });

    it('should use the Dutch server text for a code this client does not know, and nothing without text', () => {
        expect(qualityLabelText(explain({ quality_label: { code: 'audio_transcoded', text_nl: 'Beeld origineel, geluid omgezet' } })))
            .toBe('Beeld origineel, geluid omgezet');
        expect(qualityLabelText(explain({ quality_label: { code: 'nieuw' } }))).toBeNull();
        expect(qualityLabelText(undefined)).toBeNull();
    });
});

describe('blok "Jelly Leon" in Playback Info per E5-antwoord (W2)', () => {
    it('should list role, method, reasons, rules, node, routing, audio, subtitles and bandwidth', () => {
        const rows = explainRows(explain({
            fallback_from: 'DirectPlay',
            reasons_nl: [ 'Je apparaat kan deze geluidscodec niet afspelen.' ],
            rules_nl: [ 'Tekstondertitels apart, niet ingebrand' ],
            hardware: { acceleration: 'qsv', lane_role: 'a310_class', routing: 'planned', work_class: 'live' },
            audio: { action: 'downmix', channels_from: 6, channels_to: 2 },
            subtitle: { delivery: 'External' },
            bandwidth: { bitrate_test_kbps: 42000 }
        }));
        expect(rows.map(r => [ r.label, r.value ])).toEqual([
            [ '<b>Jelly Leon</b>', '' ],
            [ 'Rol van deze client', 'Jelly Leon-web' ],
            [ 'Methode', 'Omzetten' ],
            [ 'Teruggevallen van', 'Direct afspelen' ],
            [ 'Redenen', 'Je apparaat kan deze geluidscodec niet afspelen.' ],
            [ 'Toegepaste regels', 'Tekstondertitels apart, niet ingebrand' ],
            [ 'Node', 'A310-klasse' ],
            [ 'Routering', 'gepland' ],
            [ 'Werkklasse', 'live' ],
            [ 'Geluid', 'downmix 5.1 → stereo' ],
            [ 'Ondertitels', 'apart, niet ingebrand' ],
            [ 'Bandbreedte', '42.0 Mbit/s (laatste meting)' ]
        ]);
    });

    it('should show "Node onbekend" for an unknown lane and no node for a non-transcode', () => {
        expect(explainRows(explain({ hardware: { lane_role: 'unknown' } }))).toContainEqual(
            { label: 'Node', value: 'Node onbekend (assistent niet uitgevoerd)' });
        expect(explainRows(explain({ method: 'DirectStream' })).some(r => r.label === 'Node')).toBe(false);
    });

    it('should show the official-app role as "profiel ongewijzigd"', () => {
        expect(explainRows(explain({ role: 'official_app_serverweb' }))).toContainEqual(
            { label: 'Rol van deze client', value: 'officiële app — profiel ongewijzigd' });
    });

    it('should make every server value HTML-safe (upstream renders with innerHTML)', () => {
        const xss = '<img src=x onerror="window.__jlxss=1">';
        const rows = explainRows(explain({ reasons_nl: [ xss ], rules_nl: [ xss ], method: xss, hardware: { work_class: xss } }));
        const html = rows.map(r => r.label + r.value).join('');
        expect(html).not.toContain('<img');
        expect(html).toContain('&lt;img');
        expect(errorRows('<b>x</b>').map(r => r.value).join('')).not.toContain('<b>x');
    });

    it('should show the trace id on an error', () => {
        expect(errorRows('t-123')).toEqual([
            { label: '<b>Jelly Leon</b>', value: '' },
            { label: 'Uitleg nu niet op te halen', value: 'trace_id t-123' }
        ]);
    });
});
/* eslint-enable @typescript-eslint/naming-convention */
