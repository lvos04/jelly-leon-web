/**
 * Jelly Leon: ingang "Ondertitels (Jelly Leon)" op de itempagina (W2, S-P5-120). Afnemer van haak `itemdetails.reload`
 * (JLW-0007, H-ITEMDETAILS; geen extra upstream-patch: de verdeler `jelly-leon/hooks/itemDetails` roept deze handler
 * naast het kwaliteitslabel aan).
 *
 * Eerst `GET /media/v1/subtitles/items/{itemId}` (alleen het item-ID). Alleen bij een geldig antwoord komt er een knop bij
 * de upstream-knoppen; bij 404 (stock-server, module uit, kinderprofiel, onzichtbaar item), 401/403/501/5xx, een
 * netwerkfout of een ongeldig antwoord: geen knop en geen melding, de pagina blijft gelijk aan upstream.
 */
import type { ApiClient } from 'jellyfin-apiclient';

import { getItemStatus } from './api';
import { openSubtitlesDialog, type SubContext } from './dialog';
import { SUB_STRINGS } from './strings';

export const ENTRY_CLASS = 'jlSubtitlesEntry';
const latestCall = new WeakMap<HTMLElement, object>();

export interface ItemDetailsContext {
    page?: unknown;
    item?: { Id?: unknown, Type?: unknown, SeriesId?: unknown };
    apiClient?: ApiClient;
}

function normalizeId(id: unknown): string {
    return typeof id === 'string' && /^[0-9a-fA-F-]{32,36}$/.test(id) ? id.replace(/-/g, '').toLowerCase() : '';
}

/** Start de upstream-speler via de bestaande playbackManager (geen spelerpatch). */
async function play(apiClient: ApiClient, itemId: string, startPositionTicks: number): Promise<unknown> {
    const { playbackManager } = await import('components/playback/playbackmanager');
    return playbackManager.play({ ids: [ itemId ], serverId: apiClient.serverId(), startPositionTicks });
}

function entryButton(onClick: () => void): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.setAttribute('is', 'emby-button');
    btn.type = 'button';
    btn.className = `button-flat detailButton ${ENTRY_CLASS}`;
    btn.title = SUB_STRINGS.entry;
    btn.setAttribute('aria-label', SUB_STRINGS.entry);
    btn.setAttribute('aria-haspopup', 'dialog');
    const content = document.createElement('div');
    content.className = 'detailButton-content';
    const icon = document.createElement('span');
    icon.className = 'material-icons detailButton-icon closed_caption';
    icon.setAttribute('aria-hidden', 'true');
    content.appendChild(icon);
    btn.appendChild(content);
    btn.addEventListener('click', () => {
        try {
            onClick();
        } catch {
            // Foutgrens: een fout in de dialoog laat de itempagina werken.
        }
    });
    return btn;
}

/** Zet (of herzet) de ingang op de itempagina `ctx.page`. Wijst nooit af. */
export default async function subtitlesEntry(ctx: ItemDetailsContext): Promise<void> {
    const { page, item, apiClient } = ctx;
    if (!(page instanceof HTMLElement) || !apiClient) return;
    const call = {};
    latestCall.set(page, call);
    for (const old of Array.from(page.querySelectorAll(`.${ENTRY_CLASS}`))) old.remove();
    const itemId = normalizeId(item?.Id);
    const container = page.querySelector('.mainDetailButtons');
    if (!itemId || !container) return;

    try {
        const status = await getItemStatus(apiClient, itemId);
        if (!status || typeof status !== 'object' || normalizeId(status.item_id) !== itemId) return;
    } catch {
        return; // 404/501/403/5xx/netwerk: geen ingang, geen melding
    }
    if (latestCall.get(page) !== call || !container.isConnected) return;

    const subCtx: SubContext = {
        apiClient,
        itemId,
        item,
        play: (id, ticks) => play(apiClient, id, ticks)
    };
    container.appendChild(entryButton(() => openSubtitlesDialog(subCtx)));
}
