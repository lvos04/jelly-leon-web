/* eslint-disable @typescript-eslint/naming-convention -- JSON-contractvelden van module Devices (F5.5.1/F5.5.2) en upstreamprofielen zijn snake_case/PascalCase */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('utils/dashboard', () => ({ default: { navigate: vi.fn(), capabilities: () => ({}) } }));
vi.mock('components/layoutManager', () => ({
    default: {
        layout: 'experimental',
        defaultLayout: 'experimental',
        tv: false,
        desktop: false,
        mobile: false
    }
}));
vi.mock('scripts/settings/webSettings', () => ({ getMultiServer: () => Promise.resolve(false) }));
vi.mock('lib/globalize', () => ({ default: { translate: (key: string) => key } }));
vi.mock('components/htmlMediaHelper', () => ({ enableHlsJsPlayer: () => false }));

import { appHost } from 'components/apphost';
import { jlHook } from 'jelly-leon/hooks';
import ServerConnections from 'lib/jellyfin-apiclient/ServerConnections';
import Events from 'utils/events';

import { ADVICE_TIMEOUT_MS, MAX_PROBE_BYTES, fetchAdvice, sendProbeReport } from './api';
import deviceProfileHook, {
    ADVICE_REFRESH_TTL_MS,
    resetDeviceProfileStateForTests,
    setTrialRule,
    waitForPendingProbes
} from './deviceProfileHook';
import { clearOfficialAppAdviceOptIn, setOfficialAppAdviceOptIn } from './role';
import type { AdviceResponse, ApiClientLike, ProbeReport } from './types';

const APPHOST_PATH = resolve(__dirname, '../../components/apphost.js');
const HOOK_CALL = 'jlHook(\'deviceProfile\'';

interface FakeFetchCall {
    type?: string;
    url?: string;
    data?: string;
    headers?: Record<string, string>;
}

function makeResponse(status: number, body: unknown, headers: Record<string, string> = {}): Response {
    const normalized = new Map<string, string>(
        Object.entries(headers).map(([ k, v ]) => [ k.toLowerCase(), v ])
    );
    return {
        status,
        headers: {
            get: (name: string) => normalized.get(name.toLowerCase()) ?? null
        } as Headers,
        json: () => Promise.resolve(body)
    } as Response;
}

