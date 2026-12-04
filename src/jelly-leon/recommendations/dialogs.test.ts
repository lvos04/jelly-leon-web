/* eslint-disable @typescript-eslint/naming-convention -- de JSON-velden van de server-API (B03-035) zijn snake_case */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import toast from 'components/toast/toast';

import { forgetMyData } from './api';
import { openOnboardingDialog } from './onboardingDialog';
import { openSettingsDialog } from './settingsDialog';
import { REC_STRINGS } from './strings';
import { openWhyDialog } from './whyDialog';

vi.mock('components/toast/toast', () => ({ default: vi.fn() }));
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
        close: vi.fn((dlg: HTMLElement) => dlg.remove())
    }
}));
vi.mock('components/formdialog.scss', () => ({}));
vi.mock('./dialogs.scss', () => ({}));
vi.mock('elements/emby-button/emby-button', () => ({}));
vi.mock('elements/emby-button/paper-icon-button-light', () => ({}));
vi.mock('elements/emby-checkbox/emby-checkbox', () => ({}));
vi.mock('elements/emby-input/emby-input', () => ({}));
vi.mock('elements/emby-select/emby-select', () => ({}));

const ID_A = '11111111-1111-4111-8111-111111111111';
const ID_B = '22222222-2222-4222-8222-222222222222';
const ID_C = '33333333-3333-4333-8333-333333333333';
const FB = '44444444-4444-4444-8444-444444444444';

interface Request {
    type: string;
    url: string;
    data?: string;
    headers?: Record<string, string>;
}

type Handler = (request: Request) => Promise<unknown> | undefined;

/** ApiClient-dubbel; `handlers` mag een route overnemen, anders geldt het standaardantwoord per route. */
function fakeApi(handler: Handler = () => undefined, visible = [ ID_A, ID_B, ID_C ]) {
    const requests: Request[] = [];
    const api = {
        requests,
        getCurrentUserId: () => 'gebruiker-1',
        getUrl: (name: string, params?: Record<string, unknown>) => `https://server/${name}`
            + (params ? '?' + new URLSearchParams(params as Record<string, string>).toString() : ''),
        getScaledImageUrl: (id: string) => `https://server/img/${id}`,
        getItems: vi.fn((_user: string, query: { Ids: string }) => Promise.resolve({
            Items: query.Ids.split(',').filter(id => visible.includes(id)).map(id => ({ Id: id, Name: `Titel ${id.slice(0, 1)}`, ImageTags: { Primary: 't' } }))
        })),
        fetch: vi.fn((request: Request) => {
            requests.push(request);
            return handler(request) ?? Promise.resolve({});
        })
    };
    return api;
}

const settingsResponse = (body: Record<string, unknown>, etag = '"e1"') => Promise.resolve({
    headers: { get: (name: string) => (name === 'ETag' ? etag : null) },
    json: () => Promise.resolve(body)
});

async function flush() {
    for (let i = 0; i < 20; i++) await Promise.resolve();
}

const q = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector);
const qa = (selector: string) => Array.from(document.querySelectorAll<HTMLElement>(selector));

beforeEach(() => {
    document.body.innerHTML = '';
    vi.mocked(toast).mockReset();
});

