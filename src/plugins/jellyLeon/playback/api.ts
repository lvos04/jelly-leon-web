/* eslint-disable @typescript-eslint/naming-convention -- de JSON-velden van de server-API (F5.5.2) zijn snake_case */
/**
 * Jelly Leon: aanroepen naar module Devices van de serverplugin (bouwplan B03 §F5.5.2): E3 uitkomst melden, E4 "Dit
 * klopt niet" en E5 de uitleg per sessie. Alles via de bestaande `ApiClient` (sessieheader); een status >= 400 komt als
 * afgewezen belofte met de `Response` (zie `httpStatus`).
 */
import type { ApiClient } from 'jellyfin-apiclient';

import { httpStatus, RecTimeoutError, uuid4, withTimeout } from 'jelly-leon/recommendations/api';

export { httpStatus };

/** Time-out voor E5: daarna blijft Playback Info zoals upstream en toont de OSD "Kwaliteit onbekend". */
export const EXPLAIN_TIMEOUT_MS = 3000;

export type PlayMethod = 'DirectPlay' | 'DirectStream' | 'Transcode';

/** E3 (`Outcome`): alleen ID's die de server zelf uitgaf, tijden en de methode; nooit een titel of pad. */
export interface Outcome {
    play_session_id: string;
    item_id: string;
    media_source_id?: string;
    method: PlayMethod;
    outcome: 'ok' | 'stall' | 'decode_error' | 'network_error' | 'unsupported' | 'user_abort';
    first_frame_ms?: number;
    stall_ms?: number;
    fallback_from?: 'DirectPlay' | 'DirectStream';
    /** S-G4-41: de combinatie van een bevestigingsproef (alleen codecnamen, bereik en getallen; nooit een titel). */
    combination?: Record<string, string | number>;
}

export interface Explain {
    play_session_id?: string;
    method?: string;
    role?: string;
    reasons?: string[];
    reasons_nl?: string[];
    applied_rules?: string[];
    rules_nl?: string[];
    outcome?: string;
    fallback_from?: string | null;
    combination?: Record<string, unknown> | null;
    hardware?: { acceleration?: string, lane_role?: string, node_id?: string | null, work_class?: string | null, routing?: string };
    audio?: { action?: string, channels_from?: number | null, channels_to?: number | null };
    subtitle?: { delivery?: string | null, burn_in_reason?: string | null };
    bandwidth?: { max_streaming_bitrate?: number | null, bitrate_test_kbps?: number | null };
    quality_label?: { code?: string, text_nl?: string, reasons?: string[] } | null;
    feedback_requested?: boolean;
}

export type ExplainResult =
    | { kind: 'ok', explain: Explain }
    /** 404 (sessie onbekend, module uit of stock-server) en 501: niets tonen, upstream ongewijzigd. */
    | { kind: 'absent', status: number }
    /** Time-out: niets in Playback Info; in de OSD "Kwaliteit onbekend". */
    | { kind: 'timeout' }
    /** 401/403/5xx/netwerk of een ongeldig antwoord: een melding met `trace_id` als de server die gaf. */
    | { kind: 'error', status?: number, traceId?: string };

async function traceIdOf(error: unknown): Promise<string | undefined> {
    try {
        const body = await (error as Response).json() as { trace_id?: unknown };
        return typeof body?.trace_id === 'string' && /^[\w.:-]{1,80}$/.test(body.trace_id) ? body.trace_id : undefined;
    } catch {
        return undefined;
    }
}

/** E5: `GET /media/v1/playback/sessions/{playSessionId}/explain`. Wordt nooit afgewezen. */
export async function fetchExplain(apiClient: ApiClient, playSessionId: string, timeoutMs = EXPLAIN_TIMEOUT_MS): Promise<ExplainResult> {
    try {
        const explain = await withTimeout(apiClient.fetch({
            type: 'GET',
            url: apiClient.getUrl(`media/v1/playback/sessions/${encodeURIComponent(playSessionId)}/explain`),
            dataType: 'json'
        }) as Promise<Explain>, timeoutMs);
        return explain && typeof explain === 'object' && !Array.isArray(explain) ? { kind: 'ok', explain } : { kind: 'error' };
    } catch (error) {
        const status = httpStatus(error);
        if (status === 404 || status === 501) return { kind: 'absent', status };
        if (error instanceof RecTimeoutError) return { kind: 'timeout' };
        return { kind: 'error', status, traceId: status ? await traceIdOf(error) : undefined };
    }
}

/** E3: `POST /media/v1/playback/outcomes` met een eigen Idempotency-Key. Geeft de HTTP-status, of 0 bij een netwerkfout. */
export async function postOutcome(apiClient: ApiClient, outcome: Outcome): Promise<number> {
    try {
        await apiClient.fetch({
            type: 'POST',
            url: apiClient.getUrl('media/v1/playback/outcomes'),
            data: JSON.stringify(outcome),
            contentType: 'application/json',
            headers: { 'Idempotency-Key': uuid4() }
        });
        return 202;
    } catch (error) {
        return httpStatus(error) ?? 0;
    }
}

/**
 * E4: `POST /media/v1/playback/feedback` ("Dit klopt niet"). Stuurt alleen de PlaySessionId die de server zelf
 * uitgaf, het aspect en het oordeel: geen titel, bestandsnaam, pad of vrije tekst.
 */
export async function postFeedback(apiClient: ApiClient, playSessionId: string): Promise<number> {
    try {
        await apiClient.fetch({
            type: 'POST',
            url: apiClient.getUrl('media/v1/playback/feedback'),
            data: JSON.stringify({ play_session_id: playSessionId, aspect: 'picture', verdict: 'problem' }),
            contentType: 'application/json',
            headers: { 'Idempotency-Key': uuid4() }
        });
        return 202;
    } catch (error) {
        return httpStatus(error) ?? 0;
    }
}
/* eslint-enable @typescript-eslint/naming-convention */
