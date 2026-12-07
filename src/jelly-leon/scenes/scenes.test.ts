/* eslint-disable @typescript-eslint/naming-convention -- JSON-contractvelden van GET /media/v1/search */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('lib/jellyfin-apiclient', () => ({ ServerConnections: { currentApiClient: () => undefined } }));

import { error, fakeApiClient, response } from 'jelly-leon/device/testUtils';

import { parsePage, searchScenes } from './api';
import addMenuLink, { resetMenuProbe, SCENES_MENU_CLASS } from './menuLink';
import { ScenesPage } from './page';
import { formatTimecode, msToTicks } from './time';

const flush = () => new Promise(r => setTimeout(r, 0));

const ITEM = '11111111-1111-1111-1111-111111111111';
const body = (extra: object = {}) => ({
    source: 'ondertitels', total: 1, next_cursor: null,
    items: [ {
        item_id: ITEM, name: 'Eigen film', reason: 'ondertiteltekst', hits_total: 2,
        hits: [
            { track_key: 'emb:1', language: 'nld', start_ms: 65_000, end_ms: 67_000, text: 'Het mooiste moment' },
            { track_key: 'emb:1', language: 'nld', start_ms: 3_725_000, end_ms: 3_727_000, text: 'Nog een mooi moment' }
        ]
    } ],
    ...extra
});

function mount(reply: Parameters<typeof fakeApiClient>[0]) {
    const { apiClient, calls } = fakeApiClient(reply);
    const play = vi.fn(() => Promise.resolve());
    const root = document.createElement('div');
    document.body.appendChild(root);
    const page = new ScenesPage(root, { apiClient, play });
    page.render();
    return { page, root, play, calls, apiClient };
}

beforeEach(() => {
    resetMenuProbe();
    document.body.innerHTML = '';
});

describe('Jelly Leon: scènezoeker, tijdcode', () => {
    it('toont MM:SS en vanaf een uur HH:MM:SS', () => {
        expect(formatTimecode(0)).toBe('00:00');
        expect(formatTimecode(65_000)).toBe('01:05');
        expect(formatTimecode(3_599_999)).toBe('59:59');
        expect(formatTimecode(3_725_000)).toBe('01:02:05');
    });

    it('rekent milliseconden om naar Jellyfin-ticks (10 000 per ms)', () => {
        expect(msToTicks(65_000)).toBe(650_000_000);
        expect(msToTicks(0)).toBe(0);
    });
});

