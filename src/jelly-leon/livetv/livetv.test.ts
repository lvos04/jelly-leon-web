/* eslint-disable @typescript-eslint/naming-convention -- JSON-velden van de server (snake_case) en upstream-velden (PascalCase) */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { jlHook } from 'jelly-leon/hooks';
import { error, fakeApiClient, response, type FakeCall } from 'jelly-leon/device/testUtils';

import beforeCreate from './beforeCreate';
import recordingOverlapWarning, { OVERLAP_CLASS } from './overlapWarning';
import recordingStatus, { STATUS_CLASS } from './recordingStatus';

const confirmMock = vi.hoisted(() => vi.fn());
vi.mock('components/confirm/confirm', () => ({ default: confirmMock }));
vi.mock('components/loading/loading', () => ({ default: { show: vi.fn(), hide: vi.fn() } }));

const CONFLICT = { id: 'a1', title: 'Journaal', channel_id: 'c1', tuner_id: 't1', start: '2026-12-10T19:00:00Z', end: '2026-12-10T20:00:00Z', transcode: false, status: 'gepland' };
const SETTINGS = { tuners: [ { id: 't1', max_concurrent: 1 } ] };
const TIMER = { Name: 'Film', ChannelId: 'c1', StartDate: '2026-12-10T19:30:00Z', EndDate: '2026-12-10T21:00:00Z' };

function dialog(): HTMLElement {
    const d = document.createElement('div');
    d.innerHTML = '<form><input id="txtPrePaddingMinutes" value="0"><input id="txtPostPaddingMinutes" value="0"></form>';
    document.body.appendChild(d);
    return d;
}

function server(overlap: boolean, extra: Record<string, unknown> = {}) {
    return (call: FakeCall) => {
        if (call.url?.endsWith('/settings')) return response(200, SETTINGS);
        if (call.url?.endsWith('/overlap-check')) {
            return response(200, { overlap, conflicts: overlap ? [ CONFLICT ] : [], constraints: overlap ? [ { code: 'tuner_capacity', tuner_id: 't1', max: 1 } ] : [], ...extra });
        }
        if (call.url?.endsWith('/status')) return response(200, { module: 'livetv', observed_at: 'x', recordings: { gepland: 1, bezig: 1 }, recording_path_configured: true, tuners: 1, gpu_lane_slots: 0, guide: {} });
        if (call.url?.includes('/recordings')) return response(200, { items: [ CONFLICT, { ...CONFLICT, id: 'a2', title: 'Sport', status: 'mislukt' } ] });
        return response(404);
    };
}

beforeEach(() => {
    confirmMock.mockReset();
    document.body.innerHTML = '';
    vi.spyOn(console, 'warn').mockImplementation(() => { /* stil */ });
});

describe('Jelly Leon: overlapwaarschuwing in de opname-editor (JLW-0014)', () => {
    it('should show the warning with constraints and conflicting recordings before saving', async () => {
        const context = dialog();
        const { apiClient, calls } = fakeApiClient(server(true));
        await recordingOverlapWarning({ context, item: TIMER, apiClient });
        const box = context.querySelector(`.${OVERLAP_CLASS}`);
        expect(box?.textContent).toContain('Let op: overlap met andere opnames');
        expect(box?.textContent).toContain('Tuner vol (maximaal gelijktijdig: 1)');
        expect(box?.textContent).toContain('Journaal');
        expect(box?.textContent).toContain('Gepland');
        expect(box?.querySelector('script, a, img')).toBeNull();
        const post = calls.find(c => c.url?.endsWith('/overlap-check'));
        expect(post?.type).toBe('POST');
        expect(post?.headers?.['Idempotency-Key']).toBeTruthy();
        expect(JSON.parse(post?.data ?? '{}')).toMatchObject({ channel_id: 'c1', tuner_id: 't1', start: '2026-12-10T19:30:00.000Z' });
    });

    it('should show no warning without overlap', async () => {
        const context = dialog();
        await recordingOverlapWarning({ context, item: TIMER, apiClient: fakeApiClient(server(false)).apiClient });
        expect(context.querySelector(`.${OVERLAP_CLASS}`)).toBeNull();
    });

    it('should add padding to the checked interval and recheck on change', async () => {
        vi.useFakeTimers();
        const context = dialog();
        const { apiClient, calls } = fakeApiClient(server(false));
        await recordingOverlapWarning({ context, item: TIMER, apiClient });
        (context.querySelector('#txtPrePaddingMinutes') as HTMLInputElement).value = '30';
        context.querySelector('#txtPrePaddingMinutes')?.dispatchEvent(new Event('change'));
        await vi.advanceTimersByTimeAsync(500);
        vi.useRealTimers();
        const last = JSON.parse(calls.filter(c => c.url?.endsWith('/overlap-check')).pop()?.data ?? '{}') as { start: string };
        expect(last.start).toBe('2026-12-10T19:00:00.000Z');
    });

    it.each([
        [ 'module uit (404)', () => response(404) ],
        [ 'geen beheerder (403)', () => error(403, 'forbidden') ],
        [ 'serverfout (500)', () => error(500, 'internal') ],
        [ 'ongeldig antwoord', () => response(200, { nee: true }) ]
    ])('should leave the dialog equal to stock when the server says: %s', async (_naam, answer) => {
        const context = dialog();
        const before = context.innerHTML;
        const { apiClient, calls } = fakeApiClient(() => answer());
        await recordingOverlapWarning({ context, item: TIMER, apiClient });
        expect(context.innerHTML).toBe(before);
        expect(calls.every(c => c.type === 'GET')).toBe(true);
    });

    it('should leave the dialog equal to stock when a tuner check fails', async () => {
        const context = dialog();
        const before = context.innerHTML;
        const base = server(true);
        const { apiClient } = fakeApiClient(c => (c.url?.endsWith('/overlap-check') ? error(500, 'x') : base(c)));
        await recordingOverlapWarning({ context, item: TIMER, apiClient });
        expect(context.innerHTML).toBe(before);
    });
});

