/* eslint-disable @typescript-eslint/naming-convention -- JSON-velden van de server-API (snake_case) */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeApiClient, type FakeCall, response } from 'jelly-leon/device/testUtils';

import type { SubCue, SubItemStatus, SubTranslationSummary } from './api';
import { openSubtitlesDialog, type SubContext } from './dialog';
import { CueEditor, localWarnings, openEditor } from './editor';
import { CONFLICT_412_TEXT } from './strings';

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

const ITEM = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const TR = 'f'.repeat(32);
const SERIES = 'b'.repeat(32);
const XSS = '<script>window.__jlSubXss=1</script>';
const SUMMARY: SubTranslationSummary = { translation_id: TR, status: 'te_beoordelen', source_language: 'en', revision: 1, quality_score: 0.8, published_track_key: null, etag: '"r1-v1"' };

function cue(n: number, overrides: Partial<SubCue> = {}): SubCue {
    return {
        cue_id: `c${String(n).padStart(4, '0')}`,
        start_ms: n * 2000,
        end_ms: n * 2000 + 1800,
        source_text: `Source ${n}`,
        text: `Tekst ${n}`,
        cps: 4,
        lines: 1,
        flags: n === 2 ? [ 'tps_boven_doel' ] : [],
        from_memory: n === 3,
        ...overrides
    };
}

interface Server {
    canEdit: boolean;
    etag: string;
    revision: number;
    patchStatus: number;
    putStatus: number;
}

function setup(server: Partial<Server> = {}) {
    const s: Server = { canEdit: true, etag: '"r1-v1"', revision: 1, patchStatus: 200, putStatus: 200, ...server };
    const status = (): SubItemStatus => ({
        item_id: ITEM, nl_status: 'te_beoordelen', reason_nl: 'x', wait_until: null, tracks: [],
        translations: [ SUMMARY ], engine: 'klaar', permissions: { can_request: s.canEdit, can_edit: s.canEdit }
    });
    const { apiClient, calls } = fakeApiClient((c: FakeCall) => {
        const url = c.url ?? '';
        if (url.includes(`/subtitles/items/${ITEM}`)) return response(200, status());
        if (url.includes(`/translations/${TR}/cues`) && c.type === 'GET') {
            const query = new URLSearchParams(url.split('?')[1] ?? '');
            const cursor = Number(query.get('cursor') ?? 0);
            const limit = Number(query.get('limit'));
            const items = Array.from({ length: Math.max(0, Math.min(limit, 120 - cursor)) }, (_v, i) => cue(cursor + i + 1));
            return response(200, { revision: s.revision, items, next_cursor: cursor + limit < 120 ? String(cursor + limit) : null, etag: s.etag }, { ETag: s.etag });
        }
        if (url.includes(`/translations/${TR}/cues`) && c.type === 'PATCH') {
            if (s.patchStatus !== 200) return response(s.patchStatus, { code: 'precondition_failed', details: { huidige_etag: '"r1-v9"' } });
            s.revision += 1;
            s.etag = `"r${s.revision}-v1"`;
            return response(200, { translation_id: TR, status: 'te_beoordelen', revision: s.revision, quality_score: 0.91, etag: s.etag, qc: { score: 0.91, blockers: [] } });
        }
        if (url.includes('/glossary/')) {
            if (c.type === 'PUT') return response(s.putStatus, { scope: 'series', scope_id: SERIES, terms: [], suggestions: [], revision: 4, etag: '"g4"' });
            return response(200, { scope: 'series', scope_id: SERIES, terms: [ { source: 'Leon', target: null, mode: 'niet_vertalen', case_sensitive: true } ],
                suggestions: [ { source: 'Hogwarts', target: null, mode: 'niet_vertalen', count: 3 }, { source: XSS, target: null, mode: 'niet_vertalen', count: 2 } ], revision: 3, etag: '"g3"' });
        }
        return response(404, { code: 'not_found' });
    });
    const play = vi.fn(() => Promise.resolve());
    const ctx: SubContext = { apiClient, itemId: ITEM, item: { Type: 'Episode', SeriesId: SERIES }, play };
    return { s, calls, ctx, play };
}

