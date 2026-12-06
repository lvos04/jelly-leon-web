/* eslint-disable @typescript-eslint/naming-convention -- JSON-contractvelden van module Devices (F5.5.1/F5.5.2) */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('utils/dashboard', () => ({ default: { navigate: vi.fn(), capabilities: () => ({}) } }));
vi.mock('lib/globalize', () => ({ default: { translate: (key: string) => key } }));
vi.mock('components/layoutManager', () => ({ default: { tv: false, desktop: false, mobile: false } }));
vi.mock('scripts/settings/webSettings', () => ({ getMultiServer: () => Promise.resolve(false) }));
vi.mock('components/htmlMediaHelper', () => ({ enableHlsJsPlayer: () => false }));

import type { ClientRole, ProbeReport } from 'jelly-leon/deviceProfile/types';
import type { Dialog } from 'jelly-leon/recommendations/dialog';

import { rememberProbeReport } from './capabilities';
import { DevicePage, type DevicePageDeps } from './page';
import { DEVICE_STRINGS as S } from './strings';
import { DV_ITEM, error, fakeApiClient, type FakeCall, response, rule } from './testUtils';
import { TRIAL_PLAY_MS, type EventsLike, type ManagerLike } from './trial';

const STATS = { key: 'zelf', starts: 0 };

const REPORT: ProbeReport = {
    suite_version: '1.0',
    results: [
        { config: { content_type: 'video/mp4; codecs="avc1.640028"', height: 1080, transfer_function: 'srgb' }, supported: true, method: 'mediaCapabilities' },
        { config: { content_type: 'video/mp4; codecs="dvh1.08.06"' }, supported: false, method: 'canPlayType' }
    ],
    display: { dynamic_range_high: true },
    audio: { max_channel_count: 2 },
    measured_at: '2026-12-06T10:00:00Z'
};

interface Server {
    detail: Record<string, unknown> | Response;
    decision: Response;
    reset: Response;
    correction: Response;
}

function detail(overrides: Record<string, unknown> = {}) {
    return { device_id: 'o_dev', role: 'jelly_leon_web', state: 'actief', first_seen: '2026-12-01T10:00:00Z', rules: [ rule() ], client_advice: false, stats: STATS, ...overrides };
}

function setup(server: Partial<Server> = {}, opts: { role?: ClientRole, items?: unknown[], probeSupported?: boolean } = {}) {
    const state: Server = {
        detail: detail(),
        decision: response(200, rule({ state: 'ingetrokken' })),
        reset: response(200, { deleted_rows: 3 }),
        correction: response(200, { client_advice: true, role: 'official_app_serverweb' }),
        ...server
    };
    const { apiClient, calls } = fakeApiClient((call: FakeCall) => {
        const url = call.url ?? '';
        if (url.endsWith('media/v1/devices/self') && call.type === 'GET') {
            return state.detail instanceof Object && 'status' in state.detail && 'json' in state.detail ?
                state.detail as Response :
                response(200, state.detail, { ETag: '"v7"' });
        }
        if (url.includes('/decision')) return state.decision;
        if (url.endsWith('/reset')) return state.reset;
        if (url.endsWith('/correction')) return state.correction;
        if (url.includes('playback/outcomes')) return response(202, { accepted: true });
        return response(404, {});
    }, opts.items ?? [ DV_ITEM ]);

    const dialogs: HTMLElement[] = [];
    const openDialog = (title: string, className: string): Dialog => {
        const dlg = document.createElement('div');
        dlg.className = `testDialog ${className}`;
        dlg.dataset.title = title;
        const body = document.createElement('div');
        const footer = document.createElement('div');
        dlg.append(body, footer);
        document.body.appendChild(dlg);
        dialogs.push(dlg);
        return { body, footer, close: () => dlg.remove() };
    };

    const handlers = new Map<string, Set<(...args: unknown[]) => void>>();
    const events: EventsLike = {
        on: (_t, name, fn) => {
            if (!handlers.has(name)) handlers.set(name, new Set());
            handlers.get(name)?.add(fn);
        },
        off: (_t, name, fn) => handlers.get(name)?.delete(fn)
    };
    const trigger = (name: string) => {
        for (const fn of Array.from(handlers.get(name) ?? [])) fn({}, {});
    };
    let method = 'DirectPlay';
    const manager = {
        play: vi.fn(() => Promise.resolve()),
        stop: vi.fn(() => Promise.resolve()),
        playMethod: () => method,
        currentMediaSource: () => DV_ITEM.MediaSources[0]
    } satisfies ManagerLike;

    const deps: DevicePageDeps = {
        apiClient,
        userId: 'user-1',
        role: opts.role ?? 'jelly_leon_web',
        deviceId: 'dev-1',
        probeSupported: opts.probeSupported ?? true,
        collectProbe: vi.fn(() => Promise.resolve(REPORT)),
        sendProbe: vi.fn(() => Promise.resolve(true)),
        confirm: vi.fn(() => Promise.resolve(true)),
        openDialog,
        manager,
        events,
        invalidateAdvice: vi.fn(),
        setLocalOptIn: vi.fn(),
        waitForReturn: () => Promise.resolve()
    };
    const root = document.createElement('div');
    document.body.appendChild(root);
    const page = new DevicePage(root, deps);
    return {
        page, root, calls, deps, state, dialogs, manager, trigger,
        setMethod: (m: string) => {
            method = m;
        }
    };
}

