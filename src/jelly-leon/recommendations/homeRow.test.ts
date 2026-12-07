/* eslint-disable @typescript-eslint/naming-convention -- de JSON-velden van de server-API (B03-035) zijn snake_case */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import actionsheet from 'components/actionSheet/actionSheet';
import cardBuilder from 'components/cardbuilder/cardBuilder';
import layoutManager from 'components/layoutManager';
import toast from 'components/toast/toast';

import { loadAnime } from '../library/animeRow';
import { httpStatus, REC_TIMEOUT_MS, uuid4, withTimeout } from './api';
import homeSections, { loadRecommendations, MAX_ROWS, ROOT_CLASS, sectionTypes } from './homeRow';
import { REC_STRINGS } from './strings';

// De sectie Anime heeft eigen proeven (library/animeRow.test.ts); hier alleen of de handler hem aanroept.
vi.mock('../library/animeRow', () => ({ loadAnime: vi.fn(() => Promise.resolve()) }));
vi.mock('components/cardbuilder/cardBuilder', () => ({
    default: {
        getCardsHtml: vi.fn(({ items }: { items: { Id: string, Type: string }[] }) => items
            .map(i => `<div class="card" data-id="${i.Id}" data-type="${i.Type}"><button data-action="menu">m</button></div>`)
            .join(''))
    }
}));
vi.mock('components/images/imageLoader', () => ({ default: { lazyChildren: vi.fn() } }));
vi.mock('components/layoutManager', () => ({ default: { tv: false } }));
vi.mock('components/toast/toast', () => ({ default: vi.fn() }));
vi.mock('components/actionSheet/actionSheet', () => ({ default: { show: vi.fn() } }));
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
const ID_S = '33333333-3333-4333-8333-333333333333';
const FEEDBACK_ID = '44444444-4444-4444-8444-444444444444';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

interface Request {
    type: string;
    url: string;
    data?: string;
    headers?: Record<string, string>;
}

function rec(id: string, type = 'Movie', reasons = [ { code: 'genre_match', text_nl: 'Genre: Animatie' } ]) {
    return { item_id: id, item_type: type, is_anime: false, score: 0.5, exploration: false, reasons };
}

function home(userState: string, rows: unknown[] = [
    { row_id: 'for_you', kind: 'for_you', title_nl: 'Voor jou', seed_item_id: null,
        items: [ rec(ID_A), rec(ID_B), rec(ID_S, 'Series') ] }
]) {
    return { generated_at: '2026-11-30T10:00:00Z', user_state: userState, rows };
}

/** Een ApiClient-dubbel: elke route geeft een belofte; een fout is een afwijzing met `status` zoals een Response. */
function fakeApi(opts: {
    home?: () => Promise<unknown>,
    settings?: Record<string, unknown> | null,
    feedback?: () => Promise<unknown>,
    remove?: () => Promise<unknown>,
    put?: () => Promise<unknown>,
    visible?: string[],
    plainIds?: boolean
} = {}) {
    const requests: Request[] = [];
    const api = {
        requests,
        getCurrentUserId: () => 'gebruiker-1',
        getUrl: (name: string, params?: Record<string, unknown>) => `https://server/${name}`
            + (params ? '?' + new URLSearchParams(params as Record<string, string>).toString() : ''),
        getItems: vi.fn((_userId: string, query: { Ids: string }) => Promise.resolve({
            Items: query.Ids.split(',')
                .filter(id => (opts.visible ?? [ ID_A, ID_B, ID_S ]).includes(id))
                .map(id => ({ Id: opts.plainIds ? id.replace(/-/g, '').toUpperCase() : id, Type: id === ID_S ? 'Series' : 'Movie', Name: id }))
        })),
        fetch: vi.fn((request: Request) => {
            requests.push(request);
            const { type, url } = request;
            if (type === 'GET' && url.includes('/recommendations/home')) {
                return (opts.home ?? (() => Promise.resolve(home('warm'))))();
            }
            if (type === 'GET' && url.includes('/settings/me')) {
                if (opts.settings === null) return Promise.reject({ status: 404 });
                return Promise.resolve({
                    headers: { get: (name: string) => (name === 'ETag' ? '"etag-1"' : null) },
                    json: () => Promise.resolve(opts.settings ?? { household_share_mine: false })
                });
            }
            if (type === 'POST' && url.includes('/feedback')) {
                return (opts.feedback ?? (() => Promise.resolve({ feedback_id: FEEDBACK_ID })))();
            }
            if (type === 'DELETE') return (opts.remove ?? (() => Promise.resolve({})))();
            if (type === 'PUT') return (opts.put ?? (() => Promise.resolve({})))();
            return Promise.reject({ status: 500 });
        })
    };
    return api;
}