function makeFakeApiClient(
    fetchHandler: (req: FakeFetchCall) => Promise<unknown>,
    overrides: Partial<{ serverId: string, deviceId: string, appVersion: string, token: string }> = {}
): { apiClient: ApiClientLike, calls: FakeFetchCall[] } {
    const calls: FakeFetchCall[] = [];
    const serverId = overrides.serverId ?? 'srv-1';
    const deviceId = overrides.deviceId ?? 'dev-1';
    const appVersion = overrides.appVersion ?? '12.4.0-test';
    const token = overrides.token ?? 'token-test';

    const apiClient: ApiClientLike = {
        getUrl: (path: string, params?: Record<string, unknown>) => {
            const q = params ?
                `?${new URLSearchParams(Object.entries(params).map(([ k, v ]) => [ k, String(v) ])).toString()}` :
                '';
            return `http://localhost:8096/${path}${q}`;
        },
        fetch: (req: FakeFetchCall) => {
            calls.push(req);
            return fetchHandler(req) as Promise<never>;
        },
        accessToken: () => token,
        appName: () => 'Jellyfin Web',
        appVersion: () => appVersion,
        deviceId: () => deviceId,
        serverId: () => serverId
    };
    return { apiClient, calls };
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

beforeEach(() => {
    (globalThis as Record<string, unknown>).__PACKAGE_JSON_VERSION__ = '12.4.0';
    localStorage.clear();
    sessionStorage.clear();
    clearOfficialAppAdviceOptIn();
    resetDeviceProfileStateForTests();
    delete (window as { NativeShell?: unknown }).NativeShell;
    vi.spyOn(console, 'warn').mockImplementation(() => { /* stil in de test */ });
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    clearOfficialAppAdviceOptIn();
    resetDeviceProfileStateForTests();
    delete (window as { NativeShell?: unknown }).NativeShell;
});

describe('Jelly Leon: haak deviceProfile in getDeviceProfile (JLW-0008, B03-065)', () => {
    it('plaatst precies één import en één jlHook-aanroep in function getDeviceProfile(item) en behoudt anker UG-WEB-10', () => {
        const source = readFileSync(APPHOST_PATH, 'utf8');
        const hookLines = source.split('\n').filter(line => line.includes('jlHook'));
        expect(hookLines).toHaveLength(2);
        expect(hookLines[0]).toBe('import { jlHook } from \'jelly-leon/hooks\';');
        expect(hookLines[1]).toContain(HOOK_CALL);

        expect(source).toContain('function getDeviceProfile(item)');
        expect(source).not.toContain('async function getDeviceProfile(item)');

        const fnStart = source.indexOf('function getDeviceProfile(item)');
        const fnEnd = source.indexOf('\nfunction ', fnStart + 10);
        const fnBody = source.slice(fnStart, fnEnd === -1 ? source.length : fnEnd);
        expect(fnBody).toContain(HOOK_CALL);
    });

    it('levert via appHost.getDeviceProfile bij afwezig advies exact het ongewijzigde upstreamprofiel en schrijft geen metingen weg', async () => {
        const { apiClient, calls } = makeFakeApiClient(() => Promise.reject(new Error('404')));
        vi.spyOn(ServerConnections, 'currentApiClient').mockReturnValue(apiClient as never);

        const item = { Id: 'item-1', ServerId: 'srv-1', MediaType: 'Video', RunTimeTicks: 600_000_000 };
        const baseline = await appHost.getDeviceProfile(item);

        resetDeviceProfileStateForTests();
        const after404 = await appHost.getDeviceProfile(item);

        expect(JSON.stringify(after404)).toBe(JSON.stringify(baseline));
        expect(calls.length).toBeGreaterThanOrEqual(1);
        expect(localStorage.length).toBe(0);
        expect(sessionStorage.length).toBe(0);
    });

    it('officiële app zonder marker en zonder opt-in stuurt nul verzoeken naar E1 of E2 en laat profiel bytegelijk (negatieve casus b/f)', async () => {
        const nativeProfile = {
            DirectPlayProfiles: [ { Container: 'mkv', Type: 'Video', VideoCodec: 'hevc', AudioCodec: 'dts,aac' } ],
            CodecProfiles: [],
            SubtitleProfiles: [],
            TranscodingProfiles: []
        };
        const fakeShell = {
            AppHost: {
                getDeviceProfile: vi.fn(() => JSON.parse(JSON.stringify(nativeProfile)) as typeof nativeProfile)
            }
        };
        (window as { NativeShell?: unknown }).NativeShell = fakeShell;

        const { apiClient, calls } = makeFakeApiClient(() => Promise.resolve(makeResponse(200, makeAdvice({
            options: { supportsDts: false },
            probe_requested: true
        }))));
        vi.spyOn(ServerConnections, 'currentApiClient').mockReturnValue(apiClient as never);

        const upstreamBefore = fakeShell.AppHost.getDeviceProfile();
        const result = await appHost.getDeviceProfile({ Id: 'i1', MediaType: 'Video' });

        expect(calls).toHaveLength(0);
        expect(JSON.stringify(result)).toBe(JSON.stringify(upstreamBefore));

        // Met expliciete opt-in vraagt dezelfde officiële app wél E1 op als official_app_serverweb.
        setOfficialAppAdviceOptIn(true, 'dev-1');
        resetDeviceProfileStateForTests();
        const withOptIn = await appHost.getDeviceProfile({ Id: 'i1', MediaType: 'Video' });
        await waitForPendingProbes();
        expect(calls[0]?.type).toBe('GET');
        expect(calls[0]?.url).toContain('role=official_app_serverweb');
        expect(calls.filter(c => c.type === 'PUT')).toHaveLength(1);
        expect(calls[1]?.url).toContain('media/v1/devices/self/probe');
        expect((withOptIn as { DirectPlayProfiles: Array<{ AudioCodec: string }> }).DirectPlayProfiles[0]?.AudioCodec).toBe('aac');
    });

    it('herkent eigen Jelly Leon-app via jellyLeonBuild === true zonder opt-in en stuurt role=jelly_leon_app', async () => {
        const { apiClient, calls } = makeFakeApiClient(req => {
            if (req.type === 'GET') {
                return Promise.resolve(makeResponse(200, makeAdvice({
                    role: 'jelly_leon_app',
                    options: { supportsDts: false }
                })));
            }
            return Promise.resolve(makeResponse(202, { ok: true }));
        });

        const builder = vi.fn(() => ({
            DirectPlayProfiles: [ { Container: 'mkv', Type: 'Video', AudioCodec: 'dts,aac' } ],
            CodecProfiles: [],
            SubtitleProfiles: [],
            TranscodingProfiles: []
        }));

        const merged = await deviceProfileHook({
            item: { ServerId: 'srv-1' },
            profileBuilder: builder,
            buildProfile: (b = builder) => b({}),
            nativeShell: { jellyLeonBuild: true },
            appVersion: '2.0.0',
            getApiClient: () => apiClient
        });

        expect(calls).toHaveLength(1);
        expect(calls[0]?.url).toContain('role=jelly_leon_app');
        expect(calls[0]?.url).toContain('client_version=2.0.0');
        expect(merged?.DirectPlayProfiles?.[0]?.AudioCodec).toBe('aac');
    });

    it('advice_active: false of onbevestigde verruiming laat profiel ongemoeid en start geen probe (negatieve casus a/c)', async () => {
        const { apiClient, calls } = makeFakeApiClient(() => Promise.resolve(makeResponse(200, makeAdvice({
            advice_active: false,
            probe_requested: true,
            options: { supportsDts: false, supportsDolbyVision: true }
        }))));

        const builder = vi.fn(() => ({ DirectPlayProfiles: [] }));
        const out = await deviceProfileHook({
            profileBuilder: builder,
            buildProfile: (b = builder) => b({}),
            nativeShell: undefined,
            getApiClient: () => apiClient
        });
        await waitForPendingProbes();

        expect(out).toBeUndefined();
        expect(builder).not.toHaveBeenCalled();
        expect(calls).toHaveLength(1);
    });

    it('S-G4-41 (JLT-42): een voorgestelde verruiming telt alleen tijdens de bevestigingsproef, daarna weer upstream', async () => {
        const candidate = {
            rule_id: 'r-dv', kind: 'enable' as const, scope: { video_range: 'DOVIWithHDR10' },
            effect: { options: { supportsDolbyVision: true } }, state: 'voorgesteld' as const, source: 'probe', decided_role: null
        };
        const { apiClient } = makeFakeApiClient(() => Promise.resolve(makeResponse(200, makeAdvice({ rules: [ candidate ] }))));
        const builder = vi.fn((opts?: Record<string, unknown>) => ({ DirectPlayProfiles: [], opts }));
        const run = () => deviceProfileHook({
            profileBuilder: builder,
            buildProfile: (b = builder) => b({}),
            nativeShell: undefined,
            getApiClient: () => apiClient
        });

        expect(await run()).toBeUndefined();
        setTrialRule(candidate);
        const during = await run();
        expect((during as { opts?: Record<string, unknown> })?.opts?.supportsDolbyVision).toBe(true);
        setTrialRule(null);
        expect(await run()).toBeUndefined();
        expect(candidate.state).toBe('voorgesteld');
    });

    it('vangt 404, 501, ongeldig antwoord en time-out op met ongewijzigd upstreamprofiel (negatieve casus d)', async () => {
        const hangingClient: ApiClientLike = {
            getUrl: path => `http://localhost:8096/${path}`,
            fetch: () => new Promise(() => { /* hangt bewust tot na time-out */ })
        };
        await expect(fetchAdvice(hangingClient, {
            role: 'jelly_leon_web',
            clientVersion: '12.4.0',
            timeoutMs: 25
        })).resolves.toEqual({ kind: 'unavailable' });

        for (const status of [ 404, 501, 503 ]) {
            const { apiClient } = makeFakeApiClient(() => Promise.reject(Object.assign(new Error(`HTTP ${status}`), { status })));
            await expect(fetchAdvice(apiClient, {
                role: 'jelly_leon_web',
                clientVersion: '12.4.0'
            })).resolves.toEqual({ kind: 'unavailable' });
        }

        const { apiClient: badJsonClient } = makeFakeApiClient(() => Promise.resolve(makeResponse(200, { unexpected: true })));
        await expect(fetchAdvice(badJsonClient, {
            role: 'jelly_leon_web',
            clientVersion: '12.4.0'
        })).resolves.toEqual({ kind: 'unavailable' });
        expect(ADVICE_TIMEOUT_MS).toBeLessThanOrEqual(1500);
    });

    it('weigert proberapport groter dan 64 KiB zonder verzoek (negatieve casus e) en probeert hoogstens eenmaal per clientversie', async () => {
        const huge: ProbeReport = {
            suite_version: '1.0',
            results: [ { config: { content_type: 'x'.repeat(MAX_PROBE_BYTES + 100) }, supported: false, method: 'canPlayType' } ],
            measured_at: new Date().toISOString()
        };
        const { apiClient: oversizedClient, calls: oversizedCalls } = makeFakeApiClient(() => Promise.resolve(makeResponse(202, {})));
        await expect(sendProbeReport(oversizedClient, huge)).resolves.toBe(false);
        expect(oversizedCalls).toHaveLength(0);

        const { apiClient, calls } = makeFakeApiClient(req => {
            if (req.type === 'GET') {
                return Promise.resolve(makeResponse(200, makeAdvice({
                    probe_requested: true,
                    options: { supportsDts: false }
                }), { ETag: '"etag-1"' }));
            }
            return Promise.resolve(makeResponse(202, { status: 'opgenomen' }));
        });

        const builder = () => ({
            DirectPlayProfiles: [ { Container: 'mkv', Type: 'Video', AudioCodec: 'dts,aac' } ],
            CodecProfiles: [],
            SubtitleProfiles: [],
            TranscodingProfiles: []
        });

        await deviceProfileHook({
            profileBuilder: builder,
            buildProfile: () => builder(),
            nativeShell: undefined,
            appVersion: '12.4.0',
            getApiClient: () => apiClient
        });
        await waitForPendingProbes();
        expect(localStorage.length).toBe(0);
        expect(sessionStorage.length).toBe(0);

        // Forceer cacheverloop door uitloggen: een tweede aanroep met dezelfde clientversie stuurt GEEN tweede probe.
        Events.trigger(ServerConnections, 'localusersignedout');
        await deviceProfileHook({
            profileBuilder: builder,
            buildProfile: () => builder(),
            nativeShell: undefined,
            appVersion: '12.4.0',
            getApiClient: () => apiClient
        });
        await waitForPendingProbes();

        const putCalls = calls.filter(c => c.type === 'PUT');
        expect(putCalls).toHaveLength(1);
        expect(putCalls[0]?.url).toContain('media/v1/devices/self/probe');
        expect(putCalls[0]?.headers?.['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
    });

    it('cached advies per ETag, ververst na TTL met If-None-Match en leegt cache bij uitloggen', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-12-06T10:00:00Z'));

        const { apiClient, calls } = makeFakeApiClient(req => {
            if (req.headers?.['If-None-Match'] === '"v1"') {
                return Promise.resolve(makeResponse(304, null, { ETag: '"v1"' }));
            }
            return Promise.resolve(makeResponse(200, makeAdvice({
                options: { supportsDts: false }
            }), { ETag: '"v1"' }));
        });

        const builder = () => ({
            DirectPlayProfiles: [ { Container: 'mkv', Type: 'Video', AudioCodec: 'dts,aac' } ]
        });

        await deviceProfileHook({
            profileBuilder: builder,
            buildProfile: () => builder(),
            nativeShell: undefined,
            getApiClient: () => apiClient
        });
        await deviceProfileHook({
            profileBuilder: builder,
            buildProfile: () => builder(),
            nativeShell: undefined,
            getApiClient: () => apiClient
        });
        expect(calls).toHaveLength(1);

        vi.advanceTimersByTime(ADVICE_REFRESH_TTL_MS + 1000);
        await deviceProfileHook({
            profileBuilder: builder,
            buildProfile: () => builder(),
            nativeShell: undefined,
            getApiClient: () => apiClient
        });
        for (let i = 0; i < 6; i++) await Promise.resolve();
        expect(calls).toHaveLength(2);
        expect(calls[1]?.headers?.['If-None-Match']).toBe('"v1"');

        Events.trigger(ServerConnections, 'localusersignedout');
        await deviceProfileHook({
            profileBuilder: builder,
            buildProfile: () => builder(),
            nativeShell: undefined,
            getApiClient: () => apiClient
        });
        expect(calls).toHaveLength(3);
    });

    it('foutgrens: als jlHook zelf een fout krijgt valt apphost.getDeviceProfile veilig terug op upstreamprofiel', async () => {
        const result = await jlHook('deviceProfile', undefined as never);
        expect(result).toBeUndefined();

        const item = { Id: 'item-err', MediaType: 'Video', RunTimeTicks: 600_000_000 };
        vi.spyOn(ServerConnections, 'currentApiClient').mockImplementation(() => {
            throw new Error('serverConnections kapot');
        });
        await expect(appHost.getDeviceProfile(item)).resolves.toMatchObject({
            DirectPlayProfiles: expect.any(Array)
        });
    });
});
/* eslint-enable @typescript-eslint/naming-convention */
