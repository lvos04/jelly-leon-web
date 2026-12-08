/* eslint-disable @typescript-eslint/naming-convention -- de JSON-velden van de server-API (B03-021/B03-024) zijn snake_case */
/**
 * Jelly Leon: aanroepen naar de module Watch Together van de serverplugin (bouwplan B03 §F1.5: E1, E10 en de
 * diagnose). Alles loopt via de bestaande `ApiClient` van de webclient (sessieheader, bestaande foutsignalen).
 * Een status >= 400 komt als afgewezen belofte met de `Response` (zie `httpStatus`).
 */
import type { ApiClient } from 'jellyfin-apiclient';

import { httpStatus, uuid4, withTimeout } from 'jelly-leon/recommendations/api';

export { httpStatus, uuid4 };

const BASE = 'media/v1/watch';

/** Time-out voor de capabilities en de diagnose. */
export const WT_TIMEOUT_MS = 5000;

export interface WatchFeatures {
    telemetry?: boolean;
    sync_seed?: boolean;
}

export interface WatchCapabilities {
    decorator_active?: boolean;
    features?: WatchFeatures;
}

/** Wat de webplugin met de module moet doen; afgeleid uit de capabilities (zie {@link classifyCapabilities}). */
export type ModuleState =
    /** 200: module aan; `features` zegt welke functies werken. */
    | { kind: 'on', capabilities: WatchCapabilities }
    /** 404 of 501: module uit of plugin ontbreekt; gedrag als upstream (gezaaide waarden terug). */
    | { kind: 'off' }
    /** Alles anders (401, 5xx, netwerk, time-out): onbekend; niets veranderen. */
    | { kind: 'unknown' };

export async function getCapabilities(apiClient: ApiClient): Promise<ModuleState> {
    try {
        const capabilities = await withTimeout(apiClient.fetch({
            type: 'GET',
            url: apiClient.getUrl(`${BASE}/capabilities`),
            dataType: 'json'
        }) as Promise<WatchCapabilities>, WT_TIMEOUT_MS);
        return capabilities && typeof capabilities === 'object' ? { kind: 'on', capabilities } : { kind: 'unknown' };
    } catch (error) {
        const status = httpStatus(error);
        return status === 404 || status === 501 ? { kind: 'off' } : { kind: 'unknown' };
    }
}

export type SeedLabel = 'wt-1' | 'user' | 'none';
export type PlayerLabel = 'htmlvideoplayer' | 'htmlaudioplayer' | 'mpv' | 'onbekend';

/** E10: één geaggregeerd venster; alleen aantallen en tijden, geen namen. */
export interface TelemetryWindow {
    group_id: string;
    window_id: string;
    window_started_at: string;
    window_s: number;
    samples: number;
    drift_ms: { p50: number, p95: number, max: number };
    corrections: { speed: number, skip: number };
    buffer_events: number;
    player: PlayerLabel;
    settings_seed: SeedLabel;
}

/** E10: de Idempotency-Key is de `window_id` (eis van de server). */
export function postTelemetry(apiClient: ApiClient, window: TelemetryWindow): Promise<unknown> {
    return apiClient.fetch({
        type: 'POST',
        url: apiClient.getUrl(`${BASE}/telemetry`),
        data: JSON.stringify(window),
        contentType: 'application/json',
        headers: { 'Idempotency-Key': window.window_id }
    });
}

export interface DiagnosticsParticipant {
    display_name?: string;
    is_self?: boolean;
    network?: string;
    ping_ms?: number | null;
    drift_ms?: { p95?: number } | number | null;
    play_method?: string;
}

export interface Diagnostics {
    participants?: DiagnosticsParticipant[];
}

export function getDiagnostics(apiClient: ApiClient, groupId: string): Promise<Diagnostics> {
    return withTimeout(apiClient.fetch({
        type: 'GET',
        url: apiClient.getUrl(`${BASE}/groups/${encodeURIComponent(groupId)}/diagnostics`),
        dataType: 'json'
    }) as Promise<Diagnostics>, WT_TIMEOUT_MS);
}

/** E19: het capaciteitsadvies voor de start van een groep (B03-025); alleen een advies, de server weigert niets. */
export interface Admission {
    participants?: number;
    prediction?: { direct_play?: number, transcode?: number, unknown?: number };
    capacity?: { free_live_slots?: number | null, status?: string };
    advice_nl?: string;
    mode?: string;
    blocked?: boolean;
}

export function getAdmission(apiClient: ApiClient, groupId: string, itemId?: string): Promise<Admission> {
    const query = itemId ? `?item_id=${encodeURIComponent(itemId)}` : '';
    return withTimeout(apiClient.fetch({
        type: 'GET',
        url: apiClient.getUrl(`${BASE}/groups/${encodeURIComponent(groupId)}/admission${query}`),
        dataType: 'json'
    }) as Promise<Admission>, WT_TIMEOUT_MS);
}
/* eslint-enable @typescript-eslint/naming-convention */
