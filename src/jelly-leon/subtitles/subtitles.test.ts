/* eslint-disable @typescript-eslint/naming-convention -- JSON-velden van de server-API (snake_case) */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeApiClient, type FakeCall, response } from 'jelly-leon/device/testUtils';
import { jlHook } from 'jelly-leon/hooks';
import itemQualityLabel from 'jelly-leon/quality/itemLabel';

import type { SubItemStatus } from './api';
import { JOB_POLL_MS, openSubtitlesDialog, type SubContext } from './dialog';
import subtitlesEntry, { ENTRY_CLASS } from './entry';
import { NL_STATUS, TRANSLATION_OFF_TEXT } from './strings';
import { errorText, openSubDialog, recoverFocus, trapFocus } from './ui';

vi.mock('components/layoutManager', () => ({ default: { tv: false } }));
vi.mock('components/dialogHelper/dialogHelper', () => ({
    default: {
        createDialog: vi.fn(() => {
            const dlg = document.createElement('div');
            dlg.className = 'dialog';
            document.body.appendChild(dlg);
            return dlg;
        }),
        open: vi.fn(() => Promise.resolve()),
        close: vi.fn((dlg: HTMLElement) => {
            dlg.dispatchEvent(new CustomEvent('close'));
            dlg.remove();
        })
    }
}));
vi.mock('components/formdialog.scss', () => ({}));
vi.mock('./subtitles.scss', () => ({}));
vi.mock('jelly-leon/recommendations/dialogs.scss', () => ({}));
vi.mock('elements/emby-button/emby-button', () => ({}));
vi.mock('elements/emby-button/paper-icon-button-light', () => ({}));
vi.mock('elements/emby-checkbox/emby-checkbox', () => ({}));
vi.mock('elements/emby-input/emby-input', () => ({}));
vi.mock('elements/emby-select/emby-select', () => ({}));
vi.mock('jelly-leon/quality/itemLabel', () => ({ default: vi.fn() }));

const ITEM = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const TR = 'f'.repeat(32);
const XSS = '<script>window.__jlSubXss=1</script>';

export function status(overrides: Partial<SubItemStatus> = {}): SubItemStatus {
    return {
        item_id: 'a1b2c3d4-e5f6-0718-293a-4b5c6d7e8f90',
        nl_status: 'te_beoordelen',
        reason_nl: 'Wacht op een beheerder',
        wait_until: null,
        tracks: [ { track_key: 'ext:' + 'a'.repeat(64), stream_index: 2, kind: 'text', language: 'eng', origin: 'extern_media', flags: [], source_score: 0.9, sync_verdict: 'geaccepteerd' } ],
        translations: [ { translation_id: TR, status: 'te_beoordelen', source_language: 'en', revision: 1, quality_score: 0.82, published_track_key: null, etag: '"r1-v1"' } ],
        engine: 'klaar',
        permissions: { can_request: true, can_edit: true },
        ...overrides
    };
}

type Route = (call: FakeCall) => Response | undefined;

export function api(route: Route = () => undefined, item: SubItemStatus | (() => SubItemStatus) = status()) {
    return fakeApiClient(call => {
        const own = route(call);
        if (own) return own;
        if (call.type === 'GET' && call.url?.includes(`/subtitles/items/${ITEM}`)) return response(200, typeof item === 'function' ? item() : item);
        return response(404, { code: 'not_found' });
    });
}

function ctx(apiClient: SubContext['apiClient'], extra: Partial<SubContext> = {}): SubContext {
    return { apiClient, itemId: ITEM, item: { Type: 'Movie' }, play: vi.fn(() => Promise.resolve()), ...extra };
}

async function flush(times = 6): Promise<void> {
    for (let i = 0; i < times; i++) await Promise.resolve();
    await new Promise(r => setTimeout(r, 0));
}

function dialogText(): string {
    return document.querySelector('.jlSubtitlesDialog')?.textContent ?? '';
}

function q<T extends HTMLElement = HTMLElement>(selector: string): T | null {
    return document.querySelector<T>(selector);
}

