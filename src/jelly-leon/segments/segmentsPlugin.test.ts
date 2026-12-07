/* eslint-disable @typescript-eslint/naming-convention, @stylistic/max-statements-per-line, sonarjs/no-clear-text-protocols, sonarjs/no-extra-arguments -- JSON-contractvelden van module Segments (F6.5.4); nagebootste ApiClient zonder server */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { response } from 'jelly-leon/device/testUtils';
import { SegmentsController, HINT_CLASS, HINT_MS, ROOT_CLASS, type PlayingNow } from 'plugins/jellyLeon/segments/controller';
import { SEG_STRINGS as S } from 'plugins/jellyLeon/segments/strings';

interface Call { type: string, url: string, data?: string, headers?: Record<string, string> }
type Handler = (call: Call) => Response | undefined;

const ITEM = 'item-1';
const view = (over: Record<string, unknown> = {}) => ({
    item_id: ITEM, view: 'candidate', publication: 'published', etag: '"v1"', protected: [],
    segments: [ { id: 's1', type: 'intro', start_ticks: 0, end_ticks: 300_000_000, start_s: 0, end_s: 30, source: 'chapter', confidence: 0.8, status: 'published' } ],
    ...over
});

let calls: Call[] = [];
let handler: Handler = () => undefined;
let position = 42;
let active = true;
let prefs = { actions: {} as Record<string, unknown>, etag: '"p1"' };
const applied: Array<{ actions: Record<string, unknown>, etag: string }> = [];
let startHandler: (() => void) | undefined;
let osd: ((e: unknown, open: boolean) => void) | undefined;

const apiClient = {
    getUrl: (p: string) => `http://srv/${p}`,
    getCurrentUserId: () => 'u1',
    serverId: () => 'srv',
    fetch: (call: Call) => {
        calls.push(call);
        const r = handler(call) ?? response(404, { code: 'not_found' });
        return r.status >= 400 ? Promise.reject(r) : r.json();
    }
};
const events = {
    on: (_t: object, name: string, fn: (...a: never[]) => void) => { if (name === 'SHOW_VIDEO_OSD') osd = fn as never; },
    off: () => undefined
};

function make(): SegmentsController {
    const c = new SegmentsController({
        playing: () => ({ itemId: ITEM, positionS: position, durationS: 3000, apiClient } as unknown as PlayingNow),
        moduleActive: () => active,
        preferences: () => prefs,
        applyPreferences: (actions, etag) => { applied.push({ actions, etag }); },
        onStart: h => { startHandler = h; return () => undefined; }
    });
    c.start(events);
    return c;
}

const settle = async () => { for (let i = 0; i < 12; i++) await new Promise(r => setTimeout(r, 0)); };
const openOsd = async () => { osd?.(null, true); await settle(); };
const buttons = () => Array.from(document.querySelectorAll('button')).map(b => b.textContent);
const click = async (label: string) => {
    (Array.from(document.querySelectorAll('button')).find(b => b.textContent === label) as HTMLButtonElement).click();
    await settle();
};
const text = () => document.body.textContent ?? '';
const err = (status: number, code: string, reason?: string) => response(status, { code, trace_id: 'tr-9', ...(reason ? { details: { reason } } : {}) });
const writes = () => calls.filter(c => c.type !== 'GET');

/** Een volwassen editor: devices/self geeft stats, kandidaatweergave 200. */
const editorServer: Handler = c => {
    if (c.url.includes('devices/self')) return response(200, { stats: {} });
    if (c.url.includes('view=candidate')) return response(200, view());
    if (c.url.includes('view=published')) return response(200, view({ view: 'published', protected: [ { start_ticks: 1, end_ticks: 2 } ] }));
    if (c.url.endsWith('/corrections')) return response(200, { correction_id: 'c1', etag: '"v2"', segments: view({ etag: '"v2"' }) });
    return undefined;
};
/** Een gewone kijker: kandidaatweergave 403 not_editor. */
const viewerServer: Handler = c => {
    if (c.url.includes('devices/self')) return response(200, { stats: {} });
    if (c.url.includes('view=candidate')) return err(403, 'forbidden', 'not_editor');
    if (c.url.endsWith('/reports')) return response(202, { report_id: 'r1' });
    return undefined;
};

beforeEach(() => {
    calls = []; handler = () => undefined; position = 42; active = true; applied.length = 0;
    prefs = { actions: {}, etag: '"p1"' }; startHandler = undefined; osd = undefined;
    document.body.innerHTML = '';
});
afterEach(() => vi.useRealTimers());

