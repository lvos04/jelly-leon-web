/**
 * Jelly Leon: fork-eigen webplugin Segmenten (B03-075 webdeel, B03-076; S-G4-46).
 *
 * Geladen via `config.json` → `plugins` als `jellyLeon/segments/plugin` (de generator `web-config.mjs` van de image in
 * jelly-leon zet hem achter de upstream-plugins). Zonder die regel wordt deze module niet geladen: geen hint, geen
 * knop en geen verzoek. De constructor gooit nooit.
 */
import { playbackManager } from 'components/playback/playbackmanager';
import { ServerConnections } from 'lib/jellyfin-apiclient';
import { applyPreferences, currentPreferences, moduleActive } from 'jelly-leon/segments/skipHooks';
import Events from 'utils/events';

import { SegmentsController, type PlayingNow } from './controller';
import './segments.scss';

interface PlayerLike { isLocalPlayer?: boolean, id?: string }

function playing(): PlayingNow | undefined {
    const player = (playbackManager.getPlayers() as PlayerLike[]).find(p => p?.isLocalPlayer === true && p.id === 'htmlvideoplayer');
    if (!player) return undefined;
    const item = playbackManager.currentItem(player) as { Id?: string, ServerId?: string, RunTimeTicks?: number } | null;
    const apiClient = (item?.ServerId ? ServerConnections.getApiClient(item.ServerId) : ServerConnections.currentApiClient()) ?? undefined;
    if (!item?.Id || !apiClient) return undefined;
    const milliseconds = Number(playbackManager.currentTime(player));
    return {
        itemId: item.Id,
        positionS: Number.isFinite(milliseconds) ? milliseconds / 1000 : 0,
        durationS: item.RunTimeTicks ? item.RunTimeTicks / 10_000_000 : undefined,
        apiClient
    };
}

class JellyLeonSegmentsPlugin {
    name = 'Jelly Leon Segmenten';
    id = 'jellyleonsegments';
    type = 'jellyleon';
    priority = 1;

    constructor() {
        try {
            new SegmentsController({
                playing,
                moduleActive,
                preferences: currentPreferences,
                applyPreferences: (actions, etag) => applyPreferences(actions, etag),
                onStart: handler => {
                    Events.on(playbackManager, 'playbackstart', handler);
                    return () => Events.off(playbackManager, 'playbackstart', handler);
                }
            }).start(Events as never);
        } catch {
            console.warn('[Jelly Leon] Segmenten: starten mislukt');
        }
    }
}

export default JellyLeonSegmentsPlugin;
