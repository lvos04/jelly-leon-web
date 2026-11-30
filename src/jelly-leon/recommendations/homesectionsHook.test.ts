import { beforeEach, describe, expect, it, vi } from 'vitest';

import { loadSections } from 'components/homesections/homesections';

import homeSections from './homeRow';

// Haak JLW-0004 in het upstream-bestand homesections.js: de upstream-afhankelijkheden zijn dubbels, de haakmodule
// (src/jelly-leon/hooks) is echt. De handler zelf is een dubbel, zodat de proef een fout in de fork-code kan forceren.
vi.mock('./homeRow', () => ({ default: vi.fn() }));
vi.mock('components/layoutManager', () => ({ default: { tv: false } }));
vi.mock('hooks/api/useUserViews', () => ({ getUserViewsQuery: vi.fn(() => ({})) }));
vi.mock('lib/globalize', () => ({ default: { translate: (key: string) => key } }));
vi.mock('lib/jellyfin-apiclient/ServerConnections', () => ({ default: { getApi: vi.fn(() => ({})) } }));
vi.mock('utils/dashboard', () => ({ default: { navigate: vi.fn() } }));
vi.mock('utils/query/queryClient', () => ({
    queryClient: { fetchQuery: vi.fn(() => Promise.resolve({ Items: [ { Id: 'bibliotheek' } ] })) }
}));
vi.mock('elements/emby-button/paper-icon-button-light', () => ({}));
vi.mock('elements/emby-itemscontainer/emby-itemscontainer', () => ({}));
vi.mock('elements/emby-scroller/emby-scroller', () => ({}));
vi.mock('elements/emby-button/emby-button', () => ({}));
vi.mock('components/homesections/sections/activeRecordings', () => ({ loadRecordings: vi.fn() }));
vi.mock('components/homesections/sections/libraryButtons', () => ({ loadLibraryButtons: vi.fn() }));
vi.mock('components/homesections/sections/libraryTiles', () => ({
    loadLibraryTiles: vi.fn((elem: HTMLElement) => {
        elem.textContent = 'bibliotheken';
    })
}));
vi.mock('components/homesections/sections/liveTv', () => ({ loadLiveTV: vi.fn(() => Promise.resolve()) }));
vi.mock('components/homesections/sections/nextUp', () => ({ loadNextUp: vi.fn() }));
vi.mock('components/homesections/sections/recentlyAdded', () => ({ loadRecentlyAdded: vi.fn() }));
vi.mock('components/homesections/sections/resume', () => ({ loadResume: vi.fn() }));

const apiClient = { serverId: () => 'server', getCurrentUserId: () => 'gebruiker-1' };
const user = { Id: 'gebruiker-1', Policy: {} };
const userSettings = { get: () => null };

async function settle() {
    for (let i = 0; i < 20; i++) await Promise.resolve();
}

beforeEach(() => {
    vi.mocked(homeSections).mockReset();
    vi.spyOn(console, 'warn').mockImplementation(() => { /* stil in de test */ });
});

describe('Jelly Leon: haak home.sections in loadSections (JLW-0004)', () => {
    it('should call the handler once with the home screen context, without awaiting it', async () => {
        vi.mocked(homeSections).mockReturnValue(new Promise(() => undefined)); // rondt nooit af
        const elem = document.createElement('div');

        await loadSections(elem, apiClient, user, userSettings);
        await settle();

        expect(homeSections).toHaveBeenCalledTimes(1);
        expect(homeSections).toHaveBeenCalledWith({ elem, apiClient, user, userSettings });
        expect(elem.querySelectorAll(':scope > .verticalSection')).toHaveLength(10);
        expect(elem.querySelector('.section0')?.textContent).toBe('bibliotheken');
    });

    it.each([
        [ 'gooit', () => {
            throw new Error('kapot');
        } ],
        [ 'wijst af', () => Promise.reject(new Error('kapot')) ]
    ])('should keep the upstream home screen when the fork handler %s (foutgrens)', async (_naam, handler) => {
        vi.mocked(homeSections).mockImplementation(handler);
        const elem = document.createElement('div');

        await expect(loadSections(elem, apiClient, user, userSettings)).resolves.toBeDefined();
        await settle();

        expect(homeSections).toHaveBeenCalledTimes(1);
        expect(elem.classList.contains('homeSectionsContainer')).toBe(true);
        expect(elem.querySelectorAll(':scope > .verticalSection')).toHaveLength(10);
        expect(elem.querySelector('.section0')?.textContent).toBe('bibliotheken');
    });
});
