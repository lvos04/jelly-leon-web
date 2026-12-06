/* eslint-disable @typescript-eslint/naming-convention -- E3/E4/E5-velden zijn snake_case */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { adviceAnsweredFor } from 'jelly-leon/deviceProfile/deviceProfileHook';
import { LABEL_CLASS, PlaybackController, targetCodec, TOAST_CLASS } from 'plugins/jellyLeon/playback/controller';
import { resetPlaybackStateForTests, setPluginActive } from 'plugins/jellyLeon/playback/state';
import { STALL_MS } from 'plugins/jellyLeon/playback/stall';
import { PB_STRINGS } from 'plugins/jellyLeon/playback/strings';
import Events from 'utils/events';

vi.mock('jelly-leon/deviceProfile/deviceProfileHook', () => ({ adviceAnsweredFor: vi.fn(() => true) }));

const stops: (() => void)[] = [];

type Req = { type: string, url: string, data?: string, headers?: Record<string, string> };

function setup(opts: { method?: string, explain?: () => Promise<unknown>, syncPlay?: boolean, psid?: string | null } = {}) {
    const player = { isLocalPlayer: true, id: 'htmlvideoplayer' };
    let method = opts.method ?? 'DirectPlay';
    let psid: string | null = opts.psid === undefined ? 'ps-1' : opts.psid;
    const manager = {
        getPlayers: vi.fn(() => [ { isLocalPlayer: false, id: 'chromecast' }, player ]),
        playMethod: vi.fn(() => method),
        playSessionId: vi.fn(() => psid),
        currentItem: vi.fn(() => ({ Id: 'item-1', ServerId: 's1', Name: 'Geheime titel', Path: '/media/films/geheim.mkv' })),
        currentMediaSource: vi.fn(() => ({ Id: 'src-1', Path: '/media/films/geheim.mkv', TranscodingUrl: '/videos/x/master.m3u8?VideoCodec=h264,hevc' }))
    };
    const requests: Req[] = [];
    const apiClient = {
        serverId: () => 's1',
        getUrl: (p: string) => `/${p}`,
        fetch: vi.fn((req: Req) => {
            requests.push(req);
            if (req.url.includes('/explain')) return opts.explain ? opts.explain() : Promise.reject(new Response('', { status: 404 }));
            return Promise.resolve({});
        })
    };
    const errors: unknown[] = [];
    Events.on(player, 'error', (_e: unknown, err: unknown) => errors.push(err));
    const deps = {
        manager,
        events: Events as never,
        getApiClient: vi.fn(() => apiClient as never),
        isSyncPlayActive: vi.fn(() => opts.syncPlay === true),
        showDetails: vi.fn(),
        notify: vi.fn()
    };
    stops.push(new PlaybackController(deps).start(manager, document));

    const elem = document.createElement('video');
    elem.className = 'htmlvideoplayer';
    let paused = true;
    Object.defineProperty(elem, 'paused', { get: () => paused });
    const fire = (type: string) => elem.dispatchEvent(new Event(type));
    elem.pause = vi.fn(() => {
        paused = true;
        fire('pause');
    });
    document.body.appendChild(elem);

    return {
        player, manager, apiClient, requests, errors, deps, elem, fire,
        setMethod: (m: string) => {
            method = m;
        },
        setPsid: (p: string | null) => {
            psid = p;
        },
        load() {
            fire('loadstart');
        },
        play() {
            paused = false;
            fire('play');
        },
        userPause() {
            paused = true;
            fire('pause');
        },
        progress(t: number) {
            elem.currentTime = t;
            fire('timeupdate');
        },
        started() {
            Events.trigger(manager, 'playbackstart', [ player, {} ]);
        },
        osd(open: boolean) {
            Events.trigger(document, 'SHOW_VIDEO_OSD', [ open ]);
        },
        outcomes: () => requests.filter(r => r.url.endsWith('/playback/outcomes')).map(r => JSON.parse(r.data ?? '{}'))
    };
}