describe('hint na de aftiteling', () => {
    const credits = { id: 'c', type: 'credits', start_ticks: 100_000_000, end_ticks: 200_000_000, start_s: 10, end_s: 20, source: 'chapter', confidence: 1, status: 'published' };
    const tick = (t: number) => {
        const video = document.createElement('video');
        document.body.appendChild(video);
        Object.defineProperty(video, 'currentTime', { value: t });
        video.dispatchEvent(new Event('timeupdate'));
    };

    it('toont de hint 5 s, sluitbaar en aria-live, alleen bij een protected-interval', async () => {
        vi.useFakeTimers({ toFake: [ 'setTimeout', 'clearTimeout' ] });
        handler = () => response(200, view({ view: 'published', segments: [ credits ], protected: [ { start_ticks: 300_000_000, end_ticks: 400_000_000 } ] }));
        make();
        startHandler?.();
        await vi.advanceTimersByTimeAsync(10);
        tick(5);
        expect(document.querySelector(`.${HINT_CLASS}`)).toBeNull();
        tick(11);
        const hint = document.querySelector(`.${HINT_CLASS}`) as HTMLElement;
        expect(hint.textContent).toContain('Na de aftiteling volgt nog een scène');
        expect(hint.getAttribute('aria-live')).toBe('polite');
        expect(calls.every(c => c.type === 'GET')).toBe(true);
        vi.advanceTimersByTime(HINT_MS);
        expect(document.querySelector(`.${HINT_CLASS}`)).toBeNull();
    });

    it('sluit met de knop', async () => {
        handler = () => response(200, view({ view: 'published', segments: [ credits ], protected: [ { start_ticks: 1, end_ticks: 2 } ] }));
        make();
        startHandler?.();
        await settle();
        tick(11);
        (document.querySelector(`.${HINT_CLASS} button`) as HTMLButtonElement).click();
        expect(document.querySelector(`.${HINT_CLASS}`)).toBeNull();
    });

    it.each([
        [ 'geen protected-interval', () => response(200, view({ view: 'published', segments: [ credits ] })) ],
        [ 'een fout', () => err(500, 'internal') ],
        [ '404', () => err(404, 'not_found') ],
        [ '501', () => err(501, 'not_implemented') ]
    ])('geen hint bij %s', async (_naam, h) => {
        handler = h as Handler;
        make();
        startHandler?.();
        await settle();
        tick(50);
        expect(document.querySelector(`.${HINT_CLASS}`)).toBeNull();
    });

    it('module uit: geen verzoek en geen hint', async () => {
        active = false;
        make();
        startHandler?.();
        await settle();
        tick(50);
        expect(calls).toHaveLength(0);
        expect(document.querySelector(`.${HINT_CLASS}`)).toBeNull();
    });
});

describe('(a) gewone kijker en editor', () => {
    it('een gewone kijker krijgt geen paneel en geen knop Segmenten (403 not_editor)', async () => {
        handler = viewerServer;
        make();
        await openOsd();
        expect(buttons()).toContain(S.wrongButton);
        expect(buttons()).not.toContain(S.panelButton);
        expect(calls.some(c => c.url.includes('view=candidate'))).toBe(true);
    });

    it('een editor ziet de knop en het paneel met bron, zekerheid en schaduwmelding', async () => {
        handler = c => c.url.includes('view=candidate') ? response(200, view({ publication: 'shadow' })) : editorServer(c);
        make();
        await openOsd();
        await click(S.panelButton);
        expect(text()).toContain('Bron: hoofdstuk');
        expect(text()).toContain('Zekerheid: 80%');
        expect(text()).toContain('Nog niet zichtbaar voor kijkers');
        for (const label of [ S.startHere, S.endHere, S.confirm, S.reject, S.undo, S.postCredit ]) expect(buttons()).toContain(label);
    });

    it('leeg: geen segmenten; fout: melding met trace_id', async () => {
        handler = c => c.url.includes('view=candidate') ? response(200, view({ segments: [] })) : editorServer(c);
        make();
        await openOsd();
        await click(S.panelButton);
        expect(text()).toContain(S.empty);
        handler = c => c.url.includes('devices/self') ? response(200, { stats: {} }) : err(500, 'internal');
        await click(S.panelButton);
        expect(text()).toContain(`${S.loadFailed} (trace_id: tr-9)`);
    });
});

