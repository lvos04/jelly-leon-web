/* eslint-disable @typescript-eslint/naming-convention -- de JSON-velden van de server-API (E1, E10) zijn snake_case */
import type { ApiClient } from 'jellyfin-apiclient';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import Events from 'utils/events';

import { LAG_TOAST_INTERVAL_MS, WatchTogetherController } from 'plugins/jellyLeon/watchTogether/controller';
import { MARKER_KEY, SEED_VALUES, storageKey } from 'plugins/jellyLeon/watchTogether/seed';
import { WT_STRINGS } from 'plugins/jellyLeon/watchTogether/strings';
import { percentile, TelemetryWindowCollector, WINDOW_MS } from 'plugins/jellyLeon/watchTogether/telemetry';

const GROUP = '11111111-1111-4111-8111-111111111111';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

interface Request {
    type: string;
    url: string;
    data?: string;
    headers?: Record<string, string>;
}

function status(code: number) {
    return Promise.reject(Object.assign(new Error(`HTTP ${code}`), { status: code }));
}

function caps(features: Record<string, unknown> = { telemetry: true, sync_seed: true }) {
    return Promise.resolve({ schema_version: '1.0', decorator_active: true, health: 'ok', features });
}

function fakeApi(capabilities: () => Promise<unknown>, telemetry: () => Promise<unknown> = () => Promise.resolve({ status: 204 })) {
    const requests: Request[] = [];
    const api = {
        requests,
        accessToken: () => 'token',
        getUrl: (path: string) => `/${path}`,
        fetch: vi.fn((req: Request) => {
            requests.push(req);
            return req.url.endsWith('/capabilities') ? capabilities() : telemetry();
        })
    };
    return api;
}

function fakeManager(enabled = true) {
    const wrapper = {};
    return {
        enabled,
        wrapper,
        isSyncPlayEnabled() {
            return this.enabled;
        },
        getGroupInfo: () => ({ GroupId: GROUP }),
        getPlayerWrapper: () => Object.assign(wrapper, { player: { id: 'htmlvideoplayer' } })
    };
}

function setup(api: ReturnType<typeof fakeApi> | null, manager = fakeManager()) {
    let clock = Date.UTC(2026, 11, 1, 10, 0, 0);
    const timers: (() => void)[] = [];
    const toast = vi.fn();
    const controller = new WatchTogetherController({
        getApiClient: () => api as unknown as ApiClient,
        getManager: () => manager,
        toast,
        now: () => clock,
        setInterval: fn => timers.push(fn),
        clearInterval: () => timers.splice(0)
    });
    const settingsUpdate = vi.fn();
    Events.on(manager, 'settings-update', settingsUpdate);
    return {
        controller,
        manager,
        toast,
        timers,
        settingsUpdate,
        advance(ms: number) {
            clock += ms;
        }
    };
}

function syncPlayKeys(): string[] {
    return Object.keys(localStorage).filter(k => k.startsWith('syncPlay-')).sort((a, b) => a.localeCompare(b));
}

beforeEach(() => {
    localStorage.clear();
    vi.spyOn(console, 'warn').mockImplementation(() => { /* stil in de test */ });
});

afterEach(() => {
    localStorage.clear();
});