describe('Jelly Leon: opnamestatus op het opnamescherm (JLW-0015)', () => {
    it('should list the recordings with their statuses and counters', async () => {
        const tab = dialog();
        await recordingStatus({ tabContent: tab, apiClient: fakeApiClient(server(false)).apiClient });
        const text = tab.querySelector(`.${STATUS_CLASS}`)?.textContent ?? '';
        expect(text).toContain('Opnamestatus (Jelly Leon)');
        expect(text).toContain('Gepland: 1');
        expect(text).toContain('Journaal');
        expect(text).toContain('Mislukt');
    });

    it('should show the empty state', async () => {
        const tab = dialog();
        const base = server(false);
        const { apiClient } = fakeApiClient(c => (c.url?.includes('/recordings') ? response(200, { items: [] }) : base(c)));
        await recordingStatus({ tabContent: tab, apiClient });
        expect(tab.querySelector(`.${STATUS_CLASS}`)?.textContent).toContain('Geen opnames gepland.');
    });

    it('should show an error line when only the list fails', async () => {
        const tab = dialog();
        const base = server(false);
        const { apiClient } = fakeApiClient(c => (c.url?.includes('/recordings') ? error(500, 'x') : base(c)));
        await recordingStatus({ tabContent: tab, apiClient });
        expect(tab.querySelector(`.${STATUS_CLASS}`)?.textContent).toContain('Opnamestatus kon niet worden geladen.');
    });

    it.each([ 404, 403, 500 ])('should add nothing when the status route answers %i', async status => {
        const tab = dialog();
        const before = tab.innerHTML;
        await recordingStatus({ tabContent: tab, apiClient: fakeApiClient(() => error(status, 'x')).apiClient });
        expect(tab.innerHTML).toBe(before);
    });

    it('should not duplicate the block on a second call', async () => {
        const tab = dialog();
        const { apiClient } = fakeApiClient(server(false));
        await recordingStatus({ tabContent: tab, apiClient });
        await recordingStatus({ tabContent: tab, apiClient });
        expect(tab.querySelectorAll(`.${STATUS_CLASS}`)).toHaveLength(1);
    });
});

