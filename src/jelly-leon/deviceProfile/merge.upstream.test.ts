/* eslint-disable @typescript-eslint/naming-convention -- JSON-contractvelden van module Devices en upstreamprofielen zijn snake_case/PascalCase */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('utils/dashboard', () => ({ default: { navigate: vi.fn(), capabilities: () => ({}) } }));
vi.mock('scripts/settings/webSettings', () => ({ getMultiServer: () => Promise.resolve(false) }));
vi.mock('lib/globalize', () => ({ default: { translate: (key: string) => key } }));

import profileBuilder from 'scripts/browserDeviceProfile';

import { mergeAdviceIntoProfile } from './merge';
import type { AdviceResponse, AdviceRule, DeviceProfileLike, ProfileBuilderFn } from './types';

// Echte upstream-bouwer (geen nepbouwer): bewijst I1, een beperkende of onbevestigde regel maakt niets ruimer.
const buildProfile = (builder: ProfileBuilderFn = profileBuilder as ProfileBuilderFn): DeviceProfileLike => builder({});

function advice(rules: AdviceRule[], options: AdviceResponse['options'] = {}): AdviceResponse {
    return {
        device_id: 'dev-1', advice_version: 1, advice_active: true, role: 'jelly_leon_web',
        rules, options, probe_requested: false
    };
}

function rule(overrides: Partial<AdviceRule>): AdviceRule {
    return { rule_id: 'r', kind: 'restrict', scope: {}, effect: {}, state: 'actief', source: 'probe', ...overrides };
}

const ranges = (p: DeviceProfileLike): string[] => (p.CodecProfiles ?? [])
    .flatMap(cp => cp.Conditions.filter(c => c.Property === 'VideoRangeType').map(c => `${cp.Codec}:${c.Value}`));
const channels = (p: DeviceProfileLike): string[] => (p.TranscodingProfiles ?? [])
    .map(t => String(t.MaxAudioChannels));

function merge(a: AdviceResponse): DeviceProfileLike | undefined {
    return mergeAdviceIntoProfile({ advice: a, profileBuilder: profileBuilder as ProfileBuilderFn, buildProfile });
}

beforeEach(() => {
    vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('probably');
});

describe('samenvoegen met de echte browserDeviceProfile (I1)', () => {
    it('een restrict-regel met maxAudioChannels 8 verruimt MaxAudioChannels nooit', () => {
        const upstream = buildProfile();
        const merged = merge(advice([ rule({ effect: { options: { maxAudioChannels: 8 } } }) ]));
        expect(new Set(channels(upstream)).size).toBeGreaterThan(0);
        // Eerst geen wijziging nodig: het resultaat mag het upstreamprofiel niet ruimer maken.
        expect(channels(merged ?? upstream)).toEqual(channels(upstream));
    });

    it('een restrict-regel met maxAudioChannels 2 verlaagt MaxAudioChannels tot 2', () => {
        const merged = merge(advice([ rule({ effect: { options: { maxAudioChannels: 2 } } }) ]));
        expect(new Set(channels(merged!))).toEqual(new Set([ '2' ]));
    });

    it('een bevestigde HDR10-regel zet HLG niet aan zonder eigen bevestigde HLG-regel', () => {
        const upstream = buildProfile();
        expect(ranges(upstream).join()).not.toContain('HLG');
        const merged = merge(advice([
            rule({ kind: 'enable', state: 'bevestigd', decided_role: 'user', effect: { options: { supportsHdr10: true } } })
        ]));
        expect(ranges(merged!).join()).toContain('HDR10');
        expect(ranges(merged!).join()).not.toContain('HLG');
    });

    it('een bevestigde HDR10- en HLG-regel samen zet HLG wel aan', () => {
        const merged = merge(advice([
            rule({ kind: 'enable', state: 'bevestigd', decided_role: 'user', effect: { options: { supportsHdr10: true } } }),
            rule({ rule_id: 'h', kind: 'enable', state: 'bevestigd', decided_role: 'user', effect: { options: { supportsHlg: true } } })
        ]));
        expect(ranges(merged!).join()).toContain('HLG');
    });

    it('alleen beperkende en onbevestigde regels maken geen enkel veld ruimer', () => {
        const upstream = buildProfile();
        const merged = merge(advice([
            rule({ effect: { options: { maxAudioChannels: 8, supportsDts: false } } }),
            rule({ rule_id: 'u', kind: 'enable', state: 'voorgesteld', decided_role: null, effect: { options: { supportsHdr10: true, supportsDolbyVision: true } } })
        ], { supportsHlg: true, maxAudioChannels: 16 }));
        const result = merged ?? upstream;
        expect(channels(result)).toEqual(channels(upstream));
        expect(ranges(result)).toEqual(ranges(upstream));
        const containers = (p: DeviceProfileLike): string[] => (p.DirectPlayProfiles ?? []).flatMap(d => (d.Container ?? '').split(','));
        const codecs = (p: DeviceProfileLike): string[] => (p.DirectPlayProfiles ?? []).flatMap(d => `${d.AudioCodec ?? ''},${d.VideoCodec ?? ''}`.split(','));
        expect(containers(upstream)).toEqual(expect.arrayContaining(containers(result)));
        expect(codecs(upstream)).toEqual(expect.arrayContaining(codecs(result)));
    });
});
/* eslint-enable @typescript-eslint/naming-convention */