describe('Jelly Leon Watch Together: capabilities sturen het zaad', () => {
    it('should seed when the module offers sync_seed and let the SyncPlay core reload its settings', async () => {
        const t = setup(fakeApi(() => caps()));

        await t.controller.refresh();

        expect(localStorage.getItem('syncPlay-minDelaySpeedToSync')).toBe(SEED_VALUES.minDelaySpeedToSync);
        expect(localStorage.getItem(MARKER_KEY)).not.toBeNull();
        expect(t.settingsUpdate).toHaveBeenCalledTimes(1);
    });

    it.each([ 404, 501 ])('(c) should revert to upstream behaviour when capabilities answer %i', async code => {
        const t = setup(fakeApi(() => caps()));
        await t.controller.refresh();
        localStorage.setItem(storageKey('speedToSyncDuration'), '4000'); // de gebruiker
        const t2 = setup(fakeApi(() => status(code)));

        await t2.controller.refresh();

        expect(t2.controller.state).toEqual({ kind: 'off' });
        expect(syncPlayKeys()).toEqual([ 'syncPlay-speedToSyncDuration' ]);
        expect(localStorage.getItem(MARKER_KEY)).toBeNull();
        expect(t2.settingsUpdate).toHaveBeenCalledTimes(1);
        // Geen telemetrie en geen timer tegen een server zonder module (stock).
        expect(t2.timers).toHaveLength(0);
    });

    it('(c) should change nothing on a stock server for a device that was never seeded', async () => {
        localStorage.setItem('syncPlay-enableSyncCorrection', 'true');
        const t = setup(fakeApi(() => status(404)));

        await t.controller.refresh();

        expect(syncPlayKeys()).toEqual([ 'syncPlay-enableSyncCorrection' ]);
        expect(localStorage.getItem('syncPlay-enableSyncCorrection')).toBe('true');
        expect(t.settingsUpdate).not.toHaveBeenCalled();
    });

    it('should revert when the server has SyncSeed.Enabled=false (sync_seed false)', async () => {
        await setup(fakeApi(() => caps())).controller.refresh();
        const t = setup(fakeApi(() => caps({ telemetry: true, sync_seed: false })));

        await t.controller.refresh();

        expect(syncPlayKeys()).toEqual([]);
        expect(localStorage.getItem(MARKER_KEY)).toBeNull();
    });

    it.each([ 401, 500, 503 ])('should change nothing when capabilities answer %i (unknown)', async code => {
        await setup(fakeApi(() => caps())).controller.refresh();
        const before = { ...localStorage };
        const t = setup(fakeApi(() => status(code)));

        await t.controller.refresh();

        expect(t.controller.state).toEqual({ kind: 'unknown' });
        expect({ ...localStorage }).toEqual(before);
    });

    /** Zoals upstream `SettingsEditor.saveToAppSettings`: alle velden met de getoonde waarden, dan `settings-update`. */
    function saveInEditor(manager: object, values: Record<string, string> = SEED_VALUES) {
        for (const [ name, value ] of Object.entries(values)) localStorage.setItem(storageKey(name as keyof typeof SEED_VALUES), value);
        Events.trigger(manager, 'settings-update');
    }

    it('(a) should keep values saved in the SyncPlay editor (equal to the seed) when the seed is reverted', async () => {
        const t = setup(fakeApi(() => caps()));
        await t.controller.refresh();
        saveInEditor(t.manager);

        const t2 = setup(fakeApi(() => status(404)), t.manager);
        await t2.controller.refresh();

        for (const [ name, value ] of Object.entries(SEED_VALUES)) {
            expect(localStorage.getItem(storageKey(name as keyof typeof SEED_VALUES))).toBe(value);
        }
        expect(localStorage.getItem(MARKER_KEY)).toBeNull();
    });

    it('(a) should keep values saved in the SyncPlay editor when a new seed version arrives', async () => {
        const t = setup(fakeApi(() => caps()));
        await t.controller.refresh();
        saveInEditor(t.manager, { ...SEED_VALUES, minDelaySkipToSync: '1000' });
        // Zelfde situatie als een oudere zaadversie met minDelaySkipToSync 1000 die de gebruiker bewust opsloeg.
        expect(localStorage.getItem(MARKER_KEY)).toBeNull();

        await t.controller.refresh();

        expect(localStorage.getItem(storageKey('minDelaySkipToSync'))).toBe('1000');
        expect(localStorage.getItem(MARKER_KEY)).toBeNull();
    });

    it('should keep ownership after its own settings-update', async () => {
        const t = setup(fakeApi(() => caps()));
        await t.controller.refresh();

        expect(t.settingsUpdate).toHaveBeenCalledTimes(1);
        expect(localStorage.getItem(MARKER_KEY)).not.toBeNull();
    });

    it('should not call the server without a signed-in session', async () => {
        const api = fakeApi(() => caps());
        api.accessToken = () => '';
        const t = setup(api);

        await t.controller.refresh();

        expect(api.fetch).not.toHaveBeenCalled();
        expect(syncPlayKeys()).toEqual([]);
    });

    it('should refresh when a SyncPlay group starts', async () => {
        const api = fakeApi(() => caps());
        const t = setup(api);
        t.controller.bindManager();

        Events.trigger(t.manager, 'enabled', [ true ]);
        await t.controller.refresh();

        expect(api.requests.filter(r => r.url.endsWith('/capabilities')).length).toBeGreaterThanOrEqual(1);
        expect(localStorage.getItem(MARKER_KEY)).not.toBeNull();
    });
});

