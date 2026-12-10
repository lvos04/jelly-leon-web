/* eslint-disable @typescript-eslint/naming-convention -- JSON-velden en headers van de server-API (snake_case) */
/**
 * Jelly Leon: aanroepen van de dialoog "Ondertitels (Jelly Leon)" (W2) en de correctie-editor (W3) naar module
 * Subtitles van de serverplugin (bouwplan B03 F3.5.2, routes 1 tot en met 10; `jelly-leon` OpenAPI).
 *
 * Alles via de bestaande `ApiClient` (sessieheader; bij 401 het upstream-signaal). Een verzoek bevat alleen ID's, nooit
 * een titel of pad. Een fout komt terug als {@link SubApiError}: een gewoon object (geen subklasse van `Error`, die
 * verliest in de ES5-build haar prototype) met status, code, reden, Retry-After en de huidige ETag bij 412.
 */
import type { ApiClient } from 'jellyfin-apiclient';

import { httpStatus, uuid4 } from 'jelly-leon/recommendations/api';

const BASE = 'media/v1/subtitles';
/** Paginagrootte van de editor: nooit alle cues in één verzoek (route 6 staat tot 500 toe). */
export const CUE_PAGE_LIMIT = 50;

export interface SubTrack {
    track_key?: string;
    stream_index?: number | null;
    kind?: string;
    language?: string;
    origin?: string;
    flags?: string[];
    source_score?: number | null;
    sync_verdict?: string;
}

export interface SubTranslationSummary {
    translation_id: string;
    status: string;
    source_language?: string;
    revision?: number;
    quality_score?: number | null;
    published_track_key?: string | null;
    etag: string;
}

export interface SubItemStatus {
    item_id: string;
    nl_status: string;
    reason_nl: string;
    wait_until?: string | null;
    tracks: SubTrack[];
    translations: SubTranslationSummary[];
    engine?: string;
    permissions: { can_request: boolean, can_edit: boolean };
}

export interface SubJob {
    job_id: string;
    status: string;
    position?: number;
}

export interface SubJobState {
    job_id: string;
    status: string;
    phase?: string;
    progress?: number;
    result?: { translation_id?: string | null, status?: string | null };
    error?: { code?: string } | null;
}

export interface SubCue {
    cue_id: string;
    start_ms: number;
    end_ms: number;
    source_text: string | null;
    text: string;
    cps: number | null;
    lines: number;
    flags: string[];
    from_memory: boolean;
}

export interface SubCuePage {
    revision: number;
    items: SubCue[];
    next_cursor: string | null;
    etag: string;
}

export interface SubTranslation {
    translation_id: string;
    status: string;
    revision: number;
    quality_score?: number | null;
    etag: string;
    qc?: { score?: number, blockers?: string[] } | null;
}

export interface SubTerm {
    source: string;
    target: string | null;
    mode: string;
    case_sensitive: boolean;
}

export interface SubGlossary {
    scope: string;
    scope_id: string;
    terms: SubTerm[];
    suggestions: { source: string, target: string | null, mode: string, count: number }[];
    revision: number;
    etag: string;
}

export interface SubApiError {
    jlSubError: true;
    status: number;
    code: string;
    /** `details.reason` of de eerste `details.fouten[].code`. */
    reason: string;
    retryAfterS?: number;
}

export function isSubApiError(value: unknown): value is SubApiError {
    return !!value && typeof value === 'object' && (value as { jlSubError?: unknown }).jlSubError === true;
}

const SAFE = /^[\w.:-]{1,80}$/;

/** Maakt van een afgewezen ApiClient-aanroep een {@link SubApiError}; leest alleen korte, veilige woorden. */
export async function toSubError(error: unknown): Promise<SubApiError> {
    const status = httpStatus(error) ?? 0;
    const result: SubApiError = { jlSubError: true, status, code: '', reason: '' };
    try {
        const header = (error as Response).headers?.get?.('Retry-After');
        const seconds = header ? Number(header) : NaN;
        if (Number.isFinite(seconds) && seconds >= 0) result.retryAfterS = Math.min(Math.ceil(seconds), 3600);
    } catch {
        // Geen headers: geen Retry-After.
    }
    try {
        const body = await (error as Response).json() as { code?: unknown, details?: { reason?: unknown, fouten?: { code?: unknown }[] } };
        if (typeof body?.code === 'string' && SAFE.test(body.code)) result.code = body.code;
        const reason = body?.details?.reason ?? (Array.isArray(body?.details?.fouten) ? body.details.fouten[0]?.code : undefined);
        if (typeof reason === 'string' && SAFE.test(reason)) result.reason = reason;
    } catch {
        // Geen JSON: alleen de status telt.
    }
    return result;
}

function invalidResponse(): SubApiError {
    return { jlSubError: true, status: 0, code: 'invalid_response', reason: '' };
}