describe('Jelly Leon: overlap bij bewerken, upstream-timers en veel tuners (JLW-0014)', () => {
    const postBodies = (calls: FakeCall[]) => calls.filter(c => c.url?.endsWith('/overlap-check')).map(c => JSON.parse(c.data ?? '{}') as Record<string, unknown>);

    it('should send exclude_timer_id for an existing timer so it does not conflict with itself', async () => {
        const { apiClient, calls } = fakeApiClient(server(false));
        await recordingOverlapWarning({ context: dialog(), item: { ...TIMER, Id: 'timer-1' }, apiClient });
        expect(postBodies(calls)[0]).toMatchObject({ exclude_timer_id: 'timer-1' });
    });

    it('should omit exclude_timer_id when the id is missing or longer than 64 characters', async () => {
        const { apiClient, calls } = fakeApiClient(server(false));
        await recordingOverlapWarning({ context: dialog(), item: TIMER, apiClient });
        await recordingOverlapWarning({ context: dialog(), item: { ...TIMER, Id: 'x'.repeat(65) }, apiClient });
        for (const body of postBodies(calls)) expect(body).not.toHaveProperty('exclude_timer_id');
    });

    it('should show an upstream timer conflict that has tuner_id null', async () => {
        const upstream = { ...CONFLICT, id: 'u1', title: 'Nieuws', tuner_id: null, source: 'upstream_timer' };
        const context = dialog();
        const { apiClient } = fakeApiClient(c => (c.url?.endsWith('/overlap-check') ?
            response(200, { overlap: true, conflicts: [ upstream ], constraints: [ { code: 'tuner_capacity', tuner_id: 't1', max: 2 } ] }) : server(true)(c)));
        await recordingOverlapWarning({ context, item: TIMER, apiClient });
        const text = context.querySelector(`.${OVERLAP_CLASS}`)?.textContent ?? '';
        expect(text).toContain('Nieuws');
        expect(text).toContain('Live TV-timer, Gepland');
    });

    it('should list a capacity line only once when several tuners are full', async () => {
        const context = dialog();
        const base = server(true);
        const { apiClient } = fakeApiClient(c => (c.url?.endsWith('/settings') ? response(200, { tuners: [ { id: 't1' }, { id: 't2' } ] }) : base(c)));
        await recordingOverlapWarning({ context, item: TIMER, apiClient });
        const text = context.querySelector(`.${OVERLAP_CLASS}`)?.textContent ?? '';
        expect(text.match(/Tuner vol/g)).toHaveLength(1);
    });

    it('should check all tuners beyond eight: 9th tuner free means no warning', async () => {
        const ids = Array.from({ length: 9 }, (_v, i) => `t${i + 1}`);
        const context = dialog();
        const { apiClient, calls } = fakeApiClient(c => {
            if (c.url?.endsWith('/settings')) return response(200, { tuners: ids.map(id => ({ id })) });
            const body = JSON.parse(c.data ?? '{}') as { tuner_id: string };
            const full = body.tuner_id !== 't9';
            return response(200, { overlap: full, conflicts: full ? [ CONFLICT ] : [], constraints: full ? [ { code: 'tuner_capacity', tuner_id: body.tuner_id, max: 1 } ] : [] });
        });
        await recordingOverlapWarning({ context, item: TIMER, apiClient });
        expect(postBodies(calls)).toHaveLength(9);
        expect(context.querySelector(`.${OVERLAP_CLASS}`)).toBeNull();
    });
});