describe('Jelly Leon: scènezoeker, scherm', () => {
    it('toont per treffer titel, tijdcode en de cue als reden, en speelt af op de tijdcode in ticks', async () => {
        const { page, root, play, calls } = mount(() => response(200, body()));
        await page.search('mooi');
        expect(calls[0].url).toContain('media/v1/search?q=mooi');
        expect(root.querySelector('.jlScenesTitle')?.textContent).toBe('Eigen film');
        const times = [ ...root.querySelectorAll('.jlScenesTime') ].map(n => n.textContent);
        expect(times).toEqual([ '01:05', '01:02:05' ]);
        expect(root.querySelector('.jlScenesCue')?.textContent).toBe('Het mooiste moment');
        const buttons = root.querySelectorAll<HTMLButtonElement>('.jlScenesPlay');
        expect(buttons[0].textContent).toBe('Afspelen vanaf hier');
        buttons[1].click();
        expect(play).toHaveBeenCalledWith(ITEM, 37_250_000_000);
    });

    it('zoekt via het formulier en toont "laden" tijdens het wachten', async () => {
        const releases: Array<(r: Response) => void> = [];
        const { root } = mount(() => new Promise<Response>(resolve => releases.push(resolve)));
        root.querySelector<HTMLInputElement>('.jlScenesInput')!.value = ' mooi ';
        root.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
        await flush();
        expect(root.querySelector('.jlScenesStatus')?.textContent).toBe('Zoeken…');
        releases[0](response(200, body()));
        await flush();
        expect(root.querySelector('.jlScenesStatus')?.textContent).toBe('');
        expect(root.querySelectorAll('.jlScenesPlay')).toHaveLength(2);
    });

    it('leeg: "Geen treffer"', async () => {
        const { page, root } = mount(() => response(200, body({ total: 0, items: [] })));
        await page.search('niets');
        expect(root.querySelector('.jlScenesStatus')?.textContent).toBe('Geen treffer');
        expect(root.querySelectorAll('.jlScenesItem')).toHaveLength(0);
    });

    it.each([
        [ 'serverfout', () => error(500, 'internal'), 'Zoeken lukt nu niet.' ],
        [ 'niet aangemeld', () => error(401, 'unauthorized'), 'Zoeken lukt nu niet.' ],
        [ 'kinderprofiel', () => error(403, 'forbidden', 'kid_profile'), 'Zoeken lukt nu niet.' ],
        [ 'ongeldig antwoord', () => response(200, { x: 1 }), 'Zoeken lukt nu niet.' ],
        [ 'module uit (404)', () => error(404, 'not_found'), 'Dit onderdeel is niet beschikbaar op deze server.' ],
        [ 'stock-server (501)', () => error(501, 'not_implemented'), 'Dit onderdeel is niet beschikbaar op deze server.' ]
    ])('%s: een melding en geen resultaten', async (_n, reply, text) => {
        const { page, root } = mount(reply);
        await page.search('mooi');
        expect(root.querySelector('.jlScenesStatus')?.textContent).toBe(text);
        expect(root.querySelectorAll('.jlScenesItem')).toHaveLength(0);
    });

    it('korter dan twee tekens: geen verzoek', async () => {
        const { page, calls, root } = mount(() => response(200, body()));
        await page.search('a');
        expect(calls).toHaveLength(0);
        expect(root.querySelector('.jlScenesStatus')?.textContent).toBe('Typ minstens twee tekens.');
    });

    it('"Meer resultaten" haalt de volgende pagina met de cursor en voegt toe', async () => {
        const { page, root, calls } = mount(call => response(200, call.url?.includes('cursor=c2') ?
            body({ items: [ { item_id: 'x', name: 'Tweede', reason: 'ondertiteltekst', hits_total: 0, hits: [] } ] }) :
            body({ next_cursor: 'c2' })));
        await page.search('mooi');
        root.querySelector<HTMLButtonElement>('.jlScenesMore')!.click();
        await flush();
        expect(calls[1].url).toContain('cursor=c2');
        expect([ ...root.querySelectorAll('.jlScenesTitle') ].map(n => n.textContent)).toEqual([ 'Eigen film', 'Tweede' ]);
        expect(root.querySelector('.jlScenesMore')).toBeNull();
    });

    it('(c) toont alleen wat de server geeft: ongeldige treffers vallen weg, er wordt niets aangevuld', async () => {
        const { page, root } = mount(() => response(200, body({
            items: [
                { item_id: ITEM, name: '<b>Eigen</b>', hits: [ { start_ms: -5, text: 'min' }, { start_ms: 1.5, text: 'komma' }, { start_ms: 1000 }, { start_ms: 2000, text: 'goed <i>x</i>' } ] },
                { name: 'zonder id', hits: [] },
                null
            ]
        })));
        await page.search('goed');
        expect(root.querySelectorAll('.jlScenesItem')).toHaveLength(1);
        expect(root.querySelector('.jlScenesTitle')?.textContent).toBe('<b>Eigen</b>');
        expect(root.querySelector('.jlScenesTitle b')).toBeNull();
        expect(root.querySelectorAll('.jlScenesHit')).toHaveLength(1);
        expect(root.querySelector('.jlScenesCue')?.textContent).toBe('goed <i>x</i>');
        expect(root.querySelector('.jlScenesCue i')).toBeNull();
    });

    it('(c) een kinderprofiel ziet geen treffers buiten het antwoord (lege lijst blijft "Geen treffer")', async () => {
        const { page, root } = mount(() => response(200, body({ total: 0, items: [] })));
        await page.search('verborgen');
        expect(root.textContent).not.toContain('verborgen item');
        expect(root.querySelector('.jlScenesStatus')?.textContent).toBe('Geen treffer');
    });

    it('een oudere zoekopdracht overschrijft een nieuwere niet', async () => {
        const releases: Array<(r: Response) => void> = [];
        const { page, root } = mount(() => new Promise<Response>(resolve => releases.push(resolve)));
        const first = page.search('eerste');
        await flush();
        const second = page.search('tweede');
        await flush();
        releases[1](response(200, body()));
        await second;
        releases[0](response(200, body({ items: [ { item_id: 'x', name: 'Oud', hits: [] } ] })));
        await first;
        expect(root.querySelector('.jlScenesTitle')?.textContent).toBe('Eigen film');
    });
});

