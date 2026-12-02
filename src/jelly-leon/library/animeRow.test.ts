/* eslint-disable @typescript-eslint/naming-convention -- de JSON-velden van de server-API (B03-002) zijn snake_case */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import cardBuilder from 'components/cardbuilder/cardBuilder';
import toast from 'components/toast/toast';

import { loadAnime, ANIME_ROOT_CLASS } from './animeRow';
import { ANIME_STRINGS } from './strings';

vi.mock('components/cardbuilder/cardBuilder', () => ({
    default: {
        getCardsHtml: vi.fn(({ items }: { items: { Id: string, Name: string }[] }) => items
            .map(i => `<div class="card" data-id="${i.Id}"><span class="cardText">${i.Name}</span></div>`)
            .join(''))
    }
}));
vi.mock('components/images/imageLoader', () => ({ default: { lazyChildren: vi.fn() } }));
vi.mock('components/toast/toast', () => ({ default: vi.fn() }));

const ID_A = '11111111-1111-4111-8111-111111111111';
const ID_B = '22222222-2222-4222-8222-222222222222';
const ID_C = '33333333-3333-4333-8333-333333333333';

function entry(id: string, kind = 'series', ids: Record<string, string> = { AniDB: '1234' }) {
    return { item_id: id, kind, name: `naam-${id.slice(0, 2)}`, external_ids: ids };
}

/** Een ApiClient-dubbel: elke aanroep is een belofte; een fout is een afwijzing met `status` zoals een Response. */
function fakeApi(opts: { pages?: Record<string, () => Promise<unknown>>, visible?: string[] } = {}) {
    const urls: string[] = [];
    const pages = opts.pages ?? { '': () => Promise.resolve({ section: 'anime', items: [ entry(ID_A), entry(ID_B, 'movie') ], next_cursor: null }) };
    return {
        urls,
        getCurrentUserId: () => 'gebruiker-1',
        getUrl: (name: string, params?: Record<string, unknown>) => `https://server/${name}?${new URLSearchParams(params as Record<string, string>).toString()}`,
        getItems: vi.fn((_userId: string, query: { Ids: string }) => Promise.resolve({
            Items: query.Ids.split(',')
                .filter(id => (opts.visible ?? [ ID_A, ID_B, ID_C ]).includes(id))
                .map(id => ({ Id: id, Name: `kaart-${id.slice(0, 2)}` }))
        })),
        fetch: vi.fn((call: { url: string }) => {
            urls.push(call.url);
            const cursor = new URL(call.url).searchParams.get('cursor') ?? '';
            return (pages[cursor] ?? (() => Promise.reject({ status: 500 })))();
        })
    };
}

function homeScreen() {
    const elem = document.createElement('div');
    for (let i = 0; i < 10; i++) elem.insertAdjacentHTML('beforeend', `<div class="verticalSection section${i}">stock-${i}</div>`);
    document.body.appendChild(elem);
    return elem;
}

const root = (elem: HTMLElement) => elem.querySelector<HTMLElement>(`.${ANIME_ROOT_CLASS}`);
const run = (api: ReturnType<typeof fakeApi>, elem: HTMLElement) =>
    loadAnime({ elem, apiClient: api as never, user: { Id: 'gebruiker-1' } });

beforeEach(() => {
    vi.mocked(cardBuilder.getCardsHtml).mockClear();
    vi.mocked(toast).mockClear();
});

afterEach(() => {
    document.body.innerHTML = '';
    vi.useRealTimers();
});

