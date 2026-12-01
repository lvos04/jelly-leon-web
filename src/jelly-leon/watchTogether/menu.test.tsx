/* eslint-disable @typescript-eslint/naming-convention -- de JSON-velden van de server-API zijn snake_case */
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import toast from 'components/toast/toast';

import SyncPlayMenuSlot, { resetUnreachableToast } from 'plugins/jellyLeon/watchTogether/menu';
import { WT_STRINGS } from 'plugins/jellyLeon/watchTogether/strings';

vi.mock('components/toast/toast', () => ({ default: vi.fn() }));

declare global {
    var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const GROUP = '11111111-1111-4111-8111-111111111111';

function status(code: number) {
    return Promise.reject(Object.assign(new Error(`HTTP ${code}`), { status: code }));
}

function fakeApi(capabilities: () => Promise<unknown>, diagnostics: () => Promise<unknown> = () => Promise.resolve({ participants: [] })) {
    return {
        getUrl: (path: string) => `/${path}`,
        fetch: vi.fn((req: { url: string }) => (req.url.endsWith('/capabilities') ? capabilities() : diagnostics()))
    };
}

async function settle() {
    for (let i = 0; i < 10; i++) {
        await act(async () => {
            await Promise.resolve();
        });
    }
}

describe('Jelly Leon Watch Together: menu-items (W1) en deelnemers (W4)', () => {
    let container: HTMLDivElement;
    let root: Root;

    beforeEach(() => {
        globalThis.IS_REACT_ACT_ENVIRONMENT = true;
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
        vi.mocked(toast).mockReset();
        resetUnreachableToast();
    });

    afterEach(() => {
        act(() => root.unmount());
        container.remove();
    });

    async function show(api: ReturnType<typeof fakeApi>, extra: Record<string, unknown> = {}) {
        const onMenuClose = vi.fn();
        await act(async () => {
            root.render(<SyncPlayMenuSlot ctx={{ open: true, isSyncPlayEnabled: true, currentGroup: { GroupId: GROUP }, onMenuClose, apiClient: api, ...extra }} />);
        });
        await settle();
        return onMenuClose;
    }

    it('should show a grey item with a spinner while loading', async () => {
        await show(fakeApi(() => new Promise(() => undefined)));

        const item = container.querySelector('[role="menuitem"]');
        expect(item?.textContent).toBe(WT_STRINGS.menuLoading);
        expect(item?.getAttribute('aria-disabled')).toBe('true');
        expect(item?.querySelector('[role="progressbar"]')).not.toBeNull();
    });

    it.each([ 404, 501 ])('should show only the upstream items without a message when capabilities answer %i', async code => {
        await show(fakeApi(() => status(code)));

        expect(container.textContent).toBe('');
        expect(toast).not.toHaveBeenCalled();
    });

    it('should show nothing and one toast when Watch Together is unreachable', async () => {
        await show(fakeApi(() => status(500)));

        expect(container.textContent).toBe('');
        expect(toast).toHaveBeenCalledWith(WT_STRINGS.unreachable);
    });

    it('should show the unreachable toast at most once per interval when the menu opens again', async () => {
        await show(fakeApi(() => status(500)));
        await show(fakeApi(() => status(503)), { open: false });
        await show(fakeApi(() => status(503)));

        expect(toast).toHaveBeenCalledTimes(1);
    });

    it('should not call the server outside a group or while the menu is closed', async () => {
        const api = fakeApi(() => Promise.resolve({ features: {} }));
        await show(api, { isSyncPlayEnabled: false, currentGroup: undefined });
        await show(api, { open: false });

        expect(api.fetch).not.toHaveBeenCalled();
        expect(container.textContent).toBe('');
    });

    it('should open the participants dialog with names as text and "—" for unmeasured values', async () => {
        const api = fakeApi(() => Promise.resolve({ decorator_active: true, features: {} }), () => Promise.resolve({
            participants: [
                { display_name: '<b>Anna</b>', is_self: true, network: 'lan', ping_ms: null, drift_ms: null, play_method: 'onbekend' },
                { display_name: 'Bob', is_self: false, network: 'vpn', ping_ms: 42, drift_ms: { p50: 10, p95: 60, window_s: 60 }, play_method: 'Transcode' },
                { display_name: 'Bob', is_self: false, network: 'raar', ping_ms: null, drift_ms: null, play_method: 'DirectPlay' }
            ]
        }));
        const onMenuClose = await show(api);

        const item = container.querySelector<HTMLElement>('[role="menuitem"]');
        expect(item?.textContent).toBe(WT_STRINGS.menuParticipants);
        await act(async () => item?.click());
        await settle();

        expect(onMenuClose).toHaveBeenCalledTimes(1);
        const dialog = document.querySelector('[role="dialog"]');
        expect(dialog?.textContent).toContain(WT_STRINGS.dialogTitle);
        expect(dialog?.textContent).toContain(`<b>Anna</b> ${WT_STRINGS.you}`);
        expect(dialog?.querySelector('b')).toBeNull(); // HTML als tekst
        expect(dialog?.textContent).toContain('Netwerk: Thuis · Ping: — · Drift: — · Afspelen: —');
        expect(dialog?.textContent).toContain('Netwerk: VPN · Ping: 42 ms · Drift: 60 ms · Afspelen: Transcode');
        expect(dialog?.textContent).toContain('Netwerk: Onbekend · Ping: — · Drift: — · Afspelen: Direct');
        expect(dialog?.querySelector(`[title="${WT_STRINGS.notMeasured}"]`)).not.toBeNull();
        expect(dialog?.textContent).not.toContain(WT_STRINGS.decoratorInactive);
        expect(api.fetch).toHaveBeenCalledWith(expect.objectContaining({ url: `/media/v1/watch/groups/${GROUP}/diagnostics` }));
    });

    it('should show the banner when the decorator is inactive, and a message when the participants cannot be loaded', async () => {
        await show(fakeApi(() => Promise.resolve({ decorator_active: false, features: {} }), () => status(404)));
        await act(async () => container.querySelector<HTMLElement>('[role="menuitem"]')?.click());
        await settle();

        const dialog = document.querySelector('[role="dialog"]');
        expect(dialog?.textContent).toContain(WT_STRINGS.decoratorInactive);
        expect(dialog?.textContent).toContain(WT_STRINGS.loadFailed);
    });

    it('should render nothing and show one toast when the fork items throw (own error boundary)', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => { /* stil in de test */ });
        const onderdruk = (e: ErrorEvent) => e.preventDefault();
        window.addEventListener('error', onderdruk);
        // Een kapotte context: currentGroup met een gooiende getter.
        const kapot = { get GroupId(): string {
            throw new Error('kapot');
        } };
        await show(fakeApi(() => Promise.resolve({ features: {} })), { currentGroup: kapot });
        window.removeEventListener('error', onderdruk);

        expect(container.textContent).toBe('');
        expect(toast).toHaveBeenCalledWith(WT_STRINGS.unreachable);
    });
});
/* eslint-enable @typescript-eslint/naming-convention */