describe('Jelly Leon: overlapwaarschuwing vóór het aanmaken (JLW-0016, EX38)', () => {
    const DEFAULTS = { ...TIMER, PrePaddingSeconds: 300, PostPaddingSeconds: 600 };

    it('should ask for confirmation with conflicts and constraints and continue on OK', async () => {
        confirmMock.mockResolvedValue(undefined);
        const { apiClient, calls } = fakeApiClient(server(true));
        await expect(beforeCreate({ item: DEFAULTS, apiClient })).resolves.toBe(true);
        expect(confirmMock).toHaveBeenCalledTimes(1);
        const options = confirmMock.mock.calls[0][0] as { text: string, confirmText: string };
        expect(options.text).toContain('Journaal');
        expect(options.text).toContain('Tuner vol (maximaal gelijktijdig: 1)');
        expect(options.confirmText).toBe('Toch opnemen');
        const body = JSON.parse(calls.find(c => c.url?.endsWith('/overlap-check'))?.data ?? '{}') as Record<string, unknown>;
        expect(body).toMatchObject({ start: '2026-12-10T19:25:00.000Z', end: '2026-12-10T21:10:00.000Z' });
        expect(body).not.toHaveProperty('exclude_timer_id');
    });

    it('should return false (no timer) when the user cancels', async () => {
        confirmMock.mockRejectedValue(new Error('Confirm dialog rejected'));
        await expect(beforeCreate({ item: DEFAULTS, apiClient: fakeApiClient(server(true)).apiClient })).resolves.toBe(false);
    });

    it('should escape server text in the dialog', async () => {
        confirmMock.mockResolvedValue(undefined);
        const base = server(true);
        const { apiClient } = fakeApiClient(c => (c.url?.endsWith('/overlap-check') ?
            response(200, { overlap: true, conflicts: [ { ...CONFLICT, title: '<img src=x onerror=alert(1)>' } ], constraints: [] }) : base(c)));
        await beforeCreate({ item: DEFAULTS, apiClient });
        const text = (confirmMock.mock.calls[0][0] as { text: string }).text;
        expect(text).not.toContain('<img');
        expect(text).toContain('&lt;img');
    });

    it('should not ask anything without overlap', async () => {
        await expect(beforeCreate({ item: DEFAULTS, apiClient: fakeApiClient(server(false)).apiClient })).resolves.toBe(true);
        expect(confirmMock).not.toHaveBeenCalled();
    });

    it.each([
        [ 'module uit (404)', () => response(404) ],
        [ 'geen beheerder (403)', () => error(403, 'forbidden') ],
        [ 'serverfout (500)', () => error(500, 'internal') ],
        [ 'ongeldig antwoord', () => response(200, { nee: true }) ]
    ])('should let upstream record as stock when the server says: %s', async (_naam, answer) => {
        await expect(beforeCreate({ item: DEFAULTS, apiClient: fakeApiClient(() => answer()).apiClient })).resolves.toBe(true);
        expect(confirmMock).not.toHaveBeenCalled();
    });

    it('should let upstream record when the dialog cannot be shown or the context is empty', async () => {
        await expect(beforeCreate({})).resolves.toBe(true);
        await expect(beforeCreate({ item: { ...DEFAULTS, ChannelId: undefined }, apiClient: fakeApiClient(server(true)).apiClient })).resolves.toBe(true);
    });

    it('should go through the real hook table and only block on false', async () => {
        confirmMock.mockRejectedValue(new Error('x'));
        const { apiClient } = fakeApiClient(server(true));
        await expect(jlHook('livetv.create', { item: DEFAULTS, apiClient })).resolves.toBe(false);
        await expect(jlHook('livetv.create', {})).resolves.toBe(true);
    });
});

describe('Jelly Leon: haken livetv.* (JLW-0014, JLW-0015, JLW-0016)', () => {
    const read = (p: string) => readFileSync(resolve(__dirname, p), 'utf8');
    const lines = (s: string) => s.split('\n').filter(l => l.includes('jlHook'));

    it('should place one import and one fire-and-forget call per upstream file', () => {
        expect(lines(read('../../components/recordingcreator/recordingeditor.js'))).toEqual([
            'import { jlHook } from \'jelly-leon/hooks\';',
            '    void jlHook(\'livetv.recording\', { context, item, apiClient: ServerConnections.getApiClient(currentServerId) });'
        ]);
        expect(lines(read('../../components/recordingcreator/recordinghelper.js'))).toEqual([
            'import { jlHook } from \'jelly-leon/hooks\';',
            '        if (!isSeries && await jlHook(\'livetv.create\', { item, apiClient }) === false) return loading.hide();'
        ]);
        expect(lines(read('../../apps/legacy/controllers/livetv/livetvrecordings.js'))).toEqual([
            'import { jlHook } from \'jelly-leon/hooks\';',
            '            void jlHook(\'livetv.recordings\', { tabContent, apiClient: ApiClient });'
        ]);
    });

    it('should resolve (and leave the DOM alone) when the fork code throws', async () => {
        vi.resetModules();
        vi.doMock('./overlapWarning', () => ({
            default: () => {
                throw new Error('kapot');
            }
        }));
        vi.doMock('./recordingStatus', () => ({ default: () => Promise.reject(new Error('kapot')) }));
        const { jlHook: hook } = await import('jelly-leon/hooks');
        const tab = dialog();
        const before = tab.innerHTML;
        await expect(hook('livetv.recording', { context: tab })).resolves.toBeUndefined();
        await expect(hook('livetv.recordings', { tabContent: tab })).resolves.toBeUndefined();
        expect(tab.innerHTML).toBe(before);
        vi.doUnmock('./overlapWarning');
        vi.doUnmock('./recordingStatus');
    });

    it('should hand the context to the handlers through the real hook table', async () => {
        const tab = dialog();
        await jlHook('livetv.recordings', { tabContent: tab, apiClient: fakeApiClient(server(false)).apiClient });
        expect(tab.querySelector(`.${STATUS_CLASS}`)).not.toBeNull();
    });
});
/* eslint-enable @typescript-eslint/naming-convention */