beforeEach(() => {
    vi.useFakeTimers();
    resetPlaybackStateForTests();
    setPluginActive(true);
    vi.mocked(adviceAnsweredFor).mockReturnValue(true);
    document.body.innerHTML = '';
});

afterEach(() => {
    for (const stop of stops.splice(0)) stop();
    vi.useRealTimers();
});

describe('terugval na een stall (bestaande upstream-terugval via het error-event van de speler)', () => {
    it('should trigger the upstream fallback once, report E3 "stall" and show the W3 message', async () => {
        const t = setup();
        t.load();
        t.play();
        t.started();
        t.progress(1);
        await vi.advanceTimersByTimeAsync(STALL_MS);

        expect(t.errors).toEqual([ { type: 'MEDIA_DECODE_ERROR' } ]);
        expect(t.outcomes()).toEqual([ expect.objectContaining({
            play_session_id: 'ps-1', item_id: 'item-1', media_source_id: 'src-1', method: 'DirectPlay', outcome: 'stall', stall_ms: STALL_MS
        }) ]);
        const toast = document.querySelector(`.${TOAST_CLASS}`);
        expect(toast?.textContent).toContain(PB_STRINGS.fallbackToast);
        expect([ ...toast!.querySelectorAll('button') ].map(b => b.textContent)).toEqual([ 'Details', 'Dit klopt niet' ]);
        const headers = t.requests.find(r => r.url.endsWith('/outcomes'))?.headers;
        expect(headers?.['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);

        // Geen tweede terugval in dezelfde afspeelsessie.
        t.load();
        t.play();
        await vi.advanceTimersByTimeAsync(STALL_MS);
        expect(t.errors).toHaveLength(1);
    });

    it('should report E3 "ok" with fallback_from once the next method plays', async () => {
        const t = setup();
        t.load();
        t.play();
        t.started();
        await vi.advanceTimersByTimeAsync(STALL_MS);
        t.setMethod('Transcode');
        t.load();
        t.play();
        t.fire('playing');
        await vi.advanceTimersByTimeAsync(0);
        expect(t.outcomes().at(-1)).toMatchObject({ method: 'Transcode', outcome: 'ok', fallback_from: 'DirectPlay' });
    });

    it('should pause first when the start hangs in play(), then fall back on playbackstart', async () => {
        const t = setup({ method: 'DirectStream' });
        t.load();
        t.play();
        await vi.advanceTimersByTimeAsync(STALL_MS);
        expect(t.elem.pause).toHaveBeenCalledTimes(1);
        expect(t.errors).toEqual([]);
        t.started();
        expect(t.errors).toEqual([ { type: 'MEDIA_DECODE_ERROR' } ]);
        expect(t.outcomes()[0]).toMatchObject({ method: 'DirectStream', outcome: 'stall' });
    });

    it('should not fall back from Transcode (no next method) but still report the stall', async () => {
        const t = setup({ method: 'Transcode' });
        t.load();
        t.play();
        t.started();
        await vi.advanceTimersByTimeAsync(STALL_MS);
        expect(t.errors).toEqual([]);
        expect(document.querySelector(`.${TOAST_CLASS}`)).toBeNull();
        expect(t.outcomes()[0]).toMatchObject({ method: 'Transcode', outcome: 'stall' });
    });

    it('should not show the message in a Watch Together group, but still fall back', async () => {
        const t = setup({ syncPlay: true });
        t.load();
        t.play();
        t.started();
        await vi.advanceTimersByTimeAsync(STALL_MS);
        expect(t.errors).toHaveLength(1);
        expect(document.querySelector(`.${TOAST_CLASS}`)).toBeNull();
    });

    it('(d) should not fall back or report when the user pauses or seeks', async () => {
        const t = setup();
        t.load();
        t.play();
        t.started();
        t.progress(1);
        t.userPause();
        await vi.advanceTimersByTimeAsync(STALL_MS * 5);
        t.play();
        t.progress(2);
        Object.defineProperty(t.elem, 'seeking', { configurable: true, get: () => true });
        t.fire('seeking');
        await vi.advanceTimersByTimeAsync(STALL_MS * 5);
        expect(t.errors).toEqual([]);
        expect(t.outcomes()).toEqual([]);
        expect(document.querySelector(`.${TOAST_CLASS}`)).toBeNull();
    });

    it('"Details" should open Playback Info', async () => {
        const t = setup();
        t.load();
        t.play();
        t.started();
        await vi.advanceTimersByTimeAsync(STALL_MS);
        document.querySelectorAll<HTMLButtonElement>(`.${TOAST_CLASS} button`)[0].click();
        expect(t.deps.showDetails).toHaveBeenCalledTimes(1);
        expect(document.querySelector(`.${TOAST_CLASS}`)).toBeNull();
    });

    it('should report Direct Play without an upstream PlaySessionId under an own id per source (12.4 sets none)', async () => {
        const t = setup({ psid: null });
        t.load();
        t.play();
        await vi.advanceTimersByTimeAsync(STALL_MS);
        const stall = t.outcomes()[0];
        expect(stall).toMatchObject({ method: 'DirectPlay', outcome: 'stall' });
        expect(stall.play_session_id).toMatch(/^jlw-[0-9a-f-]{36}$/);
        // Terugval: de omgezette bron heeft wel een PlaySessionId van de server; "Dit klopt niet" hoort daar dan bij.
        t.started();
        t.setMethod('Transcode');
        t.setPsid('ps-server');
        t.load();
        t.play();
        t.fire('playing');
        document.querySelectorAll<HTMLButtonElement>(`.${TOAST_CLASS} button`)[1].click();
        await vi.advanceTimersByTimeAsync(0);
        expect(t.outcomes()[1]).toMatchObject({ play_session_id: 'ps-server', method: 'Transcode', outcome: 'ok', fallback_from: 'DirectPlay' });
        const feedback = t.requests.filter(r => r.url.endsWith('/playback/feedback'));
        expect(JSON.parse(feedback[0].data!)).toEqual({ play_session_id: 'ps-server', aspect: 'picture', verdict: 'problem' });
    });

    it('(e) "Dit klopt niet" sends E4 with only the server-issued session id, never a title or file name', async () => {
        const t = setup();
        t.load();
        t.play();
        t.started();
        await vi.advanceTimersByTimeAsync(STALL_MS);
        document.querySelectorAll<HTMLButtonElement>(`.${TOAST_CLASS} button`)[1].click();
        await vi.advanceTimersByTimeAsync(0);
        const feedback = t.requests.filter(r => r.url.endsWith('/playback/feedback'));
        expect(feedback).toHaveLength(1);
        expect(feedback[0]).toMatchObject({ type: 'POST', contentType: 'application/json' });
        expect(JSON.parse(feedback[0].data!)).toEqual({ play_session_id: 'ps-1', aspect: 'picture', verdict: 'problem' });
        const everything = JSON.stringify(t.requests);
        expect(everything).not.toContain('Geheime titel');
        expect(everything).not.toContain('geheim.mkv');
        expect(t.deps.notify).toHaveBeenCalledWith(PB_STRINGS.feedbackSent);
    });

    it('(a) module off or stock server: no fallback by the plugin, no message, no label and no request', async () => {
        vi.mocked(adviceAnsweredFor).mockReturnValue(false);
        const t = setup({ explain: () => Promise.resolve({ quality_label: { code: 'subtitle_burned_in' } }) });
        t.load();
        t.play();
        t.started();
        await vi.advanceTimersByTimeAsync(STALL_MS);
        t.setMethod('Transcode');
        t.osd(true);
        t.fire('playing');
        await vi.advanceTimersByTimeAsync(0);
        expect(t.errors).toEqual([]);
        expect(t.requests).toEqual([]);
        expect(document.querySelector(`.${TOAST_CLASS}`)).toBeNull();
        expect(document.querySelector(`.${LABEL_CLASS}`)).toBeNull();
    });

    it('(a) plugin not loaded (config.json without the plugin): nothing at all', async () => {
        setPluginActive(false);
        const t = setup();
        t.load();
        t.play();
        t.started();
        await vi.advanceTimersByTimeAsync(STALL_MS);
        expect(t.errors).toEqual([]);
        expect(t.requests).toEqual([]);
    });

    it('(c) a forced error in fork code keeps the player events and the OSD working', async () => {
        const t = setup();
        t.manager.getPlayers.mockImplementation(() => {
            throw new Error('kapot');
        });
        const upstreamOsd = vi.fn();
        Events.on(document, 'SHOW_VIDEO_OSD', upstreamOsd);
        const upstreamStart = vi.fn();
        Events.on(t.manager, 'playbackstart', upstreamStart);
        t.load();
        t.play();
        expect(() => t.started()).not.toThrow();
        expect(() => t.osd(true)).not.toThrow();
        await vi.advanceTimersByTimeAsync(STALL_MS);
        expect(() => t.fire('playing')).not.toThrow();
        expect(upstreamOsd).toHaveBeenCalledWith(expect.anything(), true);
        expect(upstreamStart).toHaveBeenCalledTimes(1);
    });
});

describe('kwaliteitslabel in de OSD (W1, BG-29 a)', () => {
    it('should show the W1 label while the OSD is open for a deviating session, and remove it on close', async () => {
        const t = setup({ method: 'Transcode', explain: () => Promise.resolve({ quality_label: { code: 'software_transcode' }, combination: { max_height: 1080 }, hardware: { acceleration: 'none' } }) });
        t.osd(true);
        await vi.advanceTimersByTimeAsync(0);
        const label = document.querySelector(`.${LABEL_CLASS}`);
        expect(label?.textContent).toBe('Omgezet: 1080p H.264 (software)');
        expect(t.requests[0].url).toBe('/media/v1/playback/sessions/ps-1/explain');
        (label as HTMLButtonElement).click();
        expect(t.deps.showDetails).toHaveBeenCalled();
        t.osd(false);
        expect(document.querySelector(`.${LABEL_CLASS}`)).toBeNull();
    });

    it('should show no label for the original (server says null) and make no request for Direct Play', async () => {
        const t = setup({ method: 'DirectStream', explain: () => Promise.resolve({ quality_label: null }) });
        t.osd(true);
        await vi.advanceTimersByTimeAsync(0);
        expect(document.querySelector(`.${LABEL_CLASS}`)).toBeNull();
        t.setMethod('DirectPlay');
        t.osd(false);
        t.osd(true);
        await vi.advanceTimersByTimeAsync(20_000);
        expect(t.requests).toHaveLength(1);
    });

    it('should show grey "Kwaliteit onbekend" when E5 fails, and nothing on 404', async () => {
        const t = setup({ method: 'Transcode', explain: () => Promise.reject(new Response('{}', { status: 500 })) });
        t.osd(true);
        await vi.advanceTimersByTimeAsync(0);
        const label = document.querySelector(`.${LABEL_CLASS}`);
        expect(label?.textContent).toBe('Kwaliteit onbekend');
        expect(label?.classList.contains(`${LABEL_CLASS}-unknown`)).toBe(true);

        for (const stop of stops.splice(0)) stop();
        resetPlaybackStateForTests();
        setPluginActive(true);
        document.body.innerHTML = '';
        const u = setup({ method: 'Transcode' });
        u.osd(true);
        await vi.advanceTimersByTimeAsync(0);
        expect(document.querySelector(`.${LABEL_CLASS}`)).toBeNull();
    });

    it('should read the target codec from the upstream TranscodingUrl', () => {
        expect(targetCodec('/videos/x/master.m3u8?VideoCodec=h264,hevc&AudioCodec=aac')).toBe('h264');
        expect(targetCodec('/videos/x/stream.mkv')).toBeUndefined();
        expect(targetCodec(undefined)).toBeUndefined();
    });
});
/* eslint-enable @typescript-eslint/naming-convention */