describe('Jelly Leon: dialoog "Waarom aanbevolen?" (W-2)', () => {
    const reasons = [ 'a', 'b', 'c', 'd' ].map(t => ({ code: 'genre_match', text_nl: `Reden ${t}` }));
    const open = (api: ReturnType<typeof fakeApi>, extra: { showReasons?: boolean } = {}) => {
        const onNotInterested = vi.fn();
        const onMoreLikeThis = vi.fn();
        openWhyDialog({ apiClient: api as never, itemId: ID_A, showReasons: true, onNotInterested, onMoreLikeThis, ...extra });
        return { onNotInterested, onMoreLikeThis };
    };

    it('should show at most three reasons from /why and offer both buttons', async () => {
        const api = fakeApi(r => (r.url.includes('/why') ? Promise.resolve({ item_id: ID_A, reasons, excluded: false }) : undefined));
        const calls = open(api);
        await flush();

        expect(qa('.jlWhyReasons li').map(li => li.textContent)).toEqual([ 'Reden a', 'Reden b', 'Reden c' ]);
        q('.jlWhyNotInterested')?.click();
        expect(calls.onNotInterested).toHaveBeenCalledTimes(1);
        expect(q('.jlWhyDialog')).toBeNull(); // sluit na de keuze
    });

    it('should hand "Meer zoals dit" to the caller', async () => {
        const api = fakeApi(() => Promise.resolve({ item_id: ID_A, reasons, excluded: false }));
        const calls = open(api);
        await flush();
        q('.jlWhyMore')?.click();
        expect(calls.onMoreLikeThis).toHaveBeenCalledTimes(1);
    });

    it('should not exist at all when show_reasons is false', () => {
        const api = fakeApi();
        open(api, { showReasons: false });
        expect(q('.jlWhyDialog')).toBeNull();
        expect(api.requests).toEqual([]);
    });

    it.each([ 404, 501 ])('should say "Niet beschikbaar." on %i (d)', async status => {
        const api = fakeApi(() => Promise.reject({ status }));
        open(api);
        await flush();
        expect(q('.jlDialogUnavailable')?.textContent).toBe(REC_STRINGS.dialogUnavailable);
    });
});

describe('Jelly Leon: dialoog "Wat kijk je graag?" (W-3)', () => {
    const candidates = {
        genres: [ { name_nl: 'Animatie', count: 4 }, { name_nl: 'Drama', count: 2 } ],
        items: [ { item_id: ID_A, item_type: 'Movie' }, { item_id: ID_B, item_type: 'Series' } ]
    };
    const handler: Handler = r => (r.url.includes('/onboarding/candidates') ? Promise.resolve(candidates) : undefined);

    it('should show only the titles /onboarding/candidates returns and fill nothing in itself (c)', async () => {
        const api = fakeApi(handler);
        openOnboardingDialog({ apiClient: api as never, userId: 'gebruiker-1', onChanged: vi.fn() });
        await flush();

        expect(qa('.jlTitleTile').map(t => t.getAttribute('data-id'))).toEqual([ ID_A, ID_B ]);
        expect(api.getItems).toHaveBeenCalledTimes(1);
        expect(api.getItems.mock.calls[0][1].Ids).toBe(`${ID_A},${ID_B}`);
        expect(qa('.jlGenreChip').map(c => c.textContent)).toEqual([ 'Animatie', 'Drama' ]);
    });

    it('should drop a candidate that Jellyfin does not show (double lock)', async () => {
        const api = fakeApi(handler, [ ID_B ]);
        openOnboardingDialog({ apiClient: api as never, userId: 'gebruiker-1', onChanged: vi.fn() });
        await flush();
        expect(qa('.jlTitleTile').map(t => t.getAttribute('data-id'))).toEqual([ ID_B ]);
    });

    it('should save the chosen genres and titles and reload the row', async () => {
        const api = fakeApi(handler);
        const onChanged = vi.fn();
        openOnboardingDialog({ apiClient: api as never, userId: 'gebruiker-1', onChanged });
        await flush();
        q('.jlGenreChip')?.click();
        q(`.jlTitleTile[data-id="${ID_B}"]`)?.click();
        q('.jlOnboardingSave')?.click();
        await flush();

        const put = api.requests.find(r => r.type === 'PUT');
        expect(put?.url).toBe('https://server/media/v1/recommendations/onboarding/me');
        expect(JSON.parse(put?.data ?? '{}')).toEqual({ genres: [ 'Animatie' ], liked_item_ids: [ ID_B ], skipped: false });
        expect(put?.headers?.['Idempotency-Key']).toBeTruthy();
        expect(onChanged).toHaveBeenCalledTimes(1);
        expect(q('.jlOnboardingDialog')).toBeNull();
    });

    it('should send skipped:true on "Overslaan" without any choice', async () => {
        const api = fakeApi(handler);
        openOnboardingDialog({ apiClient: api as never, userId: 'gebruiker-1', onChanged: vi.fn() });
        await flush();
        q('.jlGenreChip')?.click();
        q('.jlOnboardingSkip')?.click();
        await flush();
        expect(JSON.parse(api.requests.find(r => r.type === 'PUT')?.data ?? '{}')).toEqual({ skipped: true });
    });

    it('should keep the dialog open and tell the user when saving fails', async () => {
        const api = fakeApi(r => (r.type === 'PUT' ? Promise.reject({ status: 503 }) : handler(r)));
        const onChanged = vi.fn();
        openOnboardingDialog({ apiClient: api as never, userId: 'gebruiker-1', onChanged });
        await flush();
        q('.jlOnboardingSave')?.click();
        await flush();
        expect(toast).toHaveBeenCalledWith(REC_STRINGS.saveFailed);
        expect(onChanged).not.toHaveBeenCalled();
        expect(q('.jlOnboardingDialog')).not.toBeNull();
    });

    it('should say "Niet beschikbaar." on 501 (d)', async () => {
        const api = fakeApi(() => Promise.reject({ status: 501 }));
        openOnboardingDialog({ apiClient: api as never, userId: 'gebruiker-1', onChanged: vi.fn() });
        await flush();
        expect(q('.jlDialogUnavailable')?.textContent).toBe(REC_STRINGS.dialogUnavailable);
    });
});