describe('Jelly Leon: scènezoeker, api', () => {
    it('parsePage weigert een antwoord zonder items', () => {
        expect(parsePage(null)).toBeUndefined();
        expect(parsePage({ items: 'x' })).toBeUndefined();
    });

    it('een 404 met lege body (stock-server) is "absent", geen fout', async () => {
        const empty = { ...response(404), json: () => Promise.reject(new SyntaxError('leeg')) } as Response;
        const { apiClient } = fakeApiClient(() => empty);
        expect(await searchScenes(apiClient, 'mooi')).toEqual({ kind: 'absent' });
    });
});

/** De upstream-zoekpagina in het klein. */
function searchView(): { view: HTMLElement, before: string } {
    const view = document.createElement('div');
    view.id = 'searchPage';
    view.innerHTML = '<div class="searchFields"><input class="searchfields-txtSearch"></div><div class="searchSuggestions"></div>';
    document.body.appendChild(view);
    return { view, before: view.innerHTML };
}

describe('Jelly Leon: menupunt "Zoeken in ondertitels"', () => {
    it('module aan: één menupunt naar de route', async () => {
        const { apiClient, calls } = fakeApiClient(() => response(200, body({ items: [] })));
        const { view } = searchView();
        await addMenuLink(view, apiClient);
        await addMenuLink(view, apiClient);
        const links = view.querySelectorAll(`.${SCENES_MENU_CLASS}`);
        expect(links).toHaveLength(1);
        expect(links[0].getAttribute('href')).toBe('#/jellyleon/scenes');
        expect(calls).toHaveLength(1);
    });

    it('probeert de beschikbaarheid één keer per gebruiker; een fout wordt wel opnieuw geprobeerd', async () => {
        const { apiClient, calls } = fakeApiClient(() => response(200, body({ items: [] })));
        await addMenuLink(searchView().view, apiClient);
        await addMenuLink(searchView().view, apiClient);
        expect(calls).toHaveLength(1);
        (apiClient as unknown as { getCurrentUserId: () => string }).getCurrentUserId = () => 'user-2';
        await addMenuLink(searchView().view, apiClient);
        expect(calls).toHaveLength(2);

        resetMenuProbe();
        let status = 500;
        const { apiClient: flaky, calls: flakyCalls } = fakeApiClient(() => (status === 500 ? error(500, 'internal') : response(200, body({ items: [] }))));
        await addMenuLink(searchView().view, flaky);
        status = 200;
        const { view } = searchView();
        await addMenuLink(view, flaky);
        expect(flakyCalls).toHaveLength(2);
        expect(view.querySelector(`.${SCENES_MENU_CLASS}`)).not.toBeNull();

        resetMenuProbe();
        const { apiClient: off, calls: offCalls } = fakeApiClient(() => error(404, 'not_found'));
        await addMenuLink(searchView().view, off);
        await addMenuLink(searchView().view, off);
        expect(offCalls).toHaveLength(1);
    });

    it.each([
        [ '(a) module uit', () => error(404, 'not_found') ],
        [ '(a) stock-server', () => error(501, 'not_implemented') ],
        [ 'niet aangemeld', () => error(401, 'unauthorized') ],
        [ 'kinderprofiel', () => error(403, 'forbidden') ],
        [ 'serverfout', () => error(500, 'internal') ],
        [ 'ongeldig antwoord', () => response(200, { x: 1 }) ]
    ])('%s: geen menupunt, de upstream-zoekpagina blijft exact gelijk', async (_n, reply) => {
        const { apiClient } = fakeApiClient(reply);
        const { view, before } = searchView();
        await addMenuLink(view, apiClient);
        expect(view.innerHTML).toBe(before);
    });
});
/* eslint-enable @typescript-eslint/naming-convention */
