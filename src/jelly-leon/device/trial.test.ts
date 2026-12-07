/* eslint-disable @typescript-eslint/naming-convention -- velden van de server-API en van Jellyfin */
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('utils/dashboard', () => ({ default: { navigate: vi.fn(), capabilities: () => ({}) } }));
vi.mock('lib/globalize', () => ({ default: { translate: (key: string) => key } }));
vi.mock('components/layoutManager', () => ({ default: { tv: false, desktop: false, mobile: false } }));
vi.mock('scripts/settings/webSettings', () => ({ getMultiServer: () => Promise.resolve(false) }));
vi.mock('components/htmlMediaHelper', () => ({ enableHlsJsPlayer: () => false }));

import { resetDeviceProfileStateForTests, setTrialRule } from 'jelly-leon/deviceProfile/deviceProfileHook';

import { DV_ITEM, fakeApiClient, response, rule } from './testUtils';
import {
    combinationOf,
    findTrialTitles,
    inScope,
    playTrial,
    reportTrial,
    TRIAL_PLAY_MS,
    TRIAL_START_TIMEOUT_MS,
    type EventsLike,
    type ManagerLike
} from './trial';

/** Eenvoudige eventbus zoals `utils/events` (on/off/trigger op een object). */
function fakeEvents() {
    const handlers = new Map<string, Set<(...args: unknown[]) => void>>();
    const events: EventsLike = {
        on: (_t, name, fn) => {
            if (!handlers.has(name)) handlers.set(name, new Set());
            handlers.get(name)?.add(fn);
        },
        off: (_t, name, fn) => {
            handlers.get(name)?.delete(fn);
        }
    };
    const trigger = (name: string, ...args: unknown[]) => {
        for (const fn of Array.from(handlers.get(name) ?? [])) fn({}, ...args);
    };
    const count = () => Array.from(handlers.values()).reduce((n, set) => n + set.size, 0);
    return { events, trigger, count };
}

function fakeManager(method = 'DirectPlay', play: () => Promise<unknown> = () => Promise.resolve()) {
    const manager: ManagerLike & { stop: ReturnType<typeof vi.fn>, play: ReturnType<typeof vi.fn> } = {
        play: vi.fn(play),
        stop: vi.fn(() => Promise.resolve()),
        playMethod: () => method,
        currentMediaSource: () => DV_ITEM.MediaSources[0]
    };
    return manager;
}

afterEach(() => {
    vi.useRealTimers();
    resetDeviceProfileStateForTests();
    setTrialRule(null);
});

