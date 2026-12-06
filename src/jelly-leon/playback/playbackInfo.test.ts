/* eslint-disable @typescript-eslint/naming-convention -- Jellyfin- en E5-velden */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { playbackManager } from 'components/playback/playbackmanager';
import { adviceAnsweredFor } from 'jelly-leon/deviceProfile/deviceProfileHook';
import { ServerConnections } from 'lib/jellyfin-apiclient';
import { appendJellyLeonInfo } from 'plugins/jellyLeon/playback/playbackInfo';
import { resetPlaybackStateForTests, setPluginActive } from 'plugins/jellyLeon/playback/state';

vi.mock('lib/jellyfin-apiclient', () => ({ ServerConnections: { getApiClient: vi.fn(), currentApiClient: vi.fn() } }));
vi.mock('components/playback/playbackmanager', () => ({
    playbackManager: { playSessionId: vi.fn(() => 'ps-1'), currentItem: vi.fn(() => ({ ServerId: 's1' })) }
}));
vi.mock('jelly-leon/deviceProfile/deviceProfileHook', () => ({ adviceAnsweredFor: vi.fn(() => true) }));

const UPSTREAM = [ { label: 'Codecs', value: 'H264' }, { label: 'Redenen', value: 'Container' } ];

function apiClient(fetchImpl: (req?: unknown) => Promise<unknown>) {
    return { serverId: () => 's1', getUrl: (p: string) => `/${p}`, fetch: vi.fn((req?: unknown) => fetchImpl(req)) };
}

const PLAYER = { id: 'htmlvideoplayer' };

// De serversessie (/Sessions) heeft geen PlaySessionId; die komt van de lokale speler.
function session() {
    return { ServerId: 's1' };
}

async function render(client: ReturnType<typeof apiClient>) {
    vi.mocked(ServerConnections.getApiClient).mockReturnValue(client as never);
    const first = [ ...UPSTREAM ];
    appendJellyLeonInfo(first, session(), PLAYER);
    await vi.waitFor(() => expect(client.fetch).toHaveBeenCalled());
    await new Promise(r => setTimeout(r, 0));
    const second = [ ...UPSTREAM ];
    appendJellyLeonInfo(second, session(), PLAYER);
    return { first, second };
}

function response(status: number, body: unknown = {}) {
    return Object.assign(new Response(JSON.stringify(body), { status }), {});
}

beforeEach(() => {
    vi.mocked(playbackManager.playSessionId).mockReturnValue('ps-1');
    resetPlaybackStateForTests();
    setPluginActive(true);
    vi.mocked(adviceAnsweredFor).mockReturnValue(true);
});

afterEach(() => {
    vi.useRealTimers();
});

describe('H-PLAYBACKINFO: blok "Jelly Leon" (JLW-0009)', () => {
    it('should show "Gegevens ophalen…" first and the E5 explanation on the next render', async () => {
        const client = apiClient(() => Promise.resolve({ method: 'Transcode', role: 'jelly_leon_web', reasons_nl: [ 'Je apparaat kan deze geluidscodec niet afspelen.' ] }));
        const { first, second } = await render(client);
        expect(first.slice(2)).toEqual([ { label: '<b>Jelly Leon</b>', value: 'Gegevens ophalen…' } ]);
        expect(second.slice(0, 2)).toEqual(UPSTREAM);
        expect(second.slice(2).map(r => r.label)).toEqual([ '<b>Jelly Leon</b>', 'Rol van deze client', 'Methode', 'Redenen', 'Node' ]);
        expect(client.fetch.mock.calls[0][0]).toMatchObject({ type: 'GET', url: '/media/v1/playback/sessions/ps-1/explain' });
    });

    it('should show a Dutch error with trace_id on a 500', async () => {
        const client = apiClient(() => Promise.reject(response(500, { trace_id: 'abc-1' })));
        const { second } = await render(client);
        expect(second.slice(2)).toEqual([
            { label: '<b>Jelly Leon</b>', value: '' },
            { label: 'Uitleg nu niet op te halen', value: 'trace_id abc-1' }
        ]);
    });

    it.each([ 404, 501 ])('(b) E5 %i: Playback Info shows the upstream block unchanged', async status => {
        const client = apiClient(() => Promise.reject(response(status)));
        const { second } = await render(client);
        expect(second).toEqual(UPSTREAM);
    });

    it('(b) E5 time-out: Playback Info shows the upstream block unchanged', async () => {
        vi.useFakeTimers();
        const client = apiClient(() => new Promise(() => { /* hangt */ }));
        vi.mocked(ServerConnections.getApiClient).mockReturnValue(client as never);
        appendJellyLeonInfo([ ...UPSTREAM ], session(), PLAYER);
        await vi.advanceTimersByTimeAsync(3001);
        const after = [ ...UPSTREAM ];
        appendJellyLeonInfo(after, session(), PLAYER);
        expect(after).toEqual(UPSTREAM);
    });

    it('(a) plugin not loaded via config.json: no block and no request', () => {
        setPluginActive(false);
        const client = apiClient(() => Promise.resolve({}));
        vi.mocked(ServerConnections.getApiClient).mockReturnValue(client as never);
        const stats = [ ...UPSTREAM ];
        appendJellyLeonInfo(stats, session(), PLAYER);
        expect(stats).toEqual(UPSTREAM);
        expect(client.fetch).not.toHaveBeenCalled();
    });

    it('(a) module off or stock server (E1 never answered): no block and no request', () => {
        vi.mocked(adviceAnsweredFor).mockReturnValue(false);
        const client = apiClient(() => Promise.resolve({}));
        vi.mocked(ServerConnections.getApiClient).mockReturnValue(client as never);
        const stats = [ ...UPSTREAM ];
        appendJellyLeonInfo(stats, session(), PLAYER);
        expect(stats).toEqual(UPSTREAM);
        expect(client.fetch).not.toHaveBeenCalled();
    });

    it('should show nothing without a local player or PlaySessionId (Direct Play in 12.4 has none)', () => {
        const client = apiClient(() => Promise.resolve({}));
        vi.mocked(ServerConnections.getApiClient).mockReturnValue(client as never);
        const stats = [ ...UPSTREAM ];
        appendJellyLeonInfo(stats, session(), undefined);
        vi.mocked(playbackManager.playSessionId).mockReturnValue(null as never);
        appendJellyLeonInfo(stats, session(), PLAYER);
        expect(stats).toEqual(UPSTREAM);
        expect(client.fetch).not.toHaveBeenCalled();
    });

    it('(c) a forced error in fork code leaves Playback Info as upstream and never throws', () => {
        vi.mocked(ServerConnections.getApiClient).mockImplementation(() => {
            throw new Error('kapot');
        });
        const stats = [ ...UPSTREAM ];
        expect(() => appendJellyLeonInfo(stats, session(), PLAYER)).not.toThrow();
        expect(stats).toEqual(UPSTREAM);
        expect(() => appendJellyLeonInfo(null as never, null as never, null)).not.toThrow();
    });
});
/* eslint-enable @typescript-eslint/naming-convention */