const flush = async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
    await new Promise(r => setTimeout(r, 0));
};

const q = (root: ParentNode, selector: string) => root.querySelector(selector);
const text = (root: HTMLElement) => root.textContent ?? '';
const writes = (calls: FakeCall[]) => calls.filter(c => c.type && c.type !== 'GET');

beforeEach(() => {
    rememberProbeReport(undefined);
    document.body.innerHTML = '';
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('Jelly Leon: scherm "Dit apparaat" — toestanden (W4)', () => {
    it('laden: toont eerst "Gegevens ophalen…"', async () => {
        const pending: { resolve?: (r: Response) => void } = {};
        const promise = new Promise<Response>(r => {
            pending.resolve = r;
        });
        const { page, root } = setup({ detail: promise as unknown as Response });
        const loading = page.load();
        await flush();
        expect(text(root)).toContain(S.loading);
        pending.resolve?.(response(200, detail()));
        await loading;
        expect(text(root)).not.toContain(S.loading);
    });

    it.each([ 404, 501 ])('module uit of stock-server (%i): melding, geen knoppen en geen schrijfverzoek (g)', async status => {
        const { page, root, calls } = setup({ detail: error(status, 'not_found') });
        await page.load();
        expect(text(root)).toContain(S.moduleOff);
        expect(root.querySelectorAll('button')).toHaveLength(0);
        expect(writes(calls)).toHaveLength(0);
    });

    it('fout: melding met trace_id en "Opnieuw proberen" laadt opnieuw', async () => {
        const { page, root, state } = setup({ detail: error(500, 'internal') });
        await page.load();
        expect(text(root)).toContain(S.error);
        expect(text(root)).toContain('trace-1');
        state.detail = detail();
        (q(root, '.jlDeviceRetry') as HTMLButtonElement).click();
        await flush();
        expect(text(root)).toContain(S.rules);
    });

    it('leeg: "Nog niets gemeten" zonder regels, meting en eerste waarneming', async () => {
        const { page, root } = setup({ detail: detail({ rules: [], first_seen: null }) });
        await page.load();
        expect(text(root)).toContain(S.empty);
        expect(text(root)).toContain(S.rulesNone);
    });

    it('onbekend: browser zonder MediaCapabilities', async () => {
        const { page, root } = setup({}, { probeSupported: false });
        await page.load();
        expect(text(root)).toContain(S.probeUnsupported);
    });

    it('toont rol, mogelijkhedentabel (ja/nee, bron, datum) en regels met hun staat', async () => {
        rememberProbeReport(REPORT);
        const { page, root } = setup({ detail: detail({ rules: [ rule(), rule({ rule_id: 'r-2', kind: 'restrict', scope: { container: 'mkv', audio_codec: 'ac3' }, effect: { direct_play: 'deny' }, state: 'actief', decided_role: 'admin', decided_at: '2026-12-05T08:00:00Z' }) ] }) });
        await page.load();
        expect(text(root)).toContain(`${S.role}: ${S.roles.jelly_leon_web}`);
        const rows = Array.from(root.querySelectorAll('.jlDeviceCaps tbody tr')).map(r => Array.from(r.children).map(c => c.textContent));
        expect(rows[0].slice(0, 3)).toEqual([ 'H.264 · SDR · 1080p', 'ja', 'MediaCapabilities' ]);
        expect(rows[1].slice(0, 3)).toEqual([ 'Dolby Vision 8.1', 'nee', 'canPlayType' ]);
        expect(rows[0][3]).not.toBe('');
        expect(text(root)).toContain(`${S.screenHdr}: ja`);
        expect(text(root)).toContain('Beperking: geen Direct Play voor mkv + ac3');
        expect(text(root)).toContain('actief door de beheerder sinds');
        expect(q(root, '[data-rule-id="r-1"] .jlDeviceTrial')).not.toBeNull();
        expect(q(root, '[data-rule-id="r-2"] .jlDeviceTrial')).toBeNull();
        expect(q(root, '[data-rule-id="r-2"] .jlDeviceReject')).not.toBeNull();
        expect(q(root, '.jlDeviceRetest')).not.toBeNull();
        expect(q(root, '.jlDeviceForget')).not.toBeNull();
    });

    it('(a) kinderprofiel (E6 zonder stats): alleen de tabel, geen knoppen of schakelaar en geen verzoek', async () => {
        rememberProbeReport(REPORT);
        const { page, root, calls } = setup({ detail: detail({ stats: undefined }) }, { role: 'official_app_serverweb' });
        await page.load();
        expect(text(root)).toContain(S.kidNoRights);
        expect(q(root, '.jlDeviceCaps')).not.toBeNull();
        expect(root.querySelectorAll('button')).toHaveLength(0);
        expect(q(root, 'input[type=checkbox]')).toBeNull();
        await page.reject(rule());
        await page.trial(rule());
        await page.decideAfterTrial(rule(), 'confirm', 'jlt-x');
        await page.forget();
        await page.retest();
        expect(writes(calls)).toHaveLength(0);
        expect(document.querySelectorAll('.testDialog')).toHaveLength(0);
    });

    it('(a) kinderprofiel zonder meting: geen verwijzing naar een knop die er niet is', async () => {
        const { page, root } = setup({ detail: detail({ stats: undefined }) });
        await page.load();
        expect(text(root)).toContain(S.capabilitiesNoneKid);
        expect(text(root)).not.toContain(S.retest);
    });

    it('(a) weigert de server E7 voor een kind (403 kid_profile), dan meldt het scherm dat', async () => {
        const { page, root } = setup({ decision: error(403, 'forbidden', 'kid_profile') });
        await page.load();
        await page.reject(rule());
        expect(text(root)).toContain(S.errors.kid_profile);
    });
});

describe('Jelly Leon: scherm "Dit apparaat" — knoppen (W4)', () => {
    it('"Regel afwijzen" stuurt E7 reject met If-Match en Idempotency-Key en laadt opnieuw', async () => {
        const { page, root, calls, deps } = setup();
        await page.load();
        (q(root, '[data-rule-id="r-1"] .jlDeviceReject') as HTMLButtonElement).click();
        await flush();
        const call = calls.find(c => c.url?.includes('/decision'));
        expect(call?.type).toBe('POST');
        expect(call?.url).toContain('media/v1/devices/self/rules/r-1/decision');
        expect(JSON.parse(call?.data ?? '{}')).toEqual({ decision: 'reject' });
        expect(call?.headers?.['If-Match']).toBe('"r1"');
        expect(call?.headers?.['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
        expect(deps.invalidateAdvice).toHaveBeenCalled();
        expect(text(root)).toContain(S.rejected);
    });

    it('(c) een tweede beslissing op dezelfde regel geeft 409 decision_exists', async () => {
        const { page, root } = setup({ decision: error(409, 'conflict', 'decision_exists') });
        await page.load();
        await page.reject(rule());
        expect(text(root)).toContain(S.errors.decision_exists);
    });

    it('412 (verouderde ETag): opnieuw ophalen en melden', async () => {
        const { page, root, calls } = setup({ decision: error(412, 'precondition_failed') });
        await page.load();
        await page.reject(rule());
        expect(calls.filter(c => c.url?.endsWith('devices/self') && c.type === 'GET').length).toBe(2);
        expect(text(root)).toContain(S.errors.stale);
    });

    it('"Opnieuw testen" probet opnieuw via E2 en vult de tabel', async () => {
        const { page, root, deps } = setup();
        await page.load();
        expect(text(root)).toContain(S.capabilitiesNone);
        (q(root, '.jlDeviceRetest') as HTMLButtonElement).click();
        await flush();
        expect(deps.collectProbe).toHaveBeenCalledTimes(1);
        expect(deps.sendProbe).toHaveBeenCalledWith(REPORT);
        expect(q(root, '.jlDeviceCaps')).not.toBeNull();
        expect(text(root)).toContain(S.retestDone);
    });

    it('"Vergeet dit apparaat" vraagt eerst bevestiging; nee = geen verzoek, ja = E8 en lokale opt-in uit', async () => {
        const { page, root, calls, deps } = setup();
        await page.load();
        vi.mocked(deps.confirm).mockResolvedValueOnce(false);
        (q(root, '.jlDeviceForget') as HTMLButtonElement).click();
        await flush();
        expect(deps.confirm).toHaveBeenCalledWith(S.forgetConfirm);
        expect(writes(calls)).toHaveLength(0);
        (q(root, '.jlDeviceForget') as HTMLButtonElement).click();
        await flush();
        const call = calls.find(c => c.url?.endsWith('/reset'));
        expect(JSON.parse(call?.data ?? '{}')).toEqual({ confirm: true });
        expect(call?.headers?.['Idempotency-Key']).toBeTruthy();
        expect(deps.setLocalOptIn).toHaveBeenCalledWith(false, 'dev-1');
        expect(text(root)).toContain(S.forgetDone);
    });

    it('opt-in (E8b) alleen op een officiële app, standaard uit, met uitleg; aanzetten met If-Match van E6', async () => {
        const web = setup();
        await web.page.load();
        expect(q(web.root, 'input[type=checkbox]')).toBeNull();

        const { page, root, calls, deps } = setup({}, { role: 'official_app_serverweb' });
        await page.load();
        const box = q(root, '.jlDeviceOptIn input') as HTMLInputElement;
        expect(box.checked).toBe(false);
        expect(text(root)).toContain(S.optInLabel);
        expect(text(root)).toContain(S.optInHelp);
        box.checked = true;
        box.dispatchEvent(new Event('change'));
        await flush();
        const call = calls.find(c => c.url?.endsWith('/correction'));
        expect(call?.type).toBe('PUT');
        expect(JSON.parse(call?.data ?? '{}')).toEqual({ client_advice: true });
        expect(call?.headers?.['If-Match']).toBe('"v7"');
        expect(deps.setLocalOptIn).toHaveBeenCalledWith(true, 'dev-1');
    });

    it('(f) E8b op een uitgesloten apparaat geeft 409 device_excluded: schakelaar blijft uit, lokale stand ongewijzigd', async () => {
        const { page, root, deps } = setup({ correction: error(409, 'conflict', 'device_excluded') }, { role: 'official_app_serverweb' });
        await page.load();
        const box = q(root, '.jlDeviceOptIn input') as HTMLInputElement;
        box.checked = true;
        await page.toggleOptIn(box);
        expect(box.checked).toBe(false);
        expect(deps.setLocalOptIn).not.toHaveBeenCalled();
        expect(text(root)).toContain(S.optInExcluded);
    });
});

describe('Jelly Leon: bevestigingsproef (W5) in het scherm', () => {
    async function startTrial(ctx: ReturnType<typeof setup>) {
        await ctx.page.load();
        (q(ctx.root, '[data-rule-id="r-1"] .jlDeviceTrial') as HTMLButtonElement).click();
        await flush();
    }

    it('bevestigen na een gelukte proef: 8 s spelen, E3 met eigen ID, drie vragen, dan E7 confirm met test_play_session_id', async () => {
        const ctx = setup({ decision: response(200, rule({ state: 'bevestigd', decided_role: 'user' })) });
        await startTrial(ctx);
        const dialog = document.querySelector('.jlDeviceTrialDialog') as HTMLElement;
        expect(dialog.textContent).toContain(S.trialIntro);
        expect((q(dialog, '.jlTrialTitle') as HTMLSelectElement).options[0].textContent).toBe('Eigen film');

        vi.useFakeTimers();
        (q(dialog, '.jlTrialStart') as HTMLButtonElement).click();
        await vi.advanceTimersByTimeAsync(0);
        expect(ctx.manager.play).toHaveBeenCalledTimes(1);
        ctx.trigger('playbackstart');
        await vi.advanceTimersByTimeAsync(TRIAL_PLAY_MS);
        vi.useRealTimers();
        await flush();
        expect(ctx.manager.stop).toHaveBeenCalled();

        const e3 = ctx.calls.find(c => c.url?.includes('playback/outcomes'));
        const sessionId = JSON.parse(e3?.data ?? '{}').play_session_id;
        expect(sessionId).toMatch(/^jlt-/);
        const questions = document.querySelector('.jlDeviceTrialDialog') as HTMLElement;
        expect(Array.from(questions.querySelectorAll('.jlTrialQuestion')).map(l => l.textContent)).toEqual([ ...S.trialQuestions ]);
        const confirmButton = q(questions, '.jlTrialConfirm') as HTMLButtonElement;
        expect(confirmButton.disabled).toBe(true);
        for (const box of Array.from(questions.querySelectorAll('input'))) {
            box.checked = true;
            box.dispatchEvent(new Event('change'));
        }
        expect(confirmButton.disabled).toBe(false);
        confirmButton.click();
        await flush();
        const e7 = ctx.calls.find(c => c.url?.includes('/decision'));
        expect(JSON.parse(e7?.data ?? '{}')).toEqual({ decision: 'confirm', test_play_session_id: sessionId });
        expect(text(ctx.root)).toContain(S.trialConfirmed);
    });

    it('(b) bevestigen zonder gelukte proefsessie: 409 test_session_required en de regel blijft "voorgesteld"', async () => {
        const ctx = setup({ decision: error(409, 'conflict', 'test_session_required') });
        ctx.setMethod('Transcode');
        await startTrial(ctx);
        vi.useFakeTimers();
        (q(document.body, '.jlTrialStart') as HTMLButtonElement).click();
        await vi.advanceTimersByTimeAsync(0);
        ctx.trigger('playbackstart');
        await vi.advanceTimersByTimeAsync(TRIAL_PLAY_MS);
        vi.useRealTimers();
        await flush();
        expect(ctx.calls.some(c => c.url?.includes('playback/outcomes'))).toBe(false);
        const questions = document.querySelector('.jlDeviceTrialDialog') as HTMLElement;
        expect(questions.textContent).toContain(S.trialNotDirect);
        await ctx.page.decideAfterTrial(rule(), 'confirm');
        const e7 = ctx.calls.find(c => c.url?.includes('/decision'));
        expect(JSON.parse(e7?.data ?? '{}')).toEqual({ decision: 'confirm' });
        expect(text(ctx.root)).toContain(S.errors.test_session_required);
        expect(q(ctx.root, '[data-rule-id="r-1"]')?.getAttribute('data-state')).toBe('voorgesteld');
    });

    it('(d) een fout bij het afspelen in de proef geeft automatisch "afgewezen (technisch)" (E7 reject, geen E3)', async () => {
        const ctx = setup();
        await startTrial(ctx);
        (q(document.body, '.jlTrialStart') as HTMLButtonElement).click();
        await flush();
        ctx.trigger('playbackerror');
        await flush();
        expect(ctx.calls.some(c => c.url?.includes('playback/outcomes'))).toBe(false);
        const e7 = ctx.calls.find(c => c.url?.includes('/decision'));
        expect(JSON.parse(e7?.data ?? '{}')).toEqual({ decision: 'reject' });
        expect(text(ctx.root)).toContain(S.trialRejectedTechnical);
    });

    it('(e) geen geschikte titel: "Geen titel met dit formaat gevonden" en geen proef', async () => {
        const ctx = setup({}, { items: [] });
        await startTrial(ctx);
        const dialog = document.querySelector('.jlDeviceTrialDialog') as HTMLElement;
        expect(dialog.textContent).toContain(S.trialNoTitle);
        expect(q(dialog, '.jlTrialStart')).toBeNull();
        expect(ctx.manager.play).not.toHaveBeenCalled();
        expect(writes(ctx.calls)).toHaveLength(0);
    });
});
/* eslint-enable @typescript-eslint/naming-convention */