describe('Jelly Leon Watch Together: telemetrie (E10)', () => {
    it('should aggregate playback-diff into one window per 10 s with the window_id as Idempotency-Key', async () => {
        const api = fakeApi(() => caps());
        const t = setup(api);
        await t.controller.refresh();
        expect(t.timers).toHaveLength(1);

        for (const diff of [ 10, -20, 30, -40, 50, 60, 70, 80, 90, -1000 ]) Events.trigger(t.manager, 'playback-diff', [ diff ]);
        Events.trigger(t.manager, 'syncing', [ true, 'SpeedToSync (x1.05)' ]);
        Events.trigger(t.manager, 'syncing', [ false, 'None' ]);
        Events.trigger(t.manager, 'syncing', [ true, 'SkipToSync (1)' ]);
        Events.trigger(t.manager.wrapper, 'buffering');
        t.advance(WINDOW_MS);
        t.timers[0]();

        const posts = api.requests.filter(r => r.url.endsWith('/telemetry'));
        expect(posts).toHaveLength(1);
        expect(posts[0].type).toBe('POST');
        const body = JSON.parse(posts[0].data ?? '{}');
        expect(body).toEqual({
            group_id: GROUP,
            window_id: expect.stringMatching(UUID),
            window_started_at: '2026-12-01T10:00:00.000Z',
            window_s: 10,
            samples: 10,
            drift_ms: { p50: 50, p95: 1000, max: 1000 },
            corrections: { speed: 1, skip: 1 },
            buffer_events: 1,
            player: 'htmlvideoplayer',
            settings_seed: 'wt-1'
        });
        expect(posts[0].headers).toEqual({ 'Idempotency-Key': body.window_id });
        // Geen namen, titels of item-ID's in het venster.
        expect(Object.keys(body).sort((a, b) => a.localeCompare(b))).toEqual([ 'buffer_events', 'corrections', 'drift_ms', 'group_id',
            'player', 'samples', 'settings_seed', 'window_id', 'window_s', 'window_started_at' ]);
    });

    it('should send nothing for a window without samples, and nothing outside a group', async () => {
        const api = fakeApi(() => caps());
        const manager = fakeManager();
        const t = setup(api, manager);
        await t.controller.refresh();

        t.timers[0]();
        manager.enabled = false;
        Events.trigger(manager, 'playback-diff', [ 40 ]);
        t.timers[0]?.();

        expect(api.requests.filter(r => r.url.endsWith('/telemetry'))).toHaveLength(0);
        expect(t.timers).toHaveLength(0); // de timer stopt buiten een groep
    });

    it('should not start telemetry when the module reports telemetry off', async () => {
        const t = setup(fakeApi(() => caps({ telemetry: false, sync_seed: true })));
        await t.controller.refresh();
        expect(t.timers).toHaveLength(0);
    });

    it('should swallow a failing telemetry call', async () => {
        const api = fakeApi(() => caps(), () => status(429));
        const t = setup(api);
        await t.controller.refresh();
        Events.trigger(t.manager, 'playback-diff', [ 5 ]);

        expect(() => t.timers[0]()).not.toThrow();
        await Promise.resolve();
    });

    it.each([ 404, 501 ])('should re-read the capabilities when telemetry answers %i and stop once the module is off', async code => {
        let module: () => Promise<unknown> = () => caps();
        const api = fakeApi(() => module(), () => status(code));
        const t = setup(api);
        await t.controller.refresh();
        module = () => status(code);
        Events.trigger(t.manager, 'playback-diff', [ 5 ]);

        t.timers[0]();
        await t.controller.refresh(); // wacht op de verversing die de fout startte

        expect(api.requests.filter(r => r.url.endsWith('/capabilities'))).toHaveLength(2);
        expect(t.controller.state).toEqual({ kind: 'off' });
        expect(t.timers).toHaveLength(0);
    });

    it('should clamp to the server limits and compute nearest-rank percentiles', () => {
        expect(percentile([ 1, 2, 3, 4 ], 50)).toBe(2);
        expect(percentile([ 7 ], 95)).toBe(7);
        const c = new TelemetryWindowCollector(0);
        for (let i = 0; i < 1500; i++) c.addDiff(i === 0 ? 10_000_000 : Number.NaN);
        c.addDiff('x');
        for (let i = 0; i < 1200; i++) c.addDiff(1);
        const w = c.flush({ now: 120_000, groupId: GROUP, player: 'onbekend', seed: 'none', uuid: 'u' });
        expect(w?.samples).toBe(1000);
        expect(w?.drift_ms.max).toBe(600_000);
        expect(w?.window_s).toBe(60);
    });
});