describe('Jelly Leon: bevestigingsproef (W5, JLT-42)', () => {
    it('leidt de combinatie af zoals de server (kleine letters, bereik exact) en toetst de scope', () => {
        const combination = combinationOf(DV_ITEM.MediaSources[0]);
        expect(combination).toEqual({
            container: 'mkv', video_codec: 'hevc', video_profile: 'main 10', video_range: 'DOVIWithHDR10',
            dv_profile: 8, audio_codec: 'eac3', audio_channels: 6, max_height: 2160
        });
        expect(inScope({ video_range: 'DOVIWithHDR10', video_codec: 'HEVC' }, combination)).toBe(true);
        expect(inScope({ video_range: 'doviwithhdr10' }, combination)).toBe(false);
        expect(inScope({ audio_codec: 'truehd' }, combination)).toBe(false);
        expect(inScope({}, combination)).toBe(true);
    });

    it('zoekt alleen eigen titels in de scope; (e) geen geschikte titel geeft een lege lijst', async () => {
        const sdr = { Id: 'item-sdr', MediaSources: [ { Container: 'mp4', MediaStreams: [ { Type: 'Video', Codec: 'h264', VideoRangeType: 'SDR' } ] } ] };
        const { apiClient } = fakeApiClient(() => response(200), [ sdr, DV_ITEM ]);
        expect((await findTrialTitles(apiClient, 'user-1', rule())).map(i => i.Id)).toEqual([ 'item-dv' ]);
        const { apiClient: none } = fakeApiClient(() => response(200), [ sdr ]);
        expect(await findTrialTitles(none, 'user-1', rule())).toEqual([]);
    });

    it('speelt 8 s met de kandidaat-regel, stopt dan en haalt de kandidaat-regel altijd weer weg', async () => {
        vi.useFakeTimers();
        const { events, trigger, count } = fakeEvents();
        const manager = fakeManager();
        const done = playTrial(DV_ITEM, rule(), manager, events);
        await vi.advanceTimersByTimeAsync(0);
        expect(manager.play).toHaveBeenCalledWith({ items: [ DV_ITEM ], fullscreen: true });
        trigger('playbackstart', {});
        await vi.advanceTimersByTimeAsync(TRIAL_PLAY_MS - 1);
        expect(manager.stop).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        const result = await done;
        expect(result).toEqual({ kind: 'played', method: 'DirectPlay', source: DV_ITEM.MediaSources[0] });
        expect(manager.stop).toHaveBeenCalledTimes(1);
        expect(count()).toBe(0);
    });

    it('S-G4-41: een start na 25 s geeft geen "error" bij 30 s', async () => {
        vi.useFakeTimers();
        const { events, trigger } = fakeEvents();
        const manager = fakeManager();
        const done = playTrial(DV_ITEM, rule(), manager, events);
        await vi.advanceTimersByTimeAsync(25_000);
        trigger('playbackstart', {});
        await vi.advanceTimersByTimeAsync(TRIAL_START_TIMEOUT_MS - 25_000 + 1);
        await vi.advanceTimersByTimeAsync(TRIAL_PLAY_MS);
        expect((await done).kind).toBe('played');
    });

    it('(d) een fout bij het afspelen, een geweigerde start of geen start binnen de tijd geeft "error"', async () => {
        vi.useFakeTimers();
        const a = fakeEvents();
        const first = playTrial(DV_ITEM, rule(), fakeManager(), a.events);
        a.trigger('playbackstart', {});
        a.trigger('playbackerror', 'mediadecodeerror');
        expect(await first).toEqual({ kind: 'error' });

        const b = fakeEvents();
        const rejected = playTrial(DV_ITEM, rule(), fakeManager('DirectPlay', () => Promise.reject(new Error('x'))), b.events);
        await vi.advanceTimersByTimeAsync(0);
        expect(await rejected).toEqual({ kind: 'error' });

        const c = fakeEvents();
        const silent = playTrial(DV_ITEM, rule(), fakeManager(), c.events);
        await vi.advanceTimersByTimeAsync(TRIAL_START_TIMEOUT_MS);
        expect(await silent).toEqual({ kind: 'error' });
        expect(a.count() + b.count() + c.count()).toBe(0);
    });

    it('stopt de gebruiker zelf vóór 8 s, dan geen uitkomst ("aborted")', async () => {
        vi.useFakeTimers();
        const { events, trigger } = fakeEvents();
        const done = playTrial(DV_ITEM, rule(), fakeManager(), events);
        trigger('playbackstart', {});
        await vi.advanceTimersByTimeAsync(3000);
        trigger('playbackstop', {});
        expect(await done).toEqual({ kind: 'aborted' });
    });

    it('meldt alleen een Direct Play-proef via E3, onder een eigen ID en met de combinatie, zonder titel', async () => {
        const { apiClient, calls } = fakeApiClient(() => response(202, { accepted: true }));
        const id = await reportTrial(apiClient, DV_ITEM, { kind: 'played', method: 'DirectPlay', source: DV_ITEM.MediaSources[0] });
        expect(id).toMatch(/^jlt-[0-9a-f-]{36}$/);
        expect(calls).toHaveLength(1);
        expect(calls[0].url).toContain('media/v1/playback/outcomes');
        expect(calls[0].headers?.['Idempotency-Key']).toBeTruthy();
        const body = JSON.parse(calls[0].data ?? '{}');
        expect(body).toMatchObject({ play_session_id: id, item_id: 'item-dv', media_source_id: 'ms-1', method: 'DirectPlay', outcome: 'ok' });
        expect(body.combination.video_range).toBe('DOVIWithHDR10');
        expect(calls[0].data).not.toContain('Eigen film');

        const transcoded = await reportTrial(apiClient, DV_ITEM, { kind: 'played', method: 'Transcode', source: DV_ITEM.MediaSources[0] });
        expect(transcoded).toBeUndefined();
        expect(calls).toHaveLength(1);
    });
});
/* eslint-enable @typescript-eslint/naming-convention */
