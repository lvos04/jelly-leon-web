/* eslint-disable @typescript-eslint/naming-convention -- JSON-contractvelden van module Devices (F5.5.1/F5.5.2) zijn snake_case of PascalCase */
import { describe, expect, it, vi } from 'vitest';

import { extractEffectiveOptions, isConfirmedEnableRule, mergeAdviceIntoProfile } from './merge';
import type { AdviceResponse, AdviceRule, DeviceProfileLike, ProfileBuilderFn } from './types';

function makeBaseProfile(options: Record<string, unknown> = {}): DeviceProfileLike {
    return {
        DirectPlayProfiles: [
            {
                Container: 'mkv,mp4',
                Type: 'Video',
                VideoCodec: options.supportsDolbyVision ? 'hevc,h264,dvh1' : 'hevc,h264',
                AudioCodec: 'aac,ac3,eac3,dts,dca,truehd'
            },
            {
                Container: 'mp3,flac',
                Type: 'Audio',
                AudioCodec: 'mp3,flac,dts'
            }
        ],
        CodecProfiles: [
            {
                Type: 'Video',
                Codec: 'hevc',
                Conditions: [
                    {
                        Condition: 'EqualsAny',
                        Property: 'VideoRangeType',
                        Value: 'SDR|HDR10|HDR10Plus|HLG|DOVI|DOVIWithHDR10',
                        IsRequired: false
                    }
                ]
            }
        ],
        SubtitleProfiles: [
            { Format: 'vtt', Method: 'External' },
            { Format: 'pgssub', Method: 'Embed' },
            { Format: 'ass', Method: 'External' }
        ],
        TranscodingProfiles: [
            { Container: 'ts', Type: 'Video', VideoCodec: 'h264', AudioCodec: 'aac' }
        ]
    };
}

function makeAdvice(overrides: Partial<AdviceResponse> = {}): AdviceResponse {
    return {
        device_id: 'dev-1',
        advice_version: 1,
        advice_active: true,
        role: 'jelly_leon_web',
        rules: [],
        options: {},
        probe_requested: false,
        ...overrides
    };
}

function makeRule(overrides: Partial<AdviceRule>): AdviceRule {
    return {
        rule_id: 'r-1',
        kind: 'restrict',
        scope: {},
        effect: {},
        state: 'actief',
        source: 'probe',
        ...overrides
    };
}

