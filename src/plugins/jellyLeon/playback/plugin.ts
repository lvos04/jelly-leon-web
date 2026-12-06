/**
 * Jelly Leon: fork-eigen webplugin Afspelen (B03-065 webdeel 2, B03-067 webdeel; S-G4-22).
 *
 * Geladen via `config.json` → `plugins` als `jellyLeon/playback/plugin` (de generator `web-config.mjs` van de image in
 * jelly-leon zet hem achter de upstream-plugins). Zonder die regel wordt deze module niet geladen: geen stall-detectie,
 * geen label, geen blok in Playback Info en geen verzoek naar E3, E4 of E5. De constructor gooit nooit.
 */
import { playbackManager } from 'components/playback/playbackmanager';
import { pluginManager } from 'components/pluginManager';
import toast from 'components/toast/toast';
import { PluginType } from 'constants/pluginType';
import { ServerConnections } from 'lib/jellyfin-apiclient';
import inputManager from 'scripts/inputManager';
import Events from 'utils/events';

import { PlaybackController, type ManagerLike } from './controller';
import { setPluginActive } from './state';
import './playback.scss';

function syncPlayActive(): boolean {
    const plugin = pluginManager.firstOfType(PluginType.SyncPlay) as { instance?: { Manager?: { isSyncPlayEnabled?: () => boolean } } } | undefined;
    return plugin?.instance?.Manager?.isSyncPlayEnabled?.() === true;
}

class JellyLeonPlaybackPlugin {
    name = 'Jelly Leon Afspelen';
    id = 'jellyleonplayback';
    type = 'jellyleon';
    priority = 1;

    constructor() {
        try {
            new PlaybackController({
                manager: playbackManager as unknown as ManagerLike,
                events: Events as never,
                getApiClient: serverId => (serverId ? ServerConnections.getApiClient(serverId) : ServerConnections.currentApiClient()) ?? undefined,
                isSyncPlayActive: syncPlayActive,
                showDetails: () => inputManager.handleCommand('togglestats'),
                notify: text => toast(text)
            }).start(playbackManager);
            setPluginActive(true);
        } catch {
            console.warn('[Jelly Leon] Afspelen: starten mislukt');
        }
    }
}

export default JellyLeonPlaybackPlugin;