describe('correcties opslaan', () => {
    const open = async (h: Handler = editorServer) => {
        handler = h;
        make();
        await openOsd();
        await click(S.panelButton);
    };

    it('stuurt If-Match en Idempotency-Key en neemt de nieuwe set over; Ongedaan maken gebruikt de correctie-ID', async () => {
        await open();
        const select = document.querySelector(`.${ROOT_CLASS}-select`) as HTMLSelectElement;
        select.value = 's1';
        select.dispatchEvent(new Event('change'));
        await click(S.confirm);
        const post = writes()[0];
        expect(post.type).toBe('POST');
        expect(post.url).toBe(`http://srv/media/v1/segments/${ITEM}/corrections`);
        expect(post.headers?.['If-Match']).toBe('"v1"');
        expect(post.headers?.['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
        expect(JSON.parse(post.data as string)).toEqual({ op: 'confirm', segment_id: 's1' });
        handler = c => c.url.endsWith('/undo') ? response(200, { correction_id: 'c2', etag: '"v3"', segments: view({ etag: '"v3"' }) }) : editorServer(c);
        await click(S.undo);
        const undo = writes()[1];
        expect(undo.url).toBe(`http://srv/media/v1/segments/${ITEM}/corrections/c1/undo`);
        expect(undo.headers?.['If-Match']).toBe('"v2"');
    });

    it('Begin hier, Einde hier en Opslaan voegt een segment toe', async () => {
        await open();
        position = 10;
        await click(S.startHere);
        position = 25;
        await click(S.endHere);
        await click(S.save);
        expect(JSON.parse(writes()[0].data as string)).toEqual({ op: 'add', type: 'intro', start_s: 10, end_s: 25 });
    });

    it('Post-credit-scène hier markeert vanaf de positie tot het einde', async () => {
        await open();
        await click(S.postCredit);
        expect(JSON.parse(writes()[0].data as string)).toEqual({ op: 'mark_protected', protected_kind: 'post_credit', start_s: 42, end_s: 3000 });
    });

    it('(b) 412: exacte tekst en niets overschreven', async () => {
        await open(c => c.url.endsWith('/corrections') ? err(412, 'precondition_failed') : editorServer(c));
        const before = document.querySelector(`.${ROOT_CLASS}-select`)?.innerHTML;
        position = 50;
        await click(S.startHere);
        position = 60;
        await click(S.endHere);
        await click(S.save);
        expect(text()).toContain('Iemand anders wijzigde dit; opnieuw laden');
        expect(text()).not.toContain(S.saveFailed);
        expect(document.querySelector(`.${ROOT_CLASS}-select`)?.innerHTML).toBe(before);
        expect(writes()).toHaveLength(1);
    });

    it('(c) afgewezen correctie: exacte tekst met trace_id', async () => {
        await open(c => c.url.endsWith('/corrections') ? err(422, 'validation_error') : editorServer(c));
        position = 5;
        await click(S.startHere);
        position = 9;
        await click(S.endHere);
        await click(S.save);
        expect(text()).toContain('Opslaan mislukt — niets gewijzigd (trace_id: tr-9)');
    });
});

describe('(d) Klopt niet', () => {
    it('stuurt het gekozen soort met positie; 202 bedankt', async () => {
        handler = viewerServer;
        make();
        await openOsd();
        await click(S.wrongButton);
        await click(S.reportKinds.not_a_segment);
        const post = writes()[0];
        expect(post.url).toBe(`http://srv/media/v1/segments/${ITEM}/reports`);
        expect(JSON.parse(post.data as string)).toEqual({ kind: 'not_a_segment', position_s: 42 });
        expect(post.headers?.['Idempotency-Key']).toBeTruthy();
        expect(text()).toContain(S.reportSent);
    });

    it('429: exacte tekst', async () => {
        handler = c => c.url.endsWith('/reports') ? err(429, 'rate_limited') : viewerServer(c);
        make();
        await openOsd();
        await click(S.wrongButton);
        await click(S.reportKinds.wrong_start);
        expect(text()).toContain('Je hebt vandaag al veel meldingen gedaan');
    });

    it.each([
        [ 'kinderprofiel (geen stats)', () => response(200, {}) ],
        [ 'onbekend (devices-fout)', () => err(500, 'internal') ]
    ])('%s: knop Klopt niet ontbreekt (fail-closed) en er gaat geen candidate-verzoek uit', async (_n, devices) => {
        handler = c => c.url.includes('devices/self') ? (devices as () => Response)() : viewerServer(c);
        make();
        await openOsd();
        expect(buttons()).not.toContain(S.wrongButton);
        expect(buttons()).not.toContain(S.panelButton);
        expect(calls.some(c => c.url.includes('view=candidate'))).toBe(false);
    });

    it('een weigering 403 kid_profile haalt de knoppen weg', async () => {
        handler = c => c.url.endsWith('/reports') ? err(403, 'forbidden', 'kid_profile') : viewerServer(c);
        make();
        await openOsd();
        await click(S.wrongButton);
        await click(S.reportKinds.missing);
        expect(document.querySelector(`.${ROOT_CLASS}`)).toBeNull();
    });
});

describe('(e) module uit, 404 of 501', () => {
    it('module uit: geen knoppen en geen verzoek', async () => {
        active = false;
        make();
        await openOsd();
        expect(document.querySelector(`.${ROOT_CLASS}`)).toBeNull();
        expect(calls).toHaveLength(0);
    });

    it.each([ 404, 501 ])('%s op de kandidaatweergave: geen knop Segmenten', async status => {
        handler = c => c.url.includes('view=candidate') ? err(status, 'x') : viewerServer(c);
        make();
        await openOsd();
        expect(buttons()).not.toContain(S.panelButton);
    });
});

describe('voorkeur per gebruiker', () => {
    const prefServer: Handler = c => c.type === 'PUT' ?
        response(200, { actions: { ...JSON.parse(c.data as string).actions }, etag: '"p2"' }) :
        viewerServer(c);

    it('PUT met alle typen en If-Match; ververst het in-memory object', async () => {
        handler = prefServer;
        make();
        await openOsd();
        await click(S.prefButton);
        const select = document.querySelector(`select[aria-label="${S.types.credits}"]`) as HTMLSelectElement;
        select.value = 'skip';
        select.dispatchEvent(new Event('change'));
        await settle();
        const put = writes()[0];
        expect(put.type).toBe('PUT');
        expect(put.url).toBe('http://srv/media/v1/segments/preferences/me');
        expect(put.headers?.['If-Match']).toBe('"p1"');
        expect(JSON.parse(put.data as string)).toEqual({ actions: { intro: 'default', recap: 'default', credits: 'skip', preview: 'default', commercial: 'default' } });
        expect(applied[0].etag).toBe('"p2"');
        expect(applied[0].actions.credits).toBe('skip');
    });

    it('bij een fout: "Voorkeur niet opgeslagen", keuze terug en niets ververst', async () => {
        handler = c => c.type === 'PUT' ? err(500, 'internal') : viewerServer(c);
        make();
        await openOsd();
        await click(S.prefButton);
        const select = document.querySelector(`select[aria-label="${S.types.intro}"]`) as HTMLSelectElement;
        select.value = 'none';
        select.dispatchEvent(new Event('change'));
        await settle();
        expect(text()).toContain('Voorkeur niet opgeslagen');
        expect(applied).toHaveLength(0);
    });
});

describe('OSD sluit terwijl het paneel open is', () => {
    it('een paneel met focus blijft staan; zonder focus verdwijnt alles', async () => {
        handler = editorServer;
        make();
        await openOsd();
        await click(S.panelButton);
        (document.querySelector(`.${ROOT_CLASS} button`) as HTMLButtonElement).focus();
        osd?.(null, false);
        expect(document.querySelector(`.${ROOT_CLASS}`)).not.toBeNull();
        (document.activeElement as HTMLElement).blur();
        const root = document.querySelector(`.${ROOT_CLASS}`) as HTMLElement;
        root.dispatchEvent(new Event('mouseenter'));
        osd?.(null, false);
        expect(document.querySelector(`.${ROOT_CLASS}`)).not.toBeNull();
        root.dispatchEvent(new Event('mouseleave'));
        expect(document.querySelector(`.${ROOT_CLASS}`)).toBeNull();
        await openOsd();
        await click(S.panelButton);
        (document.querySelector(`.${ROOT_CLASS} button`) as HTMLButtonElement).focus();
        (document.activeElement as HTMLElement).blur();
        osd?.(null, false);
        expect(document.querySelector(`.${ROOT_CLASS}`)).toBeNull();
    });
});

describe('(f) geen persistente browseropslag', () => {
    it('een hele sessie schrijft niets naar localStorage, sessionStorage, IndexedDB of cookies', async () => {
        const setItem = vi.spyOn(Storage.prototype, 'setItem');
        const cookie = vi.spyOn(document, 'cookie', 'set');
        const idb = { open: vi.fn() };
        vi.stubGlobal('indexedDB', idb);
        handler = c => c.type === 'PUT' ? response(200, { actions: {}, etag: '"p2"' }) : editorServer(c);
        make();
        startHandler?.();
        await openOsd();
        await click(S.panelButton);
        await click(S.postCredit);
        await click(S.prefButton);
        expect(writes().length).toBeGreaterThan(0);
        expect(setItem).not.toHaveBeenCalled();
        expect(cookie).not.toHaveBeenCalled();
        expect(idb.open).not.toHaveBeenCalled();
        vi.unstubAllGlobals();
        setItem.mockRestore();
        cookie.mockRestore();
    });
});
/* eslint-enable @typescript-eslint/naming-convention, @stylistic/max-statements-per-line, sonarjs/no-clear-text-protocols, sonarjs/no-extra-arguments */