describe('Jelly Leon: startschermsectie Anime (B03-002)', () => {
    it('should show the cards in the order of the section, with the external IDs as text', async () => {
        const elem = homeScreen();
        const api = fakeApi();

        await run(api, elem);

        expect(root(elem)?.querySelector('h2')?.textContent).toBe(ANIME_STRINGS.title);
        expect(Array.from(root(elem)!.querySelectorAll('.card')).map(c => c.getAttribute('data-id'))).toEqual([ ID_A, ID_B ]);
        expect(root(elem)!.querySelector('.jlAnimeIds')?.textContent).toBe('AniDB 1234');
        expect(api.urls).toEqual([ 'https://server/media/v1/metadata/sections/anime?limit=30' ]);
        expect(root(elem)!.querySelector('.jlAnimeMessage')).toBeNull();
        expect(elem.querySelectorAll(':scope > .section0, :scope > .section9')).toHaveLength(2); // upstream onaangeroerd
    });

    it('should drop titles the server does not return (no access) and keep the order', async () => {
        const elem = homeScreen();

        await run(fakeApi({ visible: [ ID_B ] }), elem);

        expect(Array.from(root(elem)!.querySelectorAll('.card')).map(c => c.getAttribute('data-id'))).toEqual([ ID_B ]);
    });

    it('should put external data in the DOM as text only (no HTML)', async () => {
        const elem = homeScreen();
        const boos = '<img src=x onerror="window.__jlxss=1">';
        const api = fakeApi({ pages: { '': () => Promise.resolve({
            section: 'anime', next_cursor: null,
            items: [ { item_id: ID_A, kind: 'series', name: boos, external_ids: { [boos]: boos } } ]
        }) } });

        await run(api, elem);

        const ids = root(elem)!.querySelector('.jlAnimeIds')!;
        expect(ids.textContent).toContain(boos.slice(0, 20));
        expect(ids.querySelector('img')).toBeNull();
        expect(root(elem)!.querySelector('img')).toBeNull(); // de naam van de plugin wordt niet gebruikt: de kaart komt van de server
        expect((window as { __jlxss?: number }).__jlxss).toBeUndefined();
    });

    it('should show the loading state first', async () => {
        const elem = homeScreen();
        let finish: ((value: unknown) => void) | undefined;
        const api = fakeApi({ pages: { '': () => new Promise(resolve => {
            finish = resolve;
        }) } });

        const done = run(api, elem);
        await Promise.resolve();

        expect(root(elem)?.querySelector('.jlAnimeMessage')?.textContent).toBe(ANIME_STRINGS.loading);

        finish?.({ section: 'anime', items: [ entry(ID_A) ], next_cursor: null });
        await done;
        expect(root(elem)?.querySelector('.jlAnimeMessage')).toBeNull();
    });

    it.each([
        [ 'een lege sectie', () => Promise.resolve({ section: 'anime', items: [], next_cursor: null }) ],
        [ 'titels die de gebruiker niet mag zien', () => Promise.resolve({ section: 'anime', items: [ entry(ID_C) ], next_cursor: null }) ]
    ])('should remove the section for %s (leeg)', async (_naam, page) => {
        const elem = homeScreen();

        await run(fakeApi({ pages: { '': page }, visible: [] }), elem);

        expect(root(elem)).toBeNull();
        expect(elem.children).toHaveLength(10);
    });

    it.each([ 404, 501, 401, 403 ])('should leave no trace on HTTP %i (module uit, stock-server, geen rechten)', async status => {
        const elem = homeScreen();
        const stock = elem.innerHTML;

        await run(fakeApi({ pages: { '': () => Promise.reject({ status }) } }), elem);

        expect(elem.innerHTML).toBe(stock);
    });

    it.each([
        [ 'HTTP 503', () => Promise.reject({ status: 503 }) ],
        [ 'HTTP 422', () => Promise.reject({ status: 422 }) ],
        [ 'een netwerkfout', () => Promise.reject(new TypeError('netwerk')) ],
        [ 'een ongeldig antwoord', () => Promise.resolve({ items: 'geen lijst' }) ]
    ])('should show only the unavailable line on %s, and leave the upstream sections alone', async (_naam, page) => {
        const elem = homeScreen();

        await run(fakeApi({ pages: { '': page } }), elem);

        expect(root(elem)?.querySelector('.jlAnimeMessage')?.textContent).toBe(ANIME_STRINGS.unavailable);
        expect(root(elem)?.querySelector('.card')).toBeNull();
        expect(elem.querySelector('.section0')?.textContent).toBe('stock-0');
    });

    it('should keep the upstream screen when the card rendering throws (fout in de fork-code)', async () => {
        vi.mocked(cardBuilder.getCardsHtml).mockImplementationOnce(() => {
            throw new Error('kapot');
        });
        const elem = homeScreen();

        await expect(run(fakeApi(), elem)).resolves.toBeUndefined();

        expect(root(elem)?.querySelector('.jlAnimeMessage')?.textContent).toBe(ANIME_STRINGS.unavailable);
        expect(elem.querySelectorAll(':scope > .verticalSection:not(.jlAnime)')).toHaveLength(10);
    });

    it('should show the unavailable line on a time-out', async () => {
        vi.useFakeTimers();
        const elem = homeScreen();
        const done = run(fakeApi({ pages: { '': () => new Promise(() => undefined) } }), elem);

        await vi.advanceTimersByTimeAsync(3100);
        await done;

        expect(root(elem)?.querySelector('.jlAnimeMessage')?.textContent).toBe(ANIME_STRINGS.unavailable);
    });

    it('should load the next page with the cursor from the server on "Meer tonen"', async () => {
        const elem = homeScreen();
        const api = fakeApi({ pages: {
            '': () => Promise.resolve({ section: 'anime', items: [ entry(ID_A) ], next_cursor: '30' }),
            '30': () => Promise.resolve({ section: 'anime', items: [ entry(ID_B) ], next_cursor: null })
        } });

        await run(api, elem);
        root(elem)!.querySelector<HTMLButtonElement>('.jlAnimeMore')!.click();
        await vi.waitFor(() => expect(root(elem)!.querySelectorAll('.card')).toHaveLength(2));

        expect(api.urls[1]).toBe('https://server/media/v1/metadata/sections/anime?limit=30&cursor=30');
        expect(root(elem)!.querySelector('.jlAnimeMore')).toBeNull();
    });

    it('should keep the button and the cards and say so when the next page fails', async () => {
        const elem = homeScreen();
        const api = fakeApi({ pages: {
            '': () => Promise.resolve({ section: 'anime', items: [ entry(ID_A) ], next_cursor: '30' }),
            '30': () => Promise.reject({ status: 503 })
        } });

        await run(api, elem);
        const button = root(elem)!.querySelector<HTMLButtonElement>('.jlAnimeMore')!;
        button.click();
        await vi.waitFor(() => expect(toast).toHaveBeenCalledWith(ANIME_STRINGS.moreFailed));

        expect(root(elem)!.querySelectorAll('.card')).toHaveLength(1);
        expect(button.disabled).toBe(false);
    });

    it('should replace its own section on a reload instead of adding a second one', async () => {
        const elem = homeScreen();

        await run(fakeApi(), elem);
        await run(fakeApi(), elem);

        expect(elem.querySelectorAll(`.${ANIME_ROOT_CLASS}`)).toHaveLength(1);
    });

    it('should do nothing with an incomplete context', async () => {
        await expect(loadAnime({} as never)).resolves.toBeUndefined();
        await expect(loadAnime({ elem: 'geen element' } as never)).resolves.toBeUndefined();
    });

    it('should not touch the screen when it was rebuilt while loading', async () => {
        const elem = homeScreen();
        const api = fakeApi({ pages: { '': () => Promise.resolve({ section: 'anime', items: [ entry(ID_A) ], next_cursor: null }) } });

        const done = run(api, elem);
        root(elem)!.remove(); // het startscherm wordt opnieuw opgebouwd
        await done;

        expect(root(elem)).toBeNull();
        expect(cardBuilder.getCardsHtml).not.toHaveBeenCalled();
    });
});
/* eslint-enable @typescript-eslint/naming-convention */
