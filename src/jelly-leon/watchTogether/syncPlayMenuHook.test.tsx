import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import SyncPlayMenu from 'apps/modern/components/AppToolbar/menus/SyncPlayMenu';

import menuSlot from 'plugins/jellyLeon/watchTogether/menu';

// Haak JLW-0006 in het upstream-bestand SyncPlayMenu.tsx: de upstream-afhankelijkheden zijn dubbels, de haakmodule
// (src/jelly-leon/hooks, JlHookSlot) is echt. Het fork-onderdeel is een dubbel, zodat de proef een fout kan forceren.
vi.mock('plugins/jellyLeon/watchTogether/menu', () => ({ default: vi.fn(() => null) }));
vi.mock('lib/globalize', () => ({ default: { translate: (key: string) => key } }));
vi.mock('hooks/useApi', () => ({
    useApi: () => ({
        __legacyApiClient__: { naam: 'api' },
        user: { Name: 'Anna', Policy: { SyncPlayAccess: 'CreateAndJoinGroups' } }
    })
}));
vi.mock('apps/modern/features/syncPlay/hooks/useSyncPlay', () => ({
    useSyncPlay: () => ({
        isActive: true,
        currentGroup: { GroupId: 'groep-1', GroupName: 'Groep', Participants: [] },
        syncPlay: { Manager: { isPlaylistEmpty: () => true, isPlaybackActive: () => false } }
    })
}));
vi.mock('apps/modern/features/syncPlay/hooks/api/useSyncPlayGroups', () => ({ useSyncPlayGroups: () => ({ data: [] }) }));
vi.mock('apps/modern/features/syncPlay/hooks/api/useCreateSyncPlayGroup', () => ({ useCreateSyncPlayGroup: () => ({ mutate: vi.fn() }) }));
vi.mock('apps/modern/features/syncPlay/hooks/api/useJoinSyncPlayGroup', () => ({ useJoinSyncPlayGroup: () => ({ mutate: vi.fn() }) }));
vi.mock('apps/modern/features/syncPlay/hooks/api/useLeaveSyncPlayGroup', () => ({ useLeaveSyncPlayGroup: () => ({ mutate: vi.fn() }) }));
vi.mock('apps/modern/features/syncPlay/components/SyncPlayGroupListItem', () => ({ default: () => <span>groepsregel</span> }));

declare global {
    var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

function onderdruk(event: ErrorEvent) {
    event.preventDefault();
}

async function settle() {
    for (let i = 0; i < 20; i++) {
        await act(async () => {
            await Promise.resolve();
        });
    }
}

describe('Jelly Leon: haak syncplay.menu in SyncPlayMenu (JLW-0006)', () => {
    let container: HTMLDivElement;
    let root: Root;

    beforeEach(() => {
        globalThis.IS_REACT_ACT_ENVIRONMENT = true;
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
        vi.mocked(menuSlot).mockReset();
        vi.spyOn(console, 'warn').mockImplementation(() => { /* stil in de test */ });
        vi.spyOn(console, 'error').mockImplementation(() => { /* stil in de test */ });
        window.addEventListener('error', onderdruk);
    });

    afterEach(() => {
        act(() => root.unmount());
        container.remove();
        window.removeEventListener('error', onderdruk);
    });

    async function renderMenu() {
        const onMenuClose = vi.fn();
        await act(async () => {
            root.render(<SyncPlayMenu open anchorEl={document.body} onMenuClose={onMenuClose} />);
        });
        await settle();
        return onMenuClose;
    }

    it('should render the fork slot with the menu context, next to the upstream items', async () => {
        vi.mocked(menuSlot).mockImplementation(() => <li>fork-item</li>);

        const onMenuClose = await renderMenu();

        expect(menuSlot).toHaveBeenCalled();
        expect(vi.mocked(menuSlot).mock.calls[0][0]).toEqual({
            ctx: {
                open: true,
                isSyncPlayEnabled: true,
                currentGroup: { GroupId: 'groep-1', GroupName: 'Groep', Participants: [] },
                onMenuClose,
                apiClient: { naam: 'api' }
            }
        });
        expect(document.body.textContent).toContain('Settings');
        expect(document.body.textContent).toContain('fork-item');
    });

    it('(d) should keep the upstream SyncPlay menu working when the fork code throws', async () => {
        vi.mocked(menuSlot).mockImplementation(() => {
            throw new Error('kapot');
        });

        await renderMenu();

        expect(menuSlot).toHaveBeenCalled();
        const items = Array.from(document.querySelectorAll('#app-sync-play-menu [role="menuitem"]')).map(e => e.textContent);
        expect(items).toEqual([ 'Settings' ]);
    });
});