/** Het upstream-startscherm na loadSections: tien lege secties met elk een eigen inhoud. */
function homeScreen(count = 10) {
    const elem = document.createElement('div');
    elem.className = 'homeSectionsContainer';
    for (let i = 0; i < count; i++) {
        elem.insertAdjacentHTML('beforeend', `<div class="verticalSection section${i}">stock-${i}</div>`);
    }
    document.body.appendChild(elem);
    return elem;
}

const userSettings = (prefs: Record<string, string> = {}) => ({ get: (name: string) => prefs[name] ?? null });

function ctx(api: ReturnType<typeof fakeApi>, elem: HTMLElement, prefs: Record<string, string> = {}) {
    return { elem, apiClient: api as never, user: { Id: 'gebruiker-1' }, userSettings: userSettings(prefs) };
}

function row(elem: HTMLElement) {
    return elem.querySelector<HTMLElement>(`.${ROOT_CLASS}`);
}

function upstreamSections(elem: HTMLElement) {
    return Array.from(elem.querySelectorAll(':scope > [class*="section"]:not(.' + ROOT_CLASS + ')'), e => e.outerHTML);
}

function cardIds(elem: HTMLElement) {
    return Array.from(elem.querySelectorAll(`.${ROOT_CLASS} .card`), c => c.getAttribute('data-id'));
}

async function flush() {
    for (let i = 0; i < 10; i++) await Promise.resolve();
}

beforeEach(() => {
    document.body.innerHTML = '';
    layoutManager.tv = false;
    vi.mocked(toast).mockReset();
    vi.mocked(actionsheet.show).mockReset();
});

afterEach(() => {
    vi.useRealTimers();
});

