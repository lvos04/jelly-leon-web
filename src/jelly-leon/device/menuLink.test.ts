/* eslint-disable @typescript-eslint/naming-convention -- JSON-contractvelden van module Devices (F5.5.1) */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('lib/jellyfin-apiclient', () => ({ ServerConnections: { currentApiClient: () => undefined } }));

import addMenuLink, { MENU_LINK_CLASS } from './menuLink';
import { error, fakeApiClient, response } from './testUtils';

/** De upstream-pagina "Afspelen" in het klein: een kop en de `.settingsContainer`. */
function playbackView(): { view: HTMLElement, before: string } {
    const view = document.createElement('div');
    view.innerHTML = '<div class="content-primary"><form><div class="settingsContainer"><h2>Afspelen</h2></div></form></div>';
    document.body.appendChild(view);
    return { view, before: view.innerHTML };
}

beforeEach(() => {
    document.body.innerHTML = '';
});

describe('Jelly Leon: menupunt "Dit apparaat" (W4)', () => {
    it('E6 antwoordt (module aan): het menupunt staat vóór de upstream-instellingen, één keer', async () => {
        const { apiClient } = fakeApiClient(() => response(200, { device_id: 'o', rules: [] }));
        const { view } = playbackView();
        await addMenuLink(view, 'user-1', apiClient);
        await addMenuLink(view, 'user-1', apiClient);
        const links = view.querySelectorAll(`.${MENU_LINK_CLASS}`);
        expect(links).toHaveLength(1);
        expect(links[0].getAttribute('href')).toBe('#/jellyleon/apparaat');
        expect(links[0].textContent).toContain('Dit apparaat');
        expect(links[0].nextElementSibling?.className).toBe('settingsContainer');
    });

    it.each([
        [ 'module uit', () => error(404, 'not_found') ],
        [ 'stock-server', () => error(501, 'not_implemented') ],
        [ 'serverfout', () => error(500, 'internal') ]
    ])('(g) %s: geen menupunt, de upstream-pagina blijft exact gelijk', async (_name, reply) => {
        const { apiClient } = fakeApiClient(reply);
        const { view, before } = playbackView();
        await addMenuLink(view, 'user-1', apiClient);
        expect(view.innerHTML).toBe(before);
    });

    it('(g) beheerder bekijkt de instellingen van een andere gebruiker: geen menupunt en geen verzoek', async () => {
        const { apiClient, calls } = fakeApiClient(() => response(200, {}));
        const { view, before } = playbackView();
        await addMenuLink(view, 'andere-gebruiker', apiClient);
        expect(view.innerHTML).toBe(before);
        expect(calls).toHaveLength(0);
    });
});
/* eslint-enable @typescript-eslint/naming-convention */