async function flush(times = 8): Promise<void> {
    for (let i = 0; i < times; i++) await Promise.resolve();
    await new Promise(r => setTimeout(r, 0));
}

function areas(): HTMLTextAreaElement[] {
    return Array.from(document.querySelectorAll<HTMLTextAreaElement>('.jlSubEditor .jlSubText'));
}

function type(area: HTMLTextAreaElement, value: string): void {
    area.value = value;
    area.dispatchEvent(new Event('input'));
}

function click(selector: string): void {
    document.querySelector<HTMLButtonElement>(selector)?.click();
}

beforeEach(() => {
    document.body.textContent = '';
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe('Jelly Leon: correctie-editor (W3)', () => {
    it('should not open without can_edit, also not when called directly (b)', async () => {
        const { ctx, calls } = setup({ canEdit: false });
        await expect(openEditor(ctx, SUMMARY)).resolves.toBeNull();
        expect(document.querySelector('.jlSubEditor')).toBeNull();
        expect(calls.some(c => c.url?.includes('/cues'))).toBe(false);
    });

    it('should load one page at a time with cursor and limit, never everything at once', async () => {
        const { ctx, calls } = setup();
        await openEditor(ctx, SUMMARY);
        expect(areas()).toHaveLength(50);
        click('.jlSubNext');
        await flush();
        click('.jlSubNext');
        await flush();
        const urls = calls.filter(c => c.url?.includes('/cues')).map(c => c.url ?? '');
        expect(urls).toEqual([
            `http://srv/media/v1/subtitles/translations/${TR}/cues?limit=50`,
            `http://srv/media/v1/subtitles/translations/${TR}/cues?cursor=50&limit=50`,
            `http://srv/media/v1/subtitles/translations/${TR}/cues?cursor=100&limit=50`
        ]);
        expect(areas()).toHaveLength(20);
        expect(document.querySelector<HTMLButtonElement>('.jlSubNext')?.disabled).toBe(true);
    });

    it('should show time, source, Dutch, cps and lines with accessible names', async () => {
        const { ctx } = setup();
        await openEditor(ctx, SUMMARY);
        const row = document.querySelector('.jlSubCue');
        expect(row?.querySelector('.jlSubTime')?.textContent).toBe('0:00:02,000 – 0:00:03,800');
        expect(row?.querySelector('.jlSubSource')?.textContent).toBe('Source 1');
        expect(row?.querySelector('.jlSubCps')?.textContent).toBe('4.0');
        expect(row?.querySelector('.jlSubLines')?.textContent).toBe('1');
        expect(areas()[0].getAttribute('aria-label')).toBe('Nederlandse tekst van cue c0001 (0:00:02,000)');
        expect(document.querySelector('.jlSubEditor')?.getAttribute('aria-modal')).toBe('true');
    });

    it('should filter on findings and on translation memory', async () => {
        const { ctx } = setup();
        await openEditor(ctx, SUMMARY);
        const flags = document.querySelector<HTMLInputElement>('.jlSubFilterFlags input');
        if (flags) flags.checked = true;
        flags?.dispatchEvent(new Event('change'));
        expect(Array.from(document.querySelectorAll('.jlSubCue'), r => r.getAttribute('data-cue'))).toEqual([ 'c0002' ]);
        expect(document.querySelector('.jlSubWarnText')?.textContent).toContain('te snel te lezen');
        if (flags) flags.checked = false;
        const memory = document.querySelector<HTMLInputElement>('.jlSubFilterMemory input');
        if (memory) memory.checked = true;
        memory?.dispatchEvent(new Event('change'));
        expect(Array.from(document.querySelectorAll('.jlSubCue'), r => r.getAttribute('data-cue'))).toEqual([ 'c0003' ]);
    });

    it('should save only the 3 changed cues with If-Match and Idempotency-Key and show the new revision', async () => {
        const { ctx, calls } = setup();
        await openEditor(ctx, SUMMARY);
        type(areas()[0], 'Nieuw 1');
        type(areas()[4], 'Nieuw 5');
        click('.jlSubNext');
        await flush();
        type(areas()[0], 'Nieuw 51');
        click('.jlSubSave');
        await flush();
        const patch = calls.find(c => c.type === 'PATCH');
        expect(JSON.parse(patch?.data ?? '{}')).toEqual({ revision: 1, changes: [
            { cue_id: 'c0001', text: 'Nieuw 1' }, { cue_id: 'c0005', text: 'Nieuw 5' }, { cue_id: 'c0051', text: 'Nieuw 51' } ] });
        expect(patch?.headers?.['If-Match']).toBe('"r1-v1"');
        expect(patch?.headers?.['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
        expect(document.querySelector('.jlSubSaved')?.textContent).toBe('Opgeslagen als revisie 2. Kwaliteitscontrole: score 91%, blokkades: geen.');
    });

    it('should send the global offset in milliseconds (plus and minus)', async () => {
        const { ctx, calls } = setup();
        await openEditor(ctx, SUMMARY);
        click('.jlSubOffsetPlus');
        click('.jlSubOffsetPlus');
        click('.jlSubOffsetMinus');
        click('.jlSubOffsetMinus');
        click('.jlSubOffsetMinus');
        click('.jlSubSave');
        await flush();
        expect(JSON.parse(calls.find(c => c.type === 'PATCH')?.data ?? '{}')).toEqual({ revision: 1, changes: [], global_offset_ms: -100 });
    });

    it('should show the exact 412 message and keep every local change on screen (a)', async () => {
        const { ctx, s } = setup({ patchStatus: 412 });
        const editor = await openEditor(ctx, SUMMARY) as CueEditor;
        type(areas()[1], 'Mijn wijziging');
        click('.jlSubSave');
        await flush();
        expect(document.querySelector('.jlSubEditor .jlSubError')?.textContent).toBe(CONFLICT_412_TEXT);
        expect(CONFLICT_412_TEXT).toBe('Iemand anders heeft dit intussen aangepast. Herlaad en probeer opnieuw.');
        expect(areas()[1].value).toBe('Mijn wijziging');
        expect(editor.edits.get('c0002')?.text).toBe('Mijn wijziging');
        expect(document.querySelector<HTMLButtonElement>('.jlSubReload')?.hidden).toBe(false);
        // Paginawissel behoudt de wijziging ook.
        click('.jlSubNext');
        await flush();
        click('.jlSubPrev');
        await flush();
        expect(areas()[1].value).toBe('Mijn wijziging');
        // Pas herladen gooit weg.
        s.patchStatus = 200;
        click('.jlSubReload');
        await flush();
        expect(areas()[1].value).toBe('Tekst 2');
        expect(editor.edits.size).toBe(0);
    });

    it('should show and send a correction with <script> as plain text (c)', async () => {
        const { ctx, calls } = setup();
        await openEditor(ctx, SUMMARY);
        type(areas()[0], XSS);
        click('.jlSubSave');
        await flush();
        expect(JSON.parse(calls.find(c => c.type === 'PATCH')?.data ?? '{}').changes).toEqual([ { cue_id: 'c0001', text: XSS } ]);
        expect(document.querySelectorAll('.jlSubEditor script')).toHaveLength(0);
    });

    it('should mark a line over 42 characters or a third line before saving (d)', async () => {
        const { ctx, calls } = setup();
        await openEditor(ctx, SUMMARY);
        type(areas()[0], 'x'.repeat(43));
        type(areas()[1], 'een\ntwee\ndrie');
        const rows = document.querySelectorAll('.jlSubCue');
        expect(rows[0].classList.contains('jlSubCueWarn')).toBe(true);
        expect(rows[0].querySelector('.jlSubWarnText')?.textContent).toContain('Regel langer dan 42 tekens');
        expect(rows[1].classList.contains('jlSubCueWarn')).toBe(true);
        expect(rows[1].querySelector('.jlSubWarnText')?.textContent).toContain('Meer dan 2 regels');
        expect(rows[1].querySelector('.jlSubLines')?.textContent).toBe('3');
        expect(calls.some(c => c.type === 'PATCH')).toBe(false);
        expect(localWarnings('x'.repeat(42), 0, 10000)).toEqual([]);
    });

    it('should not send a glossary suggestion without confirmation (e)', async () => {
        const { ctx, calls } = setup();
        await openEditor(ctx, SUMMARY);
        expect(calls.find(c => c.url?.includes('/glossary/'))?.url).toBe(`http://srv/media/v1/subtitles/glossary/series/${SERIES}`);
        expect(document.querySelector('.jlSubGlossary')?.textContent).toContain(XSS);
        const boxes = document.querySelectorAll<HTMLInputElement>('.jlSubSuggestion');
        boxes[0].checked = true;
        click('.jlSubGlossaryApply');
        expect(document.querySelector('.jlSubConfirmText')?.textContent).toContain('Hogwarts');
        click('.jlSubGlossaryNo');
        await flush();
        expect(calls.some(c => c.type === 'PUT')).toBe(false);
        click('.jlSubGlossaryApply');
        click('.jlSubGlossaryYes');
        await flush();
        const put = calls.filter(c => c.type === 'PUT');
        expect(put).toHaveLength(1);
        expect(JSON.parse(put[0].data ?? '{}')).toEqual({ terms: [
            { source: 'Leon', target: null, mode: 'niet_vertalen', case_sensitive: true },
            { source: 'Hogwarts', target: null, mode: 'niet_vertalen', case_sensitive: true } ] });
        expect(put[0].headers?.['If-Match']).toBe('"g3"');
        expect(put[0].headers?.['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
        expect(document.querySelector('.jlSubGlossary .jlSubSaved')?.textContent).toBe('De woordenlijst is bijgewerkt.');
    });

    it('should start playback at the cue time with startPositionTicks, and not with unsaved changes', async () => {
        const { ctx, play } = setup();
        await openEditor(ctx, SUMMARY);
        document.querySelectorAll<HTMLButtonElement>('.jlSubPlay')[2].click();
        await flush();
        expect(play).toHaveBeenCalledWith(ITEM, 6000 * 10000);
        type(areas()[0], 'nog niet opgeslagen');
        document.querySelectorAll<HTMLButtonElement>('.jlSubPlay')[0].click();
        await flush();
        expect(play).toHaveBeenCalledTimes(1);
        expect(document.querySelector('.jlSubEditor .jlSubError')?.textContent).toContain('niet zijn opgeslagen');
    });

    it('should keep the W2 dialog working when the editor fails (g)', async () => {
        const { ctx } = setup();
        const broken: SubContext = { ...ctx, openEditor: () => Promise.reject(new TypeError('geforceerd')) };
        openSubtitlesDialog(broken);
        await flush();
        click('.jlSubCorrect');
        await flush();
        expect(document.querySelector('.jlSubtitlesDialog .jlSubError')?.textContent).toBe('Dat lukte nu niet. Probeer het later opnieuw.');
        expect(document.querySelector('.jlSubtitlesDialog .jlSubReview-approve')).not.toBeNull();
    });

    it.each([
        [ 'Escape', () => document.querySelector('.jlSubEditor')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) ],
        [ 'sluitknop', () => click('.jlSubEditor .jlSubClose') ]
    ])('should ask in the dialog before closing with unsaved changes (%s), never with window.confirm', async (_naam, closeAction) => {
        const confirmSpy = vi.spyOn(window, 'confirm');
        const { ctx } = setup();
        const editor = await openEditor(ctx, SUMMARY) as CueEditor;
        type(areas()[0], 'Nog niet opgeslagen');
        areas()[0].focus();
        closeAction();
        expect(document.querySelector('.jlSubEditor')).not.toBeNull();
        expect(editor.dialog.isClosed()).toBe(false);
        const box = document.querySelector('.jlSubEditor .jlSubCloseConfirm');
        expect(box?.getAttribute('role')).toBe('group');
        expect(box?.querySelector('.jlSubConfirmText')?.textContent).toBe('Je hebt wijzigingen die nog niet zijn opgeslagen. Wil je de editor sluiten en ze weggooien?');
        expect(Array.from(box?.querySelectorAll('button') ?? [], b => b.textContent)).toEqual([ 'Verder bewerken', 'Sluiten en weggooien' ]);
        expect(document.activeElement?.classList.contains('jlSubCloseKeep')).toBe(true);
        // Verder bewerken: de wijziging blijft, de focus gaat terug naar het tekstvak.
        click('.jlSubCloseKeep');
        expect(document.querySelector('.jlSubCloseConfirm')).toBeNull();
        expect(document.activeElement).toBe(areas()[0]);
        expect(areas()[0].value).toBe('Nog niet opgeslagen');
        // Opnieuw sluiten en nu weggooien.
        closeAction();
        click('.jlSubCloseDiscard');
        expect(editor.dialog.isClosed()).toBe(true);
        expect(document.querySelector('.jlSubEditor')).toBeNull();
        expect(confirmSpy).not.toHaveBeenCalled();
    });

    it('should close at once without unsaved changes', async () => {
        const { ctx } = setup();
        const editor = await openEditor(ctx, SUMMARY) as CueEditor;
        click('.jlSubEditor .jlSubClose');
        expect(editor.dialog.isClosed()).toBe(true);
        expect(document.querySelector('.jlSubCloseConfirm')).toBeNull();
    });

    it('should reload the glossary as well when the user reloads after a 412 on the glossary', async () => {
        const { ctx, calls } = setup({ putStatus: 412 });
        await openEditor(ctx, SUMMARY);
        document.querySelectorAll<HTMLInputElement>('.jlSubSuggestion')[0].checked = true;
        click('.jlSubGlossaryApply');
        click('.jlSubGlossaryYes');
        await flush();
        expect(document.querySelector('.jlSubGlossaryConfirm .jlSubError')?.textContent).toBe(CONFLICT_412_TEXT);
        const before = calls.filter(c => c.type === 'GET' && c.url?.includes('/glossary/')).length;
        type(areas()[0], 'weg');
        click('.jlSubDiscard');
        await flush();
        expect(calls.filter(c => c.type === 'GET' && c.url?.includes('/glossary/'))).toHaveLength(before + 1);
        expect(document.querySelector('.jlSubGlossaryConfirm .jlSubError')).toBeNull();
    });

    it('should ignore an older page answer that arrives after a newer one', async () => {
        const { ctx } = setup();
        const waiting: { cursor: string, release: () => void }[] = [];
        const fetch = ctx.apiClient.fetch.bind(ctx.apiClient);
        await openEditor(ctx, SUMMARY);
        click('.jlSubNext');
        await flush();
        vi.spyOn(ctx.apiClient, 'fetch').mockImplementation(((call: FakeCall) => {
            const cursor = new URLSearchParams(call.url?.split('?')[1] ?? '').get('cursor') ?? '0';
            return new Promise(resolve => waiting.push({ cursor, release: () => resolve(fetch(call as never)) }));
        }) as never);
        click('.jlSubNext');
        await flush();
        click('.jlSubPrev');
        await flush();
        // Snel Volgende (pagina 3) en dan Vorige (pagina 2); het antwoord voor pagina 3 komt als laatste binnen.
        expect(waiting.map(w => w.cursor)).toEqual([ '100', '50' ]);
        waiting[1].release();
        await flush();
        waiting[0].release();
        await flush();
        expect(document.querySelector('.jlSubCue')?.getAttribute('data-cue')).toBe('c0051');
        expect(areas()).toHaveLength(50);
        expect(document.querySelector('.jlSubPageInfo')?.textContent).toBe('Pagina 2 (cues 51–100)');
    });

    it('should limit a cue text to 500 characters like the server', async () => {
        const { ctx } = setup();
        await openEditor(ctx, SUMMARY);
        expect(areas()[0].maxLength).toBe(500);
    });

    it('should close a half-built editor when building it throws', () => {
        const { ctx } = setup();
        const original = HTMLElement.prototype.append;
        vi.spyOn(HTMLElement.prototype, 'append').mockImplementation(function (this: HTMLElement, ...nodes: (Node | string)[]) {
            if (nodes.some(n => n instanceof HTMLElement && n.classList.contains('jlSubTableWrap'))) throw new TypeError('geforceerd');
            return original.apply(this, nodes);
        });
        expect(() => new CueEditor(ctx, TR)).toThrow(TypeError);
        expect(document.querySelector('.jlSubEditor')).toBeNull();
    });
});
/* eslint-enable @typescript-eslint/naming-convention */
