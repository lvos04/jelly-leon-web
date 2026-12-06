/**
 * Jelly Leon: haak H-PLAYBACKINFO (JLW-0009) — het blok "Jelly Leon" in Playback Info (bouwplan B03 §F5.6.1 W2).
 *
 * Upstream `getTranscodingStats` (src/components/playerstats/playerstats.js) roept {@link appendJellyLeonInfo} één keer
 * aan (met de lokale speler), na de regel met `TranscodeReasons`, en geeft de lijst daarna ongewijzigd door. Synchroon: Playback Info tekent
 * zich bij elke `timeupdate` opnieuw (hooguit eens per 700 ms); het E5-antwoord komt uit een cache en verschijnt bij
 * de volgende tekenronde. Deze functie gooit nooit (foutgrens): bij plugin uit (config.json), module uit of stock-server,
 * E5 404, 501 of time-out, of een fout in deze code blijft de lijst exact zoals upstream hem maakte.
 */
import { playbackManager } from 'components/playback/playbackmanager';
import { ServerConnections } from 'lib/jellyfin-apiclient';

import { errorRows, explainRows, loadingRows, type StatRow } from './explain';
import { explainFor, moduleOn } from './state';

interface SessionLike {
    ServerId?: string;
}

/** De PlaySessionId komt van de lokale speler: de serversessie (`/Sessions`) bevat hem niet. */
function rowsFor(session: SessionLike, player: unknown): StatRow[] {
    if (!player) return [];
    const playSessionId = playbackManager.playSessionId(player);
    if (typeof playSessionId !== 'string' || !playSessionId || playSessionId.length > 128) return [];
    const serverId = session?.ServerId || playbackManager.currentItem(player)?.ServerId;
    const apiClient = serverId ? ServerConnections.getApiClient(serverId) : ServerConnections.currentApiClient();
    if (!moduleOn(apiClient)) return [];
    const { result } = explainFor(apiClient, playSessionId);
    if (!result) return loadingRows();
    if (result.kind === 'ok') return explainRows(result.explain);
    if (result.kind === 'error') return errorRows(result.traceId);
    return []; // 404, 501, time-out: upstream-blok ongewijzigd
}

/** Voegt het blok "Jelly Leon" toe aan `sessionStats` (alleen als alles klopt). Gooit nooit. */
export function appendJellyLeonInfo(sessionStats: StatRow[], session: SessionLike, player: unknown): void {
    try {
        const rows = rowsFor(session, player);
        if (rows.length && Array.isArray(sessionStats)) sessionStats.push(...rows);
    } catch {
        // Foutgrens: Playback Info blijft zoals upstream.
    }
}
