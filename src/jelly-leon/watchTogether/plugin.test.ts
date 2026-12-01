import { beforeEach, describe, expect, it, vi } from 'vitest';

import { pluginManager } from 'components/pluginManager';
import { ServerConnections } from 'lib/jellyfin-apiclient';
import Events from 'utils/events';

import JellyLeonWatchTogetherPlugin, { controller } from 'plugins/jellyLeon/watchTogether/plugin';

vi.mock('components/pluginManager', () => ({ pluginManager: { firstOfType: vi.fn() } }));
vi.mock('lib/jellyfin-apiclient', () => ({ ServerConnections: { currentApiClient: vi.fn() } }));
vi.mock('components/toast/toast', () => ({ default: vi.fn() }));

beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => { /* stil in de test */ });
});

describe('Jelly Leon Watch Together: webplugin (config.json → jellyLeon/watchTogether/plugin)', () => {
    it('should construct like an upstream plugin and never throw, also when the server connection fails', () => {
        vi.mocked(ServerConnections.currentApiClient).mockImplementation(() => {
            throw new Error('kapot');
        });

        const plugin = new JellyLeonWatchTogetherPlugin();

        expect(plugin).toMatchObject({ name: 'Jelly Leon Watch Together', id: 'jellyleonwatchtogether', type: 'jellyleon' });
        expect(() => Events.trigger(ServerConnections, 'localusersignedin')).not.toThrow();
    });

    it('should reach the SyncPlay core via the plugin instance once the SyncPlay plugin registers', () => {
        const manager = { isSyncPlayEnabled: () => false, getGroupInfo: () => null, getPlayerWrapper: () => null };
        vi.mocked(pluginManager.firstOfType).mockReturnValue(undefined);
        expect(new JellyLeonWatchTogetherPlugin()).toBeDefined();
        const bind = vi.spyOn(controller, 'bindManager');
        vi.mocked(pluginManager.firstOfType).mockReturnValue({ instance: { Manager: manager } });

        Events.trigger(pluginManager, 'registered', [ {} ]);

        expect(bind).toHaveBeenCalled();
        expect(pluginManager.firstOfType).toHaveBeenLastCalledWith('syncplay');
    });
});