describe('Jelly Leon Watch Together: haper-melding (W7, eigen apparaat)', () => {
    it('should show at most one toast per 30 s when this device lags and correction is on', async () => {
        const t = setup(fakeApi(() => caps()));
        await t.controller.refresh();
        localStorage.setItem(storageKey('enableSyncCorrection'), 'true');

        Events.trigger(t.manager, 'playback-diff', [ 2000 ]);
        Events.trigger(t.manager, 'playback-diff', [ 2500 ]);
        t.advance(LAG_TOAST_INTERVAL_MS);
        Events.trigger(t.manager, 'playback-diff', [ 1600 ]);

        expect(t.toast).toHaveBeenCalledTimes(2);
        expect(t.toast).toHaveBeenCalledWith(WT_STRINGS.catchingUp);
    });

    it('should not promise to catch up while correction is off, nor when ahead, nor with the module off', async () => {
        const t = setup(fakeApi(() => caps()));
        await t.controller.refresh(); // zaad: enableSyncCorrection = false
        Events.trigger(t.manager, 'playback-diff', [ 5000 ]);
        localStorage.setItem(storageKey('enableSyncCorrection'), 'true');
        Events.trigger(t.manager, 'playback-diff', [ -5000 ]);
        const off = setup(fakeApi(() => status(404)));
        await off.controller.refresh();
        Events.trigger(off.manager, 'playback-diff', [ 5000 ]);

        expect(t.toast).not.toHaveBeenCalled();
        expect(off.toast).not.toHaveBeenCalled();
    });

    it('should keep upstream event delivery working when the fork handler fails', async () => {
        const t = setup(fakeApi(() => caps()));
        await t.controller.refresh();
        localStorage.setItem(storageKey('enableSyncCorrection'), 'true');
        t.toast.mockImplementation(() => {
            throw new Error('kapot');
        });
        const upstreamListener = vi.fn();
        Events.on(t.manager, 'playback-diff', upstreamListener);

        expect(() => Events.trigger(t.manager, 'playback-diff', [ 3000 ])).not.toThrow();
        expect(upstreamListener).toHaveBeenCalledTimes(1);
    });
});
/* eslint-enable @typescript-eslint/naming-convention */