async function call<T>(apiClient: ApiClient, options: Record<string, unknown>): Promise<{ body: T, etag: string | null }> {
    let response: Response;
    try {
        response = await apiClient.fetch({ ...options, url: apiClient.getUrl(options.url as string) }) as Response;
    } catch (error) {
        throw await toSubError(error);
    }
    let body: T;
    try {
        body = await response.json() as T;
    } catch {
        throw invalidResponse();
    }
    let etag: string | null = null;
    try {
        etag = response.headers?.get?.('ETag') ?? null;
    } catch {
        etag = null;
    }
    return { body, etag };
}

function id(value: string): string {
    return encodeURIComponent(value);
}

function json(type: string, url: string, data: unknown, headers: Record<string, string>): Record<string, unknown> {
    return { type, url, data: JSON.stringify(data), contentType: 'application/json', headers };
}

/** Route 1: status van één item. Een kind en een stock-server krijgen 404. */
export async function getItemStatus(apiClient: ApiClient, itemId: string): Promise<SubItemStatus> {
    return (await call<SubItemStatus>(apiClient, { type: 'GET', url: `${BASE}/items/${id(itemId)}` })).body;
}

/** Route 2: een taak aanvragen (alleen ondertitelbeheer). */
export async function requestJob(apiClient: ApiClient, itemId: string, mode: 'translate' | 'sync_copy', key = uuid4()): Promise<SubJob> {
    return (await call<SubJob>(apiClient, json('POST', `${BASE}/items/${id(itemId)}/jobs`,
        { mode, target_language: 'nl' }, { 'Idempotency-Key': key }))).body;
}

/** Route 3: stand van een taak. */
export async function getJob(apiClient: ApiClient, jobId: string): Promise<SubJobState> {
    return (await call<SubJobState>(apiClient, { type: 'GET', url: `${BASE}/jobs/${id(jobId)}` })).body;
}

/** Route 8: beoordelen (approve publiceert direct), met `If-Match` en `Idempotency-Key`. */
export async function review(
    apiClient: ApiClient,
    translationId: string,
    etag: string,
    decision: 'approve' | 'reject' | 'hide' | 'restore',
    revision?: number,
    key = uuid4()
): Promise<SubTranslation> {
    const data: Record<string, unknown> = { decision };
    if (revision) data.revision = revision;
    return (await call<SubTranslation>(apiClient, json('POST', `${BASE}/translations/${id(translationId)}/review`, data,
        { 'Idempotency-Key': key, 'If-Match': etag }))).body;
}

/** Route 9: "Klopt deze vertaling?" goed of slecht. */
export async function sendFeedback(apiClient: ApiClient, translationId: string, rating: 'goed' | 'slecht', key: string): Promise<unknown> {
    return (await call<unknown>(apiClient, json('POST', `${BASE}/translations/${id(translationId)}/feedback`, { rating },
        { 'Idempotency-Key': key }))).body;
}

/** Route 6: één pagina cues (`cursor` + `limit`). */
export async function getCues(apiClient: ApiClient, translationId: string, cursor: string | null, limit = CUE_PAGE_LIMIT): Promise<SubCuePage> {
    const query = cursor ? `?cursor=${id(cursor)}&limit=${limit}` : `?limit=${limit}`;
    const { body, etag } = await call<SubCuePage>(apiClient, { type: 'GET', url: `${BASE}/translations/${id(translationId)}/cues${query}` });
    if (etag && !body.etag) body.etag = etag;
    return body;
}

export interface CueChange {
    cue_id: string;
    text: string;
}

/** Route 7: alleen de gewijzigde cues als nieuwe revisie, met `If-Match` en `Idempotency-Key`. */
export async function patchCues(
    apiClient: ApiClient,
    translationId: string,
    etag: string,
    revision: number,
    changes: CueChange[],
    offsetMs: number,
    key: string
): Promise<SubTranslation> {
    const data: Record<string, unknown> = { revision, changes };
    if (offsetMs) data.global_offset_ms = offsetMs;
    return (await call<SubTranslation>(apiClient, json('PATCH', `${BASE}/translations/${id(translationId)}/cues`, data,
        { 'Idempotency-Key': key, 'If-Match': etag }))).body;
}

/** Route 10: woordenlijst lezen. */
export async function getGlossary(apiClient: ApiClient, scope: string, scopeId: string): Promise<SubGlossary> {
    const { body, etag } = await call<SubGlossary>(apiClient, { type: 'GET', url: `${BASE}/glossary/${id(scope)}/${id(scopeId)}` });
    if (etag && !body.etag) body.etag = etag;
    return body;
}

/** Route 10: woordenlijst vervangen (alleen na uitdrukkelijke bevestiging in de editor). */
export async function putGlossary(apiClient: ApiClient, glossary: SubGlossary, terms: SubTerm[], key: string): Promise<SubGlossary> {
    return (await call<SubGlossary>(apiClient, json('PUT', `${BASE}/glossary/${id(glossary.scope)}/${id(glossary.scope_id)}`,
        { terms }, { 'Idempotency-Key': key, 'If-Match': glossary.etag }))).body;
}
/* eslint-enable @typescript-eslint/naming-convention */
