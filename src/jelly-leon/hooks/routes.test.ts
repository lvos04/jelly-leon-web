import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

const addMenuLink = vi.fn(() => Promise.resolve());
vi.mock('../device/menuLink', () => ({ default: addMenuLink }));
const addScenesLink = vi.fn(() => Promise.resolve());
vi.mock('../scenes/menuLink', () => ({ default: addScenesLink }));

import { DEVICE_ROUTE_PATH, jlUserRoutes, SCENES_ROUTE_PATH, onViewShow, resetJlRoutesForTests } from './routes';

const UPSTREAM_FILES = [ 'src/apps/modern/routes/asyncRoutes/user.ts', 'src/apps/legacy/routes/asyncRoutes/user.ts' ];

function showView(hash: string, withContainer = true) {
    window.location.hash = hash;
    const view = document.createElement('div');
    if (withContainer) view.innerHTML = '<div class="settingsContainer"></div>';
    document.body.appendChild(view);
    view.dispatchEvent(new CustomEvent('viewshow', { bubbles: true, detail: { params: { userId: 'user-1' } } }));
    return view;
}

const flush = () => new Promise(r => setTimeout(r, 0));

afterEach(() => {
    resetJlRoutesForTests();
    addMenuLink.mockClear();
    addScenesLink.mockClear();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
});

describe('Jelly Leon: haak H-ROUTE (JLW-0010)', () => {
    it.each(UPSTREAM_FILES)('%s: precies één import en één aanroep', file => {
        const source = readFileSync(resolve(process.cwd(), file), 'utf8');
        expect(source.match(/from 'jelly-leon\/hooks\/routes'/g)).toHaveLength(1);
        expect(source.match(/jlUserRoutes\(\)/g)).toHaveLength(1);
        expect(source.match(/jlUserRoutes/g)).toHaveLength(2);
    });

    it('ASYNC_USER_ROUTES houdt de upstream-routes en krijgt het scherm "Dit apparaat" erbij (beide layouts)', async () => {
        const modern = (await import('apps/modern/routes/asyncRoutes/user')).ASYNC_USER_ROUTES;
        const legacy = (await import('apps/legacy/routes/asyncRoutes/user')).ASYNC_USER_ROUTES;
        for (const routes of [ modern, legacy ]) {
            expect(routes.map(r => r.path)).toContain('userprofile');
            expect(routes.slice(-2)).toEqual([
                { path: DEVICE_ROUTE_PATH, page: 'jellyLeon/device' },
                { path: SCENES_ROUTE_PATH, page: 'jellyLeon/scenes' }
            ]);
        }
    });

    it('geeft telkens een kopie en zet de luisteraar maar één keer', () => {
        const spy = vi.spyOn(document, 'addEventListener');
        const first = jlUserRoutes();
        first[0].path = 'gewijzigd';
        expect(jlUserRoutes()[0].path).toBe(DEVICE_ROUTE_PATH);
        expect(spy.mock.calls.filter(c => c[0] === 'viewshow')).toHaveLength(1);
    });

    it('foutgrens: gooit het toevoegen, dan geen eigen routes en wel een waarschuwing', () => {
        vi.spyOn(document, 'addEventListener').mockImplementation(() => {
            throw new Error('x');
        });
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        expect(jlUserRoutes()).toEqual([]);
        expect(warn).toHaveBeenCalled();
    });

    it('het menupunt wordt alleen op de upstream-pagina "Afspelen" geladen', async () => {
        jlUserRoutes();
        showView('#/mypreferencesdisplay.html');
        showView('#/mypreferencesplayback.html', false);
        await flush();
        expect(addMenuLink).not.toHaveBeenCalled();
        const view = showView('#/mypreferencesplayback.html?userId=user-1');
        await flush();
        expect(addMenuLink).toHaveBeenCalledWith(view, 'user-1');
    });

    it('het menupunt van de scènezoeker wordt alleen op de upstream-zoekpagina geladen', async () => {
        jlUserRoutes();
        const other = showView('#/search');
        other.id = 'andereId';
        other.dispatchEvent(new CustomEvent('viewshow', { bubbles: true }));
        await flush();
        expect(addScenesLink).not.toHaveBeenCalled();
        window.location.hash = '#/home';
        const home = document.createElement('div');
        home.id = 'searchPage';
        document.body.appendChild(home);
        home.dispatchEvent(new CustomEvent('viewshow', { bubbles: true }));
        await flush();
        expect(addScenesLink).not.toHaveBeenCalled();
        window.location.hash = '#/search?query=ab';
        const search = document.createElement('div');
        search.id = 'searchPage';
        document.body.appendChild(search);
        search.dispatchEvent(new CustomEvent('viewshow', { bubbles: true }));
        await flush();
        expect(addScenesLink).toHaveBeenCalledWith(search);
    });

    it('(b) een fout in de fork-code van het zoekmenu laat de upstream-zoekpagina ongemoeid', async () => {
        jlUserRoutes();
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        addScenesLink.mockRejectedValueOnce(new Error('kapot'));
        window.location.hash = '#/search';
        const search = document.createElement('div');
        search.id = 'searchPage';
        search.innerHTML = '<input class="searchfields-txtSearch">';
        document.body.appendChild(search);
        const before = search.innerHTML;
        expect(() => search.dispatchEvent(new CustomEvent('viewshow', { bubbles: true }))).not.toThrow();
        await flush();
        expect(search.innerHTML).toBe(before);
        expect(warn).toHaveBeenCalled();
    });

    it('een kapotte viewshow-gebeurtenis gooit niet', () => {
        expect(() => onViewShow({ target: null } as unknown as Event)).not.toThrow();
    });
});
