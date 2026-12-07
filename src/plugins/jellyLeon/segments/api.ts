/* eslint-disable @typescript-eslint/naming-convention -- de JSON-velden van de server-API (F6.5.4) zijn snake_case */
/**
 * Jelly Leon: aanroepen naar module Segments (bouwplan B03 §F6.5.4: routes 1 tot en met 6 en 17). Alles via de
 * bestaande `ApiClient`; een status >= 400 komt als afgewezen belofte met de `Response` (zie `httpStatus`).
 * Geen enkele functie wordt afgewezen: elke geeft een uitkomst met status en, als de server die gaf, de `trace_id`.
 */
import type { ApiClient } from 'jellyfin-apiclient';

import { httpStatus, uuid4, withTimeout } from 'jelly-leon/recommendations/api';

export const SEG_TIMEOUT_MS = 5000;
const BASE = 'media/v1/segments';

export interface SegmentDto {
    id: string;
    type: string;
    start_ticks: number;
    end_ticks: number;
    start_s: number;
    end_s: number;
    source: string;
    confidence: number;
    status: string;
}

export interface SegmentView {
    item_id: string;
    duration_s?: number;
    view: 'published' | 'candidate';
    publication: string;
    segments: SegmentDto[];
    protected: Array<{ start_ticks: number, end_ticks: number }>;
    etag: string;
}

export type Outcome<T> =
    | { kind: 'ok', value: T }
    /** 404 of 501: module uit of stock-server. */
    | { kind: 'absent' }
    | { kind: 'error', status?: number, code?: string, reason?: string, traceId?: string };

async function failure(error: unknown): Promise<{ kind: 'error', status?: number, code?: string, reason?: string, traceId?: string }> {
    const status = httpStatus(error);
    if (!status) return { kind: 'error' };
    try {
        const body = await (error as Response).json() as { code?: unknown, trace_id?: unknown, details?: { reason?: unknown } };
        return {
            kind: 'error',
            status,
            code: typeof body?.code === 'string' ? body.code : undefined,
            reason: typeof body?.details?.reason === 'string' ? body.details.reason : undefined,
            traceId: typeof body?.trace_id === 'string' && /^[\w.:-]{1,80}$/.test(body.trace_id) ? body.trace_id : undefined
        };
    } catch {
        return { kind: 'error', status };
    }
}

async function call<T>(apiClient: ApiClient, options: Record<string, unknown>): Promise<Outcome<T>> {
    try {
        const value = await withTimeout(apiClient.fetch({ dataType: 'json', ...options } as never) as Promise<T>, SEG_TIMEOUT_MS);
        if (!value || typeof value !== 'object') return { kind: 'error' };
        return { kind: 'ok', value };
    } catch (error) {
        const status = httpStatus(error);
        if (status === 404 || status === 501) return { kind: 'absent' };
        return failure(error);
    }
}

function write(apiClient: ApiClient, type: 'POST' | 'PUT', path: string, body: unknown, etag?: string) {
    const headers: Record<string, string> = { 'Idempotency-Key': uuid4() };
    if (etag !== undefined) headers['If-Match'] = etag;
    return call<Record<string, unknown>>(apiClient, {
        type, url: apiClient.getUrl(path), data: JSON.stringify(body), contentType: 'application/json', headers
    });
}

/** Route 1: de gepubliceerde set, of met `candidate` de kandidaatset (alleen editors; anders 403 `not_editor`). */
export function getSegments(apiClient: ApiClient, itemId: string, view: 'published' | 'candidate'): Promise<Outcome<SegmentView>> {
    return call<SegmentView>(apiClient, { type: 'GET', url: apiClient.getUrl(`${BASE}/${encodeURIComponent(itemId)}?view=${view}`) });
}

export interface Correction {
    op: string;
    segment_id?: string;
    type?: string;
    start_s?: number;
    end_s?: number;
    protected_kind?: 'post_credit';
}

export interface CorrectionResult {
    correction_id: string;
    etag: string;
    segments: SegmentView;
}

/** Route 2: één correctie, met `If-Match` (ETag van de kandidaatweergave). */
export function postCorrection(apiClient: ApiClient, itemId: string, correction: Correction, etag: string) {
    return write(apiClient, 'POST', `${BASE}/${encodeURIComponent(itemId)}/corrections`, correction, etag) as Promise<Outcome<CorrectionResult>>;
}

/** Route 3: een correctie ongedaan maken, met `If-Match`. */
export function postUndo(apiClient: ApiClient, itemId: string, correctionId: string, etag: string) {
    return write(apiClient, 'POST', `${BASE}/${encodeURIComponent(itemId)}/corrections/${encodeURIComponent(correctionId)}/undo`, undefined, etag) as Promise<Outcome<CorrectionResult>>;
}

/** Route 5: "Klopt niet"; de server weigert een kinderprofiel (403 `kid_profile`) en begrenst per dag (429). */
export function postReport(apiClient: ApiClient, itemId: string, kind: string, positionS: number) {
    return write(apiClient, 'POST', `${BASE}/${encodeURIComponent(itemId)}/reports`, { kind, position_s: positionS });
}

export interface Preferences {
    actions: Record<string, string>;
    etag: string;
}

/** Route 17 (PUT): alle typen in één keer, met `If-Match` van de laatst gelezen voorkeur. */
export function putPreferences(apiClient: ApiClient, actions: Record<string, string>, etag: string) {
    return write(apiClient, 'PUT', `${BASE}/preferences/me`, { actions }, etag) as Promise<Outcome<Preferences>>;
}

/** Kinderprofiel? Zoals "Dit apparaat": E6 laat `stats` weg voor een kind; elke twijfel telt als kind (fail-closed). */
export async function isKidProfile(apiClient: ApiClient): Promise<boolean> {
    const result = await call<{ stats?: unknown }>(apiClient, { type: 'GET', url: apiClient.getUrl('media/v1/devices/self') });
    return !(result.kind === 'ok' && result.value.stats && typeof result.value.stats === 'object');
}
/* eslint-enable @typescript-eslint/naming-convention */
