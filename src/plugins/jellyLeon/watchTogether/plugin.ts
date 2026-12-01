/**
 * Jelly Leon: fork-eigen webplugin Watch Together (B03-024, bouwplan B03 §F1.3 en §F1.6.1).
 *
 * Geladen via `config.json` → `plugins` als `jellyLeon/watchTogether/plugin` (de generator `web-config.mjs` van de
 * image in jelly-leon zet hem achter de upstream-plugins). Zonder die regel wordt deze module niet geladen en gedraagt de
 * webclient zich als upstream. De constructor gooit nooit: `loadPlugins` (src/index.jsx) laadt alle plugins samen.
 */
import { pluginManager } from 'components/pluginManager';
import toast from 'components/toast/toast';
import { PluginType } from 'constants/pluginType';
import { ServerConnections } from 'lib/jellyfin-apiclient';
import Events from 'utils/events';

import { WatchTogetherController, type SyncPlayManagerLike } from './controller';

function syncPlayManager(): SyncPlayManagerLike | undefined {
    const plugin = pluginManager.firstOfType(PluginType.SyncPlay) as { instance?: { Manager?: SyncPlayManagerLike } } | undefined;
    return plugin?.instance?.Manager;
}

export const controller = new WatchTogetherController({
    getApiClient: () => ServerConnections.currentApiClient(),
    getManager: syncPlayManager,
    toast: text => toast(text)
});

class JellyLeonWatchTogetherPlugin {
    name = 'Jelly Leon Watch Together';
    id = 'jellyleonwatchtogether';
    type = 'jellyleon';
    priority = 1;

    constructor() {
        this.init();
    }

    init() {
        try {
            // De SyncPlay-plugin kan later geregistreerd worden (plugins laden tegelijk).
            Events.on(pluginManager, 'registered', () => {
                try {
                    controller.bindManager();
                } catch {
                    // Nooit de pluginregistratie breken.
                }
            });
            Events.on(ServerConnections, 'localusersignedin', () => {
                controller.refresh().catch(() => undefined);
            });
            controller.refresh().catch(() => undefined);
        } catch {
            console.warn('[Jelly Leon] Watch Together: starten mislukt');
        }
    }
}

export default JellyLeonWatchTogetherPlugin;
