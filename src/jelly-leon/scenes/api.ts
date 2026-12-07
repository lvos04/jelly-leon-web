/* eslint-disable @typescript-eslint/naming-convention -- JSON-contractvelden van GET /media/v1/search (B03-008) zijn snake_case */
/**
 * Jelly Leon: `GET /media/v1/search` (scènezoeker, B03-008). De client toont alleen wat de server teruggeeft:
 * een onvolledig of ongeldig deel van het antwoord wordt weggelaten, nooit aangevuld.
 */
import type { ApiClient } from 'jellyfin-apiclient';

import { httpStatus, withTimeout } from 'jelly-leon/recommendations/api';

import { isValidMs } from './time';

export const SCENES_TIMEOUT_MS = 8000;
export const MIN_QUERY = 2;
export const MAX_QUERY = 200;

export interface SceneHit {
    start_ms: number;
    text: string;
}

export interface SceneItem {
    item_id: string;
    name: string;
    hits: SceneHit[];
}

export interface ScenePage {
    items: SceneItem[];
    next_cursor: string | null;
}

export type SceneLoad =
    | { kind: 'ok', page: ScenePage }
    /** 404/501: module uit of stock-server. */
    | { kind: 'absent' }
    | { kind: 'error' };

/** Houdt alleen over wat het contract belooft; verder niets. */
export function parsePage(body: unknown): ScenePage | undefined {
    const data = body as { items?: unknown, next_cursor?: unknown } | null;
    if (!data || !Array.isArray(data.items)) return undefined;
    const items: SceneItem[] = [];
    for (const raw of data.items as Array<Record<string, unknown> | null>) {
        if (!raw || typeof raw.item_id !== 'string' || typeof raw.name !== 'string') continue;
        const hits = (Array.isArray(raw.hits) ? raw.hits : [])
            .filter((h: { start_ms?: unknown, text?: unknown } | null) => !!h && isValidMs(h.start_ms) && typeof h.text === 'string')
            .map((h: SceneHit) => ({ start_ms: h.start_ms, text: h.text }));
        items.push({ item_id: raw.item_id, name: raw.name, hits });
    }
    return { items, next_cursor: typeof data.next_cursor === 'string' ? data.next_cursor : null };
}

/** Wordt nooit afgewezen. */
export async function searchScenes(apiClient: ApiClient, query: string, cursor?: string | null, limit?: number): Promise<SceneLoad> {
    try {
        const params = new URLSearchParams({ q: query });
        if (cursor) params.set('cursor', cursor);
        if (limit) params.set('limit', String(limit));
        const response = await withTimeout(
            apiClient.fetch({ type: 'GET', url: apiClient.getUrl(`media/v1/search?${params.toString()}`) } as never) as Promise<Response>,
            SCENES_TIMEOUT_MS
        );
        const page = parsePage(await response.json());
        return page ? { kind: 'ok', page } : { kind: 'error' };
    } catch (error) {
        const status = httpStatus(error);
        return status === 404 || status === 501 ? { kind: 'absent' } : { kind: 'error' };
    }
}
/* eslint-enable @typescript-eslint/naming-convention */