describe('Jelly Leon: dialoog "Aanbevelingen aanpassen" (W-4)', () => {
    const server = {
        enabled: true, home_row_position: 'after_nextup', show_reasons: true,
        household_share_mine: false, evaluation_opt_out: true, exploration_level: null,
        locked_fields: [ 'evaluation_opt_out' ]
    };
    const feedback = { items: [
        { feedback_id: FB, item_id: ID_A, kind: 'not_interested', scope: 'item', genre: null, created_at: 'x' },
        { feedback_id: 'x2', item_id: ID_B, kind: 'more_like_this', scope: 'item', genre: null, created_at: 'x' }
    ], next_cursor: null };

    function handlerFor(overrides: Handler = () => undefined): Handler {
        return r => overrides(r)
            ?? (r.type === 'GET' && r.url.includes('/settings/me') ? settingsResponse(server) : undefined)
            ?? (r.type === 'GET' && r.url.includes('/feedback') ? Promise.resolve(feedback) : undefined);
    }

    const open = (api: ReturnType<typeof fakeApi>, onChanged = vi.fn()) => {
        openSettingsDialog({ apiClient: api as never, userId: 'gebruiker-1', onChanged });
        return onChanged;
    };

    it('should show only the fields the server returns and grey out locked ones', async () => {
        const api = fakeApi(handlerFor());
        open(api);
        await flush();

        expect(qa('.jlSetting').map(e => /jlSetting-(\w+)/.exec(e.className)?.[1])).toEqual(
            [ 'enabled', 'show_reasons', 'household_share_mine', 'evaluation_opt_out', 'home_row_position', 'exploration_level' ]);
        const locked = q('.jlSetting-evaluation_opt_out');
        expect(locked?.querySelector('input')?.disabled).toBe(true);
        expect(locked?.textContent).toContain(REC_STRINGS.lockedByAdmin);
        expect(q('.jlSetting-enabled')?.querySelector('input')?.disabled).toBe(false);
    });

    it('should write only the changed field with If-Match and reload the row', async () => {
        const api = fakeApi(handlerFor());
        const onChanged = open(api);
        await flush();
        const input = q('.jlSetting-show_reasons input') as HTMLInputElement;
        input.checked = false;
        input.dispatchEvent(new Event('change'));
        q('.jlSettingsSave')?.click();
        await flush();

        const put = api.requests.find(r => r.type === 'PUT');
        expect(JSON.parse(put?.data ?? '{}')).toEqual({ show_reasons: false });
        expect(put?.headers?.['If-Match']).toBe('"e1"');
        expect(onChanged).toHaveBeenCalledTimes(1);
    });

    it('should not overwrite on 412 but offer to reload (b)', async () => {
        let etag = '"e1"';
        const api = fakeApi(handlerFor(r => {
            if (r.type === 'PUT') return Promise.reject({ status: 412 });
            if (r.type === 'GET' && r.url.includes('/settings/me')) return settingsResponse(server, etag);
            return undefined;
        }));
        const onChanged = open(api);
        await flush();
        const input = q('.jlSetting-enabled input') as HTMLInputElement;
        input.checked = false;
        input.dispatchEvent(new Event('change'));
        q('.jlSettingsSave')?.click();
        await flush();

        expect(q('.jlSettingsConflict')?.textContent).toBe(REC_STRINGS.conflict);
        expect(api.requests.filter(r => r.type === 'PUT')).toHaveLength(1);
        expect(onChanged).not.toHaveBeenCalled();
        expect(q('.jlSettingsDialog')).not.toBeNull();

        etag = '"e2"';
        q('.jlSettingsReload')?.click();
        await flush();
        expect(q('.jlSettingsConflict')).toBeNull();
        expect(api.requests.filter(r => r.type === 'GET' && r.url.includes('/settings/me'))).toHaveLength(2);
        expect(api.requests.filter(r => r.type === 'PUT')).toHaveLength(1); // het herladen schrijft niets
    });

    it('should list only "Niet interessant" entries and undo one via DELETE', async () => {
        const api = fakeApi(handlerFor());
        const onChanged = open(api);
        await flush();

        expect(qa('.jlFeedbackRow').map(r => r.getAttribute('data-feedback-id'))).toEqual([ FB ]);
        q('.jlFeedbackUndo')?.click();
        await flush();
        const del = api.requests.find(r => r.type === 'DELETE');
        expect(del?.url).toBe(`https://server/media/v1/recommendations/feedback/${FB}`);
        expect(qa('.jlFeedbackRow')).toHaveLength(0);
        expect(onChanged).toHaveBeenCalledTimes(1);
    });

    it('should not send anything to wipe without typing exactly WIS (a)', async () => {
        const api = fakeApi(handlerFor());
        open(api);
        await flush();
        const run = q<HTMLButtonElement>('.jlForgetButton');
        const input = q<HTMLInputElement>('.jlForgetInput');
        expect(run?.disabled).toBe(true);

        for (const typed of [ '', 'wis', 'WIS ', 'WI' ]) {
            if (input) input.value = typed;
            input?.dispatchEvent(new Event('input'));
            expect(run?.disabled).toBe(true);
            if (run) run.disabled = false; // ook als de knop toch bediend wordt: geen verzoek
            run?.click();
        }
        await flush();
        expect(api.requests.some(r => r.type === 'POST')).toBe(false);
        await expect(forgetMyData(api as never, 'wis')).rejects.toThrow();
        expect(api.requests.some(r => r.type === 'POST')).toBe(false);
    });

    it('should wipe after typing WIS, say that the history stays, and only touch the own recommendation API (e)', async () => {
        const api = fakeApi(handlerFor());
        const onChanged = open(api);
        await flush();
        expect(q('.jlForget')?.textContent).toContain('Je kijkgeschiedenis in Jelly Leon blijft bewaard');
        const input = q<HTMLInputElement>('.jlForgetInput');
        if (input) input.value = 'WIS';
        input?.dispatchEvent(new Event('input'));
        q('.jlForgetButton')?.click();
        await flush();

        const post = api.requests.find(r => r.type === 'POST');
        expect(post?.url).toBe('https://server/media/v1/recommendations/me/forget');
        expect(JSON.parse(post?.data ?? '{}')).toEqual({ confirm: 'WIS' });
        expect(toast).toHaveBeenCalledWith(REC_STRINGS.forgetDone);
        expect(onChanged).toHaveBeenCalled();
        // Geen enkel verzoek naar een route voor kijkgegevens, favorieten of voortgang (Users/..., Sessions/Playing, UserPlayedItems).
        for (const r of api.requests) expect(r.url).toMatch(/^https:\/\/server\/media\/v1\/recommendations\//);
    });

    it.each([ 404, 501 ])('should say "Niet beschikbaar." and not throw when settings/me gives %i (d)', async status => {
        const api = fakeApi(r => (r.url.includes('/settings/me') ? Promise.reject({ status }) : undefined));
        open(api);
        await flush();
        expect(q('.jlDialogUnavailable')?.textContent).toBe(REC_STRINGS.dialogUnavailable);
        expect(q('.jlSettingsSave')?.hidden).toBe(true);
    });
});
/* eslint-enable @typescript-eslint/naming-convention */