beforeEach(() => {
    document.body.textContent = '';
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

function detailPage(): HTMLElement {
    const page = document.createElement('div');
    const buttons = document.createElement('div');
    buttons.className = 'mainDetailButtons';
    const play = document.createElement('button');
    play.className = 'btnPlay';
    buttons.appendChild(play);
    page.appendChild(buttons);
    document.body.appendChild(page);
    return page;
}

describe('Jelly Leon: ingang "Ondertitels (Jelly Leon)" op de itempagina (W2)', () => {
    it('should add exactly one entry button when route 1 answers for this item (only the item ID in the request)', async () => {
        const page = detailPage();
        const { apiClient, calls } = api();
        await subtitlesEntry({ page, item: { Id: ITEM }, apiClient });
        await subtitlesEntry({ page, item: { Id: ITEM }, apiClient });
        const entries = page.querySelectorAll(`.${ENTRY_CLASS}`);
        expect(entries).toHaveLength(1);
        expect(entries[0].getAttribute('aria-label')).toBe('Ondertitels (Jelly Leon)');
        expect(calls.every(c => c.url === `http://srv/media/v1/subtitles/items/${ITEM}`)).toBe(true);
    });

    it.each([
        [ 'kinderprofiel of stock-server (404)', response(404, { code: 'not_found' }) ],
        [ 'module niet beschikbaar (501)', response(501, { code: 'capability_unavailable' }) ],
        [ 'geen recht (403)', response(403, { code: 'forbidden' }) ],
        [ 'serverfout (500)', response(500, {}) ],
        [ 'antwoord voor een ander item', response(200, status({ item_id: '00000000-0000-0000-0000-000000000000' })) ]
    ])('should show no entry and log nothing for %s (b, e)', async (_naam, answer) => {
        const page = detailPage();
        const { apiClient } = fakeApiClient(() => answer);
        await subtitlesEntry({ page, item: { Id: ITEM }, apiClient });
        expect(page.querySelectorAll(`.${ENTRY_CLASS}`)).toHaveLength(0);
        expect(console.warn).not.toHaveBeenCalled();
        expect(console.error).not.toHaveBeenCalled();
    });

    it('should keep the upstream page and the quality label working when the subtitles consumer throws (d)', async () => {
        const page = detailPage();
        const broken = { getUrl: () => {
            throw new TypeError('geforceerd');
        }, fetch: vi.fn() };
        const hookCtx = { page, item: { Id: ITEM }, apiClient: broken };
        await expect(jlHook('itemdetails.reload', hookCtx)).resolves.toBeUndefined();
        expect(itemQualityLabel).toHaveBeenCalledWith(hookCtx);
        expect(page.querySelector('.btnPlay')).not.toBeNull();
        expect(page.querySelectorAll(`.${ENTRY_CLASS}`)).toHaveLength(0);
    });

    it('should still add the subtitles entry when the quality label throws (d, other direction)', async () => {
        const page = detailPage();
        vi.mocked(itemQualityLabel).mockImplementationOnce(() => {
            throw new TypeError('geforceerd');
        });
        const { apiClient } = api();
        const hookCtx = { page, item: { Id: ITEM }, apiClient };
        await expect(jlHook('itemdetails.reload', hookCtx)).resolves.toBeUndefined();
        expect(itemQualityLabel).toHaveBeenCalledWith(hookCtx);
        expect(page.querySelector('.btnPlay')).not.toBeNull();
        expect(page.querySelectorAll(`.${ENTRY_CLASS}`)).toHaveLength(1);
    });
});

describe('Jelly Leon: dialoog "Ondertitels (Jelly Leon)" (W2)', () => {
    it('should give every nl_status its own Dutch text and never a green tone for an unknown value', async () => {
        const texts = new Set(Object.values(NL_STATUS).map(v => v.text));
        expect(texts.size).toBe(Object.keys(NL_STATUS).length);
        expect(Object.keys(NL_STATUS).sort((a, b) => a.localeCompare(b))).toEqual([ 'geblokkeerd', 'in_wachtrij', 'machine_gepubliceerd', 'menselijk_aanwezig',
            'niet_mogelijk', 'onbekend', 'te_beoordelen', 'uit', 'wacht_op_mediaguard', 'wacht_op_spoorkeuze' ]);
        for (const value of [ 'onbekend', 'iets_nieuws' ]) {
            document.body.textContent = '';
            const { apiClient } = api(undefined, status({ nl_status: value }));
            openSubtitlesDialog(ctx(apiClient));
            await flush();
            const bar = q('.jlSubStatus');
            expect(bar?.className).toContain('jlSubTone-onbekend');
            expect(bar?.className).not.toContain('jlSubTone-goed');
        }
    });

    it('should show the status, reason, sources and quality summary as plain text (f)', async () => {
        const { apiClient } = api(undefined, status({ reason_nl: XSS, tracks: [ { language: XSS, kind: 'text', origin: 'extern_media', flags: [], sync_verdict: 'geaccepteerd' } ] }));
        openSubtitlesDialog(ctx(apiClient));
        await flush();
        expect(dialogText()).toContain('Vertaling wacht op beoordeling');
        expect(dialogText()).toContain(XSS);
        expect(dialogText()).toContain('82%');
        expect(document.querySelectorAll('.jlSubtitlesDialog script')).toHaveLength(0);
    });

    it('should show loading, then the empty state', async () => {
        const { apiClient } = api(undefined, status({ tracks: [], translations: [] }));
        openSubtitlesDialog(ctx(apiClient));
        expect(dialogText()).toContain('Laden');
        await flush();
        expect(dialogText()).toContain('Nog geen ondertitelsporen of vertalingen');
    });

    it('should show the error state with a retry button', async () => {
        let fail = true;
        const { apiClient } = api(c => (fail && c.url?.includes('/items/') ? response(500, {}) : undefined));
        openSubtitlesDialog(ctx(apiClient));
        await flush();
        expect(q('.jlSubLoadError')?.textContent).toBe('Dat lukte nu niet. Probeer het later opnieuw.');
        fail = false;
        q<HTMLButtonElement>('.jlSubRetry')?.click();
        await flush();
        expect(dialogText()).toContain('Vertaling wacht op beoordeling');
    });

    it('should show no buttons for a user without rights (a)', async () => {
        const { apiClient } = api(undefined, status({ permissions: { can_request: false, can_edit: false } }));
        openSubtitlesDialog(ctx(apiClient));
        await flush();
        expect(document.querySelectorAll('.jlSubTranslate, .jlSubSync, .jlSubCorrect, .jlSubReview')).toHaveLength(0);
        expect(q('.jlSubNoRights')).not.toBeNull();
    });

    it('should show the request, correct and review buttons only with the server rights', async () => {
        const { apiClient } = api();
        openSubtitlesDialog(ctx(apiClient));
        await flush();
        expect(q('.jlSubTranslate')?.textContent).toBe('Maak Nederlandse vertaling');
        expect(q('.jlSubSync')?.textContent).toBe('Maak gesynchroniseerde kopie');
        expect(q('.jlSubCorrect')?.textContent).toBe('Corrigeer');
        expect(Array.from(document.querySelectorAll('.jlSubReview'), b => b.textContent)).toEqual([ 'Goedkeuren', 'Afkeuren', 'Verberg' ]);
    });

    it.each([ [ 'nl_status uit', status({ nl_status: 'uit' }) ], [ 'motor uit', status({ engine: 'uit' }) ] ])(
        'should show the exact off text and no translate button (%s)', async (_naam, body) => {
            const { apiClient } = api(undefined, body);
            openSubtitlesDialog(ctx(apiClient));
            await flush();
            expect(q('.jlSubOff')?.textContent).toBe(TRANSLATION_OFF_TEXT);
            expect(q('.jlSubTranslate')).toBeNull();
            expect(q('.jlSubSync')).not.toBeNull();
        });

    it('should switch to the off text and remove the translate button on 501 capability_unavailable (c)', async () => {
        const { apiClient } = api(c => (c.type === 'POST' && c.url?.endsWith('/jobs') ? response(501, { code: 'capability_unavailable' }) : undefined));
        openSubtitlesDialog(ctx(apiClient));
        await flush();
        q<HTMLButtonElement>('.jlSubTranslate')?.click();
        await flush();
        expect(q('.jlSubOff')?.textContent).toBe('Vertalen staat uit op deze server. Synchroniseren en controleren werken wel.');
        expect(q('.jlSubTranslate')).toBeNull();
    });

    it('should request a job and poll its progress calmly until done', async () => {
        vi.useFakeTimers();
        let polls = 0;
        const { apiClient, calls } = api(c => {
            if (c.type === 'POST' && c.url?.endsWith(`/items/${ITEM}/jobs`)) return response(202, { job_id: '11111111-2222-4333-8444-555555555555', status: 'queued', position: 2, links: { job: 'x' } });
            if (c.url?.includes('/jobs/')) {
                polls += 1;
                if (polls === 1) return response(200, { job_id: 'x', status: 'queued', phase: 'translate', progress: 0 });
                return response(200, polls < 3 ?
                    { job_id: 'x', status: 'queued', phase: 'translate', progress: 0.4 } :
                    { job_id: 'x', status: 'done', phase: 'qc', progress: 1 });
            }
            return undefined;
        });
        openSubtitlesDialog(ctx(apiClient));
        await vi.advanceTimersByTimeAsync(0);
        q<HTMLButtonElement>('.jlSubTranslate')?.click();
        await vi.advanceTimersByTimeAsync(0);
        const post = calls.find(c => c.type === 'POST');
        expect(JSON.parse(post?.data ?? '{}')).toEqual({ mode: 'translate', target_language: 'nl' });
        expect(post?.headers?.['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
        expect(q('.jlSubJob')?.textContent).toContain('positie 2');
        await vi.advanceTimersByTimeAsync(JOB_POLL_MS - 1);
        expect(polls).toBe(0);
        await vi.advanceTimersByTimeAsync(1);
        // In de wachtrij met voortgang 0: de wachtrijtekst, geen "0%".
        expect(q('.jlSubJob')?.textContent).toBe('De vertaling staat in de wachtrij en begint zodra de server eraan toe is.');
        expect(q('.jlSubProgress')).toBeNull();
        await vi.advanceTimersByTimeAsync(JOB_POLL_MS);
        expect(q('.jlSubJob')?.textContent).toContain('40%');
        await vi.advanceTimersByTimeAsync(JOB_POLL_MS);
        expect(polls).toBe(3);
        await vi.advanceTimersByTimeAsync(JOB_POLL_MS * 4);
        expect(polls).toBe(3);
    });

    it('should stop polling the job when the dialog closes: no requests after closing (g)', async () => {
        vi.useFakeTimers();
        const { apiClient, calls } = api(c => (c.url?.includes('/jobs/') ? response(200, { job_id: 'x', status: 'queued', progress: 0 }) : undefined));
        const dialog = openSubtitlesDialog(ctx(apiClient));
        await vi.advanceTimersByTimeAsync(0);
        dialog.track('11111111-2222-4333-8444-555555555555');
        await vi.advanceTimersByTimeAsync(JOB_POLL_MS);
        const before = calls.length;
        expect(calls.some(c => c.url?.includes('/jobs/'))).toBe(true);
        dialog.dialog.close();
        await vi.advanceTimersByTimeAsync(JOB_POLL_MS * 10);
        expect(calls.length).toBe(before);
    });

    it('should not send a request when the dialog closes while a poll is answered', async () => {
        vi.useFakeTimers();
        const pending: { resolve?: (r: Response) => void } = {};
        const { apiClient, calls } = api();
        const slow = { ...apiClient, fetch: vi.fn((c: FakeCall) => {
            calls.push(c);
            if (c.url?.includes('/jobs/')) {
                return new Promise<Response>(r => {
                    pending.resolve = r;
                });
            }
            return apiClient.fetch(c as never);
        }) } as unknown as SubContext['apiClient'];
        const dialog = openSubtitlesDialog(ctx(slow));
        await vi.advanceTimersByTimeAsync(0);
        dialog.track('11111111-2222-4333-8444-555555555555');
        await vi.advanceTimersByTimeAsync(JOB_POLL_MS);
        dialog.dialog.close();
        const before = calls.length;
        pending.resolve?.(response(200, { status: 'queued', progress: 0.5 }));
        await vi.advanceTimersByTimeAsync(JOB_POLL_MS * 10);
        expect(calls.length).toBe(before);
    });

    it('should send feedback exactly once with an Idempotency-Key', async () => {
        const { apiClient, calls } = api(c => (c.url?.endsWith('/feedback') ? response(200, { votes: { goed: 1, slecht: 0 } }) : undefined),
            status({ translations: [ { translation_id: TR, status: 'gepubliceerd', source_language: 'en', revision: 2, quality_score: 0.9, published_track_key: null, etag: '"r2-v3"' } ] }));
        openSubtitlesDialog(ctx(apiClient));
        await flush();
        expect(dialogText()).toContain('Klopt deze vertaling?');
        const good = q<HTMLButtonElement>('.jlSubFeedbackGood');
        good?.click();
        good?.click();
        q<HTMLButtonElement>('.jlSubFeedbackBad')?.click();
        await flush();
        const sent = calls.filter(c => c.url?.endsWith(`/translations/${TR}/feedback`));
        expect(sent).toHaveLength(1);
        expect(JSON.parse(sent[0].data ?? '{}')).toEqual({ rating: 'goed' });
        expect(sent[0].headers?.['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
        expect(q('.jlSubFeedbackThanks')?.textContent).toBe('Bedankt, je reactie is verstuurd.');
    });

    it('should approve with If-Match and Idempotency-Key and reload the status', async () => {
        const { apiClient, calls } = api(c => (c.url?.endsWith('/review') ? response(200, { translation_id: TR, status: 'gepubliceerd', revision: 1, etag: '"r1-v2"' }) : undefined));
        openSubtitlesDialog(ctx(apiClient));
        await flush();
        q<HTMLButtonElement>('.jlSubReview-approve')?.click();
        await flush();
        const post = calls.find(c => c.url?.endsWith('/review'));
        expect(JSON.parse(post?.data ?? '{}')).toEqual({ decision: 'approve' });
        expect(post?.headers?.['If-Match']).toBe('"r1-v1"');
        expect(post?.headers?.['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
        expect(calls.filter(c => c.url?.includes('/subtitles/items/'))).toHaveLength(2);
        expect(dialogText()).toContain('Goedkeuren publiceert de vertaling direct');
    });

    it('should offer Herstel from revision 2 and send the previous revision (contract: restore of the current one is 404)', async () => {
        const { apiClient, calls } = api(c => (c.url?.endsWith('/review') ? response(200, {}) : undefined),
            status({ translations: [ { translation_id: TR, status: 'verborgen', source_language: 'en', revision: 3, quality_score: 0.7, published_track_key: null, etag: '"r3-v5"' } ] }));
        openSubtitlesDialog(ctx(apiClient));
        await flush();
        expect(Array.from(document.querySelectorAll('.jlSubReview'), b => b.textContent)).toEqual([ 'Herstel' ]);
        q<HTMLButtonElement>('.jlSubReview-restore')?.click();
        await flush();
        const post = calls.find(c => c.url?.endsWith('/review'));
        expect(JSON.parse(post?.data ?? '{}')).toEqual({ decision: 'restore', revision: 2 });
        expect(post?.headers?.['If-Match']).toBe('"r3-v5"');
    });

    it.each([ 'verborgen', 'afgekeurd', 'te_beoordelen' ])('should not offer Herstel at revision 1 and offer it at revision 2 (%s)', async state => {
        for (const [ revision, expected ] of [ [ 1, false ], [ 2, true ] ] as const) {
            document.body.textContent = '';
            const { apiClient, calls } = api(c => (c.url?.endsWith('/review') ? response(200, {}) : undefined),
                status({ translations: [ { translation_id: TR, status: state, source_language: 'en', revision, quality_score: 0.7, published_track_key: null, etag: `"r${revision}-v1"` } ] }));
            openSubtitlesDialog(ctx(apiClient));
            await flush();
            expect(q('.jlSubReview-restore') !== null).toBe(expected);
            if (!expected) continue;
            q<HTMLButtonElement>('.jlSubReview-restore')?.click();
            await flush();
            expect(JSON.parse(calls.find(c => c.url?.endsWith('/review'))?.data ?? '{}')).toEqual({ decision: 'restore', revision: revision - 1 });
        }
    });

    it.each([
        [ 409, { code: 'conflict', details: { reason: 'job_already_queued' } }, {}, 'Er staat al een vertaling voor dit item in de wachtrij.' ],
        [ 412, { code: 'precondition_failed', details: { huidige_etag: '"r1-v9"' } }, {}, 'Iemand anders heeft dit intussen aangepast. Herlaad en probeer opnieuw.' ],
        [ 422, { code: 'validation_error', details: { fouten: [ { veld: 'decision', code: 'quality_blocked' } ] } }, {}, 'Goedkeuren kan niet: de kwaliteitscontrole blokkeert deze vertaling.' ],
        [ 428, { code: 'precondition_required' }, {}, 'De versiecontrole ontbrak in dit verzoek. Herlaad en probeer opnieuw.' ],
        [ 501, { code: 'capability_unavailable' }, {}, TRANSLATION_OFF_TEXT ],
        [ 503, { code: 'engine_unavailable' }, { 'Retry-After': '30' }, 'De server is tijdelijk niet beschikbaar. Probeer het over 30 seconden opnieuw.' ]
    ])('should give a readable Dutch message for %s', async (code, body, headers, text) => {
        const { apiClient } = fakeApiClient(() => response(code, body, headers));
        const error = await apiClient.fetch({ type: 'GET', url: 'x' } as never).catch(async (e: unknown) => {
            const { toSubError } = await import('./api');
            return toSubError(e);
        });
        expect(errorText(error)).toBe(text);
    });

    it('should respect Retry-After on 503: the button stays off until the time has passed', async () => {
        vi.useFakeTimers();
        const { apiClient } = api(c => (c.url?.endsWith('/review') ? response(503, { code: 'storage_unavailable' }, { 'Retry-After': '20' }) : undefined));
        openSubtitlesDialog(ctx(apiClient));
        await vi.advanceTimersByTimeAsync(0);
        const approve = q<HTMLButtonElement>('.jlSubReview-approve');
        approve?.click();
        await vi.advanceTimersByTimeAsync(0);
        expect(dialogText()).toContain('Probeer het over 20 seconden opnieuw.');
        expect(approve?.disabled).toBe(true);
        await vi.advanceTimersByTimeAsync(19000);
        expect(approve?.disabled).toBe(true);
        await vi.advanceTimersByTimeAsync(1000);
        expect(approve?.disabled).toBe(false);
    });

    it('should keep Tab focus inside the dialog and close on Escape', () => {
        const dlg = document.createElement('div');
        const a = document.createElement('button');
        const b = document.createElement('button');
        dlg.append(a, b);
        document.body.appendChild(dlg);
        const close = vi.fn();
        trapFocus(dlg, close);
        // jsdom tekent niets (offsetParent is null): de trap valt terug op het actieve element.
        Object.defineProperty(a, 'offsetParent', { get: () => document.body });
        Object.defineProperty(b, 'offsetParent', { get: () => document.body });
        b.focus();
        b.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
        expect(document.activeElement).toBe(a);
        a.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true }));
        expect(document.activeElement).toBe(b);
        b.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect(close).toHaveBeenCalledTimes(1);
    });

    it('should give focus back to the opener when the dialog closes', () => {
        const opener = document.createElement('button');
        document.body.appendChild(opener);
        opener.focus();
        const dialog = openSubDialog('Titel', 'jlSubTest');
        dialog.close.call(undefined);
        expect(dialog.isClosed()).toBe(true);
        expect(document.activeElement).toBe(opener);
    });

    it('should pull focus that lands outside back into the top dialog', () => {
        const page = document.createElement('button');
        const dlg = document.createElement('div');
        dlg.className = 'jlSubDialog';
        const inner = document.createElement('button');
        dlg.append(inner);
        const upstream = document.createElement('div');
        upstream.className = 'dialogContainer';
        const foreign = document.createElement('button');
        upstream.append(foreign);
        document.body.append(page, dlg, upstream);
        Object.defineProperty(inner, 'offsetParent', { get: () => document.body });
        const stop = recoverFocus(dlg, vi.fn());
        page.focus();
        expect(document.activeElement).toBe(inner);
        foreign.focus();
        expect(document.activeElement).toBe(foreign);
        stop();
        page.focus();
        expect(document.activeElement).toBe(page);
    });

    it('should bring focus back into the top dialog when it fell to the page body', () => {
        const dlg = document.createElement('div');
        dlg.className = 'jlSubDialog';
        const a = document.createElement('button');
        dlg.append(a);
        document.body.appendChild(dlg);
        Object.defineProperty(a, 'offsetParent', { get: () => document.body });
        const close = vi.fn();
        const stop = recoverFocus(dlg, close);
        (document.activeElement as HTMLElement | null)?.blur();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
        expect(document.activeElement).toBe(a);
        a.blur();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect(close).toHaveBeenCalledTimes(1);
        stop();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect(close).toHaveBeenCalledTimes(1);
    });
});
/* eslint-enable @typescript-eslint/naming-convention */