describe('Jelly Leon: adviesregels samenvoegen met DeviceProfile (B03-065)', () => {
    it('bevestigt verruimende enable-regels uitsluitend met status bevestigd/actief én beslisser user/admin', () => {
        expect(isConfirmedEnableRule(makeRule({
            kind: 'enable',
            state: 'bevestigd',
            decided_role: 'user'
        }))).toBe(true);
        expect(isConfirmedEnableRule(makeRule({
            kind: 'enable',
            state: 'actief',
            decided_role: 'admin'
        }))).toBe(true);

        expect(isConfirmedEnableRule(makeRule({
            kind: 'enable',
            state: 'voorgesteld',
            decided_role: 'admin'
        }))).toBe(false);
        expect(isConfirmedEnableRule(makeRule({
            kind: 'enable',
            state: 'bevestigd',
            decided_role: null
        }))).toBe(false);
        expect(isConfirmedEnableRule(makeRule({
            kind: 'enable',
            state: 'ingetrokken',
            decided_role: 'user'
        }))).toBe(false);
        expect(isConfirmedEnableRule(makeRule({
            kind: 'restrict',
            state: 'bevestigd',
            decided_role: 'admin'
        }))).toBe(false);
    });

    it('negeert onbevestigde verruiming en losse verruimingsopties (negatieve casus c)', () => {
        const builder = vi.fn<ProfileBuilderFn>((opts?: Record<string, unknown>) => makeBaseProfile(opts));
        const buildProfile = (b: ProfileBuilderFn = builder) => b({ audioChannels: 6 });

        const advice = makeAdvice({
            options: { supportsDolbyVision: true, supportsHdr10: true },
            rules: [
                makeRule({
                    rule_id: 'r-unconfirmed',
                    kind: 'enable',
                    state: 'voorgesteld',
                    decided_role: null,
                    effect: { options: { supportsDolbyVision: true, supportsHdr10: true } }
                }),
                makeRule({
                    rule_id: 'r-stale',
                    kind: 'enable',
                    state: 'te_herbevestigen',
                    decided_role: 'user',
                    effect: { options: { supportsDolbyVision: true } }
                })
            ]
        });

        expect(extractEffectiveOptions(advice)).toEqual({});
        expect(mergeAdviceIntoProfile({ advice, profileBuilder: builder, buildProfile })).toBeUndefined();
        expect(builder).not.toHaveBeenCalled();
    });

    it('past bevestigde verruiming toe maar laat restrictie altijd winnen van verruiming', () => {
        const builder = vi.fn<ProfileBuilderFn>((opts?: Record<string, unknown>) => makeBaseProfile(opts));
        const buildProfile = (b: ProfileBuilderFn = builder) => b({ audioChannels: 6 });

        const advice = makeAdvice({
            rules: [
                makeRule({
                    rule_id: 'r-enable',
                    kind: 'enable',
                    state: 'bevestigd',
                    decided_role: 'admin',
                    effect: { options: { supportsDolbyVision: true, supportsHdr10: true } }
                }),
                makeRule({
                    rule_id: 'r-restrict',
                    kind: 'restrict',
                    state: 'actief',
                    effect: { options: { supportsHdr10: false } }
                })
            ]
        });

        const result = mergeAdviceIntoProfile({ advice, profileBuilder: builder, buildProfile });
        expect(builder).toHaveBeenCalledWith({
            audioChannels: 6,
            supportsDolbyVision: true,
            supportsHdr10: false
        });
        expect(result?.DirectPlayProfiles?.[0]?.VideoCodec).toContain('dvh1');
        const rangeCond = result?.CodecProfiles?.find(cp => cp.Codec === 'hevc')?.Conditions[0];
        expect(rangeCond?.Value).toBe('SDR|HLG|DOVI|DOVIWithHDR10');
    });

    it('beperkt codecs, ondertiteling en audiokanalen zonder het upstreamprofiel te muteren', () => {
        const upstream = Object.freeze(makeBaseProfile({ audioChannels: 8 }));
        const builder = vi.fn<ProfileBuilderFn>(() => upstream as DeviceProfileLike);
        const buildProfile = (b: ProfileBuilderFn = builder) => b({ audioChannels: 8 });

        const advice = makeAdvice({
            options: {
                supportsDts: false,
                supportsTrueHd: false,
                enablePgsRender: false,
                supportsDolbyVision: false,
                maxAudioChannels: 2
            }
        });

        const merged = mergeAdviceIntoProfile({ advice, profileBuilder: builder, buildProfile });
        expect(builder).toHaveBeenCalledWith({
            audioChannels: 8,
            supportsDts: false,
            supportsTrueHd: false,
            enablePgsRender: false,
            supportsDolbyVision: false
        });
        expect(merged?.DirectPlayProfiles?.[0]?.AudioCodec).toBe('aac,ac3,eac3');
        expect(merged?.DirectPlayProfiles?.[1]?.AudioCodec).toBe('mp3,flac');
        expect(merged?.SubtitleProfiles?.map(s => s.Format)).toEqual([ 'vtt', 'ass' ]);

        const audioChannelProfiles = (merged?.CodecProfiles ?? []).filter(
            cp => cp.Conditions.some(c => c.Property === 'AudioChannels' && c.Value === '2')
        );
        expect(audioChannelProfiles.map(cp => cp.Type)).toEqual([ 'Audio', 'VideoAudio' ]);

        const rangeCond = merged?.CodecProfiles?.find(cp => cp.Codec === 'hevc')?.Conditions[0];
        expect(rangeCond?.Value).toBe('SDR|HDR10|HDR10Plus|HLG');
    });

    it('past direct_play deny, prefer en geldige codec_conditions aan zonder SDR weg te gooien', () => {
        const builder = vi.fn<ProfileBuilderFn>(() => makeBaseProfile());
        const buildProfile = (b: ProfileBuilderFn = builder) => b({});

        const advice = makeAdvice({
            rules: [
                makeRule({
                    rule_id: 'r-audio-deny',
                    scope: { container: 'mkv', audio_codec: 'eac3' },
                    effect: { direct_play: 'deny' }
                }),
                makeRule({
                    rule_id: 'r-remux',
                    scope: { container: 'mp4' },
                    effect: { prefer: 'remux' }
                }),
                makeRule({
                    rule_id: 'r-sdr-protect',
                    scope: { video_range: 'SDR' },
                    effect: { direct_play: 'deny' }
                }),
                makeRule({
                    rule_id: 'r-conds',
                    scope: { video_codec: 'hevc', container: 'mkv' },
                    effect: {
                        codec_conditions: [
                            { Condition: 'LessThanEqual', Property: 'Width', Value: '1920', IsRequired: true },
                            { Condition: 'InvalidOp' as never, Property: 'Width', Value: '1280' }
                        ]
                    }
                })
            ]
        });

        const merged = mergeAdviceIntoProfile({ advice, profileBuilder: builder, buildProfile });
        const mkvProfile = merged?.DirectPlayProfiles?.find(p => p.Container === 'mkv');
        expect(mkvProfile?.AudioCodec).toBe('aac,ac3,dts,dca,truehd');
        expect(merged?.DirectPlayProfiles?.find(p => p.Container === 'mp4')).toBeUndefined();

        const addedProfile = merged?.CodecProfiles?.find(
            cp => cp.Codec === 'hevc' && cp.Container === 'mkv'
        );
        expect(addedProfile?.Conditions).toEqual([
            { Condition: 'LessThanEqual', Property: 'Width', Value: '1920', IsRequired: true }
        ]);
    });

    it('geeft undefined terug bij advice_active: false', () => {
        const builder = vi.fn<ProfileBuilderFn>(() => makeBaseProfile());
        const buildProfile = (b: ProfileBuilderFn = builder) => b({});
        const advice = makeAdvice({
            advice_active: false,
            options: { supportsDts: false }
        });

        expect(mergeAdviceIntoProfile({ advice, profileBuilder: builder, buildProfile })).toBeUndefined();
        expect(builder).not.toHaveBeenCalled();
    });
});
/* eslint-enable @typescript-eslint/naming-convention */