describe('Jelly Leon: startschermrij "Aanbevolen voor jou" (B03-036 W-1)', () => {
    it('toont de rij en de knop "Aanbevelingen aanpassen" ook als Jellyfin ID\'s zonder streepjes teruggeeft', async () => {
        const api = fakeApi({ plainIds: true });
        const elem = homeScreen();
        await loadRecommendations(ctx(api, elem));
        expect(cardIds(elem)).toHaveLength(3);
        expect(row(elem)?.querySelector('.jlRecommendationsAdjust')).not.toBeNull();
        expect(row(elem)?.querySelector('.jlRecommendationsMessage')).toBeNull();
    });
    describe('Toestanden', () => {
        it('should show the loading state (header, no cards) at once and the cards after loading', async () => {
            let resolveHome: ((value: unknown) => void) | undefined;
            const api = fakeApi({
                home: () => new Promise(resolve => {
                    resolveHome = resolve;
                })
            });
            const elem = homeScreen();

            const done = loadRecommendations(ctx(api, elem));

            expect(row(elem)?.querySelector('h2')?.textContent).toBe(REC_STRINGS.rowTitle);
            expect(cardIds(elem)).toEqual([]);
            resolveHome?.(home('warm'));
            await done;
            expect(cardIds(elem)).toEqual([ ID_A, ID_B, ID_S ]);
            expect(row(elem)?.querySelector('h2')?.textContent).toBe(REC_STRINGS.rowTitle);
        });

        it('should ask /home with a limit and fetch the cards through /Items (Jellyfin checks access again)', async () => {
            const api = fakeApi({ visible: [ ID_A, ID_S ] });
            const elem = homeScreen();

            await loadRecommendations(ctx(api, elem));

            expect(api.requests[0].url).toBe('https://server/media/v1/recommendations/home?limit=20');
            expect(api.getItems).toHaveBeenCalledWith('gebruiker-1', expect.objectContaining({ Ids: [ ID_A, ID_B, ID_S ].join(',') }));
            expect(cardIds(elem)).toEqual([ ID_A, ID_S ]);
        });

        it('should render at most three rows and use the server titles for the extra rows', async () => {
            const rows = [ 'for_you', 'because_watched', 'anime_for_you', 'explore' ].map((kind, i) => ({
                row_id: kind, kind, title_nl: [ 'Voor jou', 'Omdat je Sintel keek', 'Anime voor jou', 'Ontdek' ][i],
                seed_item_id: null, items: [ rec([ ID_A, ID_B, ID_S, ID_A ][i]) ]
            }));
            const api = fakeApi({ home: () => Promise.resolve(home('warm', rows)) });
            const elem = homeScreen();

            await loadRecommendations(ctx(api, elem));

            const titles = Array.from(elem.querySelectorAll(`.${ROOT_CLASS} h2`), h => h.textContent);
            expect(titles).toHaveLength(MAX_ROWS);
            expect(titles).toEqual([ REC_STRINGS.rowTitle, 'Omdat je Sintel keek', 'Anime voor jou' ]);
        });

        it('should show the cold start card when there is nothing yet', async () => {
            const api = fakeApi({ home: () => Promise.resolve(home('cold', [])) });
            const elem = homeScreen();

            await loadRecommendations(ctx(api, elem));

            expect(row(elem)?.querySelector('.jlRecommendationsColdStart')?.textContent).toBe(REC_STRINGS.coldStart);
        });

        it('should show the filtered text when a warm profile has nothing visible', async () => {
            const api = fakeApi({ visible: [] });
            const elem = homeScreen();

            await loadRecommendations(ctx(api, elem));

            expect(row(elem)?.textContent).toContain(REC_STRINGS.emptyFiltered);
            expect(row(elem)?.querySelector('button')).toBeNull();
        });

        it('should show "not computed" without a button', async () => {
            const api = fakeApi({ home: () => Promise.resolve(home('not_computed', [])) });
            const elem = homeScreen();

            await loadRecommendations(ctx(api, elem));

            expect(row(elem)?.textContent).toContain(REC_STRINGS.notComputed);
            expect(row(elem)?.querySelector('button')).toBeNull();
        });

        it('should show the paused state with "Hervatten" that unpauses with If-Match and reloads', async () => {
            let state = 'paused';
            const api = fakeApi({ home: () => Promise.resolve(home(state)) });
            const elem = homeScreen();
            await loadRecommendations(ctx(api, elem));
            expect(row(elem)?.textContent).toContain(REC_STRINGS.paused);
            const button = row(elem)?.querySelector<HTMLButtonElement>('.jlRecommendationsResume');
            expect(button?.textContent).toBe(REC_STRINGS.resume);

            state = 'warm';
            button?.click();
            await flush();
            await flush();

            const put = api.requests.find(r => r.type === 'PUT');
            expect(put?.url).toBe('https://server/media/v1/recommendations/settings/me');
            expect(JSON.parse(put?.data ?? '{}')).toEqual({ history_paused: false });
            expect(put?.headers?.['If-Match']).toBe('"etag-1"');
            expect(put?.headers?.['Idempotency-Key']).toMatch(UUID);
            expect(cardIds(elem)).toEqual([ ID_A, ID_B, ID_S ]);
            expect(elem.querySelectorAll(`.${ROOT_CLASS}`)).toHaveLength(1);
        });

        it('should keep the paused state and show a toast when resuming fails', async () => {
            const api = fakeApi({ home: () => Promise.resolve(home('paused')), put: () => Promise.reject({ status: 422 }) });
            const elem = homeScreen();
            await loadRecommendations(ctx(api, elem));

            row(elem)?.querySelector<HTMLButtonElement>('.jlRecommendationsResume')?.click();
            await flush();

            expect(toast).toHaveBeenCalledWith(REC_STRINGS.resumeFailed);
            expect(row(elem)?.textContent).toContain(REC_STRINGS.paused);
        });

        it.each([
            [ 'user_state disabled', { home: () => Promise.resolve(home('disabled', [])) } ],
            [ 'enabled false in de eigen instellingen', { settings: { enabled: false } } ],
            [ 'home_row_position off', { settings: { home_row_position: 'off' } } ]
        ])('should show no row when switched off (%s) and leave the DOM as stock', async (_naam, opts) => {
            const api = fakeApi(opts);
            const elem = homeScreen();
            const stock = elem.innerHTML;

            await loadRecommendations(ctx(api, elem));

            expect(row(elem)).toBeNull();
            expect(elem.innerHTML).toBe(stock);
        });
    });

    describe('Plaats volgens home_row_position', () => {
        it.each([
            [ undefined, 'section5' ], // standaard after_nextup; NextUp is standaardsectie 5
            [ 'after_nextup', 'section5' ],
            [ 'after_resume', 'section1' ],
            [ 'top', null ],
            [ 'bottom', 'section9' ]
        ])('should place the row for %s after %s', async (position, before) => {
            const api = fakeApi({ settings: position ? { home_row_position: position } : {} });
            const elem = homeScreen();

            await loadRecommendations(ctx(api, elem));

            const previous = row(elem)?.previousElementSibling;
            expect(previous ? previous.classList[1] : null).toBe(before);
        });

        it('should follow the user section order and fall back to the bottom without an anchor', async () => {
            const elem = homeScreen();
            await loadRecommendations(ctx(fakeApi(), elem, { homesection0: 'nextup', homesection5: 'none' }));
            expect(row(elem)?.previousElementSibling?.classList.contains('section0')).toBe(true);

            const zonder = homeScreen();
            await loadRecommendations(ctx(fakeApi(), zonder, { homesection5: 'none' }));
            expect(zonder.lastElementChild?.classList.contains(ROOT_CLASS)).toBe(true);
        });
    });

    describe('Negatief (a): fouten halen alleen de eigen rij weg', () => {
        it.each([ 404, 501, 401, 403 ])('should remove the row without a line on HTTP %s (DOM equal to stock)', async status => {
            const api = fakeApi({ home: () => Promise.reject({ status }) });
            const elem = homeScreen();
            const stock = elem.innerHTML;

            await loadRecommendations(ctx(api, elem));

            expect(elem.innerHTML).toBe(stock);
        });

        it('should replace the row by the "unavailable" line on 503 and keep all other sections', async () => {
            const api = fakeApi({ home: () => Promise.reject({ status: 503 }) });
            const elem = homeScreen();
            const stock = upstreamSections(elem);

            await loadRecommendations(ctx(api, elem));

            expect(row(elem)?.textContent).toBe(REC_STRINGS.unavailable);
            expect(cardIds(elem)).toEqual([]);
            expect(upstreamSections(elem)).toEqual(stock);
        });

        it('should give up after 3 s (time-out) with the same line', async () => {
            vi.useFakeTimers();
            const api = fakeApi({ home: () => new Promise(() => undefined) });
            const elem = homeScreen();
            const stock = upstreamSections(elem);

            const done = loadRecommendations(ctx(api, elem));
            await vi.advanceTimersByTimeAsync(REC_TIMEOUT_MS - 1);
            expect(row(elem)?.textContent).toBe(REC_STRINGS.rowTitle);
            await vi.advanceTimersByTimeAsync(1);
            await done;

            expect(row(elem)?.textContent).toBe(REC_STRINGS.unavailable);
            expect(upstreamSections(elem)).toEqual(stock);
        });

        it('should show the line on a network error and on an invalid answer', async () => {
            for (const failure of [ () => Promise.reject(new TypeError('Failed to fetch')), () => Promise.resolve({ rows: 'x' }) ]) {
                const elem = homeScreen();
                await loadRecommendations(ctx(fakeApi({ home: failure }), elem));
                expect(row(elem)?.textContent).toBe(REC_STRINGS.unavailable);
            }
        });

        it('should ignore a failing settings request and use the default position', async () => {
            const elem = homeScreen();
            await loadRecommendations(ctx(fakeApi({ settings: null }), elem));
            expect(row(elem)?.previousElementSibling?.classList.contains('section5')).toBe(true);
            expect(cardIds(elem)).toEqual([ ID_A, ID_B, ID_S ]);
        });
    });

    describe('Negatief (c): een fout in de fork-code laat het startscherm staan', () => {
        it('should keep the other sections when the card rendering throws', async () => {
            vi.mocked(cardBuilder.getCardsHtml).mockImplementationOnce(() => {
                throw new Error('kapot');
            });
            const elem = homeScreen();
            const stock = upstreamSections(elem);

            await expect(homeSections(ctx(fakeApi(), elem))).resolves.toBeUndefined();

            expect(upstreamSections(elem)).toEqual(stock);
            expect(row(elem)?.textContent).toBe(REC_STRINGS.unavailable);
        });

        it('should also call the Anime section, and keep the row when that section fails to load', async () => {
            vi.mocked(loadAnime).mockRejectedValueOnce(new Error('kapot'));
            const elem = homeScreen();

            await expect(homeSections(ctx(fakeApi(), elem))).resolves.toBeUndefined();

            expect(loadAnime).toHaveBeenCalledWith(expect.objectContaining({ elem }));
            expect(row(elem)).not.toBeNull();
        });

        it('should do nothing with an incomplete context', async () => {
            await expect(homeSections({})).resolves.toBeUndefined();
            await expect(homeSections({ elem: 'geen element' })).resolves.toBeUndefined();
        });

        it('should replace its own row on a reload instead of adding a second one', async () => {
            const elem = homeScreen();
            await loadRecommendations(ctx(fakeApi(), elem));
            await loadRecommendations(ctx(fakeApi(), elem));
            expect(elem.querySelectorAll(`.${ROOT_CLASS}`)).toHaveLength(1);
        });
    });

    describe('Kaartmenu (B03-036 kaartmenu)', () => {
        async function loaded(opts = {}) {
            const api = fakeApi(opts);
            const elem = homeScreen();
            await loadRecommendations(ctx(api, elem));
            return { api, elem };
        }

        function openMenu(elem: HTMLElement, id: string, choice: string) {
            vi.mocked(actionsheet.show).mockResolvedValueOnce(choice);
            elem.querySelector<HTMLElement>(`.card[data-id="${id}"] [data-action="menu"]`)?.click();
        }

        it('should show the five items in our own menu and stop the upstream menu', async () => {
            const { elem } = await loaded();
            const upstream = vi.fn();
            elem.querySelector('.itemsContainer')?.addEventListener('click', upstream);
            vi.mocked(actionsheet.show).mockRejectedValueOnce(new Error('geannuleerd'));

            elem.querySelector<HTMLElement>(`.card[data-id="${ID_A}"] [data-action="menu"]`)?.click();
            await flush();

            expect(upstream).not.toHaveBeenCalled();
            const names = vi.mocked(actionsheet.show).mock.calls[0][0].items.map(i => i.name);
            expect(names).toEqual([
                REC_STRINGS.menuWhy, REC_STRINGS.menuNotInterested, REC_STRINGS.menuMoreLikeThis,
                REC_STRINGS.menuLessLikeThis, REC_STRINGS.menuNothingFromSeries
            ]);
        });

        it('should leave out "Waarom aanbevolen?" when show_reasons is false', async () => {
            const { elem } = await loaded({ settings: { show_reasons: false } });
            vi.mocked(actionsheet.show).mockRejectedValueOnce(new Error('geannuleerd'));
            elem.querySelector<HTMLElement>(`.card[data-id="${ID_A}"] [data-action="menu"]`)?.click();
            await flush();
            const names = vi.mocked(actionsheet.show).mock.calls[0][0].items.map(i => i.name);
            expect(names).not.toContain(REC_STRINGS.menuWhy);
        });

        it('should open our menu for the context menu and the tv menu command, not the upstream one', async () => {
            const { elem } = await loaded();
            const upstream = vi.fn();
            const container = elem.querySelector('.itemsContainer');
            container?.addEventListener('contextmenu', upstream);
            container?.addEventListener('command', upstream);
            vi.mocked(actionsheet.show).mockRejectedValue(new Error('geannuleerd'));
            const card = elem.querySelector(`.card[data-id="${ID_B}"]`);

            card?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
            card?.dispatchEvent(new CustomEvent('command', { detail: { command: 'menu' }, bubbles: true, cancelable: true }));
            card?.dispatchEvent(new CustomEvent('command', { detail: { command: 'up' }, bubbles: true, cancelable: true }));
            await flush();

            expect(actionsheet.show).toHaveBeenCalledTimes(2);
            expect(upstream).toHaveBeenCalledTimes(1); // alleen het commando "up" gaat door naar upstream
        });

        it('should open the "Waarom aanbevolen?" dialog from /why instead of a toast (W-2)', async () => {
            const { api, elem } = await loaded();
            openMenu(elem, ID_A, 'why');
            await flush();
            expect(document.querySelector('.jlWhyDialog')).not.toBeNull();
            expect(api.requests.some(r => r.type === 'GET' && r.url.includes(`/items/${ID_A}/why`))).toBe(true);
            expect(toast).not.toHaveBeenCalled();
        });

        it('should show "Aanbevelingen aanpassen" in the row header and open the settings dialog (W-4)', async () => {
            const { elem } = await loaded();
            const adjust = elem.querySelector<HTMLElement>(`.${ROOT_CLASS} .sectionTitleContainer .jlRecommendationsAdjust`);
            expect(adjust?.textContent).toBe(REC_STRINGS.adjustButton);
            adjust?.click();
            await flush();
            expect(document.querySelector('.jlSettingsDialog')).not.toBeNull();
        });

        it('should open the "Wat kijk je graag?" dialog from the cold start card (W-3)', async () => {
            const api = fakeApi({ home: () => Promise.resolve(home('cold', [])) });
            const elem = homeScreen();
            await loadRecommendations(ctx(api, elem));
            elem.querySelector<HTMLElement>('.jlRecommendationsColdStart')?.click();
            await flush();
            expect(document.querySelector('.jlOnboardingDialog')).not.toBeNull();
        });

        it('should remove the card within 2 s on "Niet interessant" and undo it via DELETE (d)', async () => {
            vi.useFakeTimers();
            const { api, elem } = await loaded();

            openMenu(elem, ID_B, 'not_interested');
            await vi.advanceTimersByTimeAsync(0);
            expect(cardIds(elem)).toEqual([ ID_A, ID_S ]);
            await vi.advanceTimersByTimeAsync(0);

            const post = api.requests.find(r => r.type === 'POST');
            expect(JSON.parse(post?.data ?? '{}')).toEqual({ item_id: ID_B, kind: 'not_interested', scope: 'item' });
            expect(post?.headers?.['Idempotency-Key']).toMatch(UUID);
            const undo = elem.querySelector<HTMLButtonElement>('.jlRecommendationsUndoButton');
            expect(undo?.textContent).toBe(REC_STRINGS.undo);

            undo?.click();
            await vi.advanceTimersByTimeAsync(0);

            const del = api.requests.find(r => r.type === 'DELETE');
            expect(del?.url).toBe(`https://server/media/v1/recommendations/feedback/${FEEDBACK_ID}`);
            expect(del?.headers?.['Idempotency-Key']).toMatch(UUID);
            expect(cardIds(elem)).toEqual([ ID_A, ID_B, ID_S ]);
            expect(elem.querySelector('.jlRecommendationsUndo')).toBeNull();
        });

        it('should put the card back with a toast when saving "Niet interessant" fails', async () => {
            const { elem } = await loaded({ feedback: () => Promise.reject({ status: 503 }) });
            openMenu(elem, ID_A, 'not_interested');
            await flush();
            expect(cardIds(elem)).toEqual([ ID_A, ID_B, ID_S ]);
            expect(toast).toHaveBeenCalledWith(REC_STRINGS.saveFailed);
        });

        it('should keep the card hidden with a toast when undo fails', async () => {
            const { elem } = await loaded({ remove: () => Promise.reject({ status: 503 }) });
            openMenu(elem, ID_A, 'not_interested');
            await flush();
            elem.querySelector<HTMLButtonElement>('.jlRecommendationsUndoButton')?.click();
            await flush();
            expect(cardIds(elem)).toEqual([ ID_B, ID_S ]);
            expect(toast).toHaveBeenCalledWith(REC_STRINGS.undoFailed);
        });

        it.each([ [ ID_S, 'series' ], [ ID_A, 'collection' ] ])(
            'should send scope %s → %s for "Niets meer uit deze serie/collectie"', async (id, scope) => {
                const { api, elem } = await loaded();
                openMenu(elem, id, 'nothing_more');
                await flush();
                const post = api.requests.find(r => r.type === 'POST');
                expect(JSON.parse(post?.data ?? '{}')).toEqual({ item_id: id, kind: 'not_interested', scope });
                expect(cardIds(elem)).not.toContain(id);
            });

        it.each([ 'more_like_this', 'less_like_this' ])('should send %s and keep the card', async kind => {
            const { api, elem } = await loaded();
            openMenu(elem, ID_A, kind);
            await flush();
            const post = api.requests.find(r => r.type === 'POST');
            expect(JSON.parse(post?.data ?? '{}')).toEqual({ item_id: ID_A, kind, scope: 'item' });
            expect(cardIds(elem)).toEqual([ ID_A, ID_B, ID_S ]);
            expect(toast).toHaveBeenCalledWith(REC_STRINGS.saved);
        });
    });

    describe('Tv-weergave', () => {
        it('should use a horizontal focus container and count the extra library section on tv', async () => {
            layoutManager.tv = true;
            const prefs = { homesection0: 'resume', homesection1: 'nextup' };
            expect(sectionTypes(userSettings(prefs)).slice(0, 3)).toEqual([ 'smalllibrarytiles', 'resume', 'nextup' ]);

            const elem = homeScreen(11);
            await loadRecommendations(ctx(fakeApi(), elem, prefs));

            expect(row(elem)?.previousElementSibling?.classList.contains('section2')).toBe(true);
            const container = row(elem)?.querySelector('.itemsContainer');
            expect(container?.classList.contains('focuscontainer-x')).toBe(true);
            expect(container?.parentElement?.getAttribute('is')).toBe('emby-scroller');
        });
    });

    describe('Negatief (e): niets in persistente browseropslag', () => {
        it('should not write to localStorage, sessionStorage, cookies or IndexedDB', async () => {
            const setItem = vi.spyOn(Storage.prototype, 'setItem');
            const cookie = vi.spyOn(document, 'cookie', 'set');
            const idb = globalThis.indexedDB ? vi.spyOn(globalThis.indexedDB, 'open') : null;
            const before = [ localStorage.length, sessionStorage.length ];

            const api = fakeApi();
            const elem = homeScreen();
            await loadRecommendations(ctx(api, elem));
            vi.mocked(actionsheet.show).mockResolvedValueOnce('not_interested');
            elem.querySelector<HTMLElement>(`.card[data-id="${ID_A}"] [data-action="menu"]`)?.click();
            await flush();
            elem.querySelector<HTMLButtonElement>('.jlRecommendationsUndoButton')?.click();
            await flush();

            expect(setItem).not.toHaveBeenCalled();
            expect(cookie).not.toHaveBeenCalled();
            if (idb) expect(idb).not.toHaveBeenCalled();
            expect([ localStorage.length, sessionStorage.length ]).toEqual(before);
        });
    });

    describe('Hulpfuncties', () => {
        it('should make RFC 4122 version 4 keys', () => {
            const keys = new Set(Array.from({ length: 50 }, () => uuid4()));
            expect(keys.size).toBe(50);
            for (const key of keys) expect(key).toMatch(UUID);
        });

        it('should read the status of a failed call and none for other errors', async () => {
            await expect(withTimeout(Promise.reject({ status: 503 }))).rejects.toSatisfy(e => httpStatus(e) === 503);
            expect(httpStatus(new TypeError('x'))).toBeUndefined();
            expect(httpStatus(null)).toBeUndefined();
        });
    });
});
/* eslint-enable @typescript-eslint/naming-convention */
