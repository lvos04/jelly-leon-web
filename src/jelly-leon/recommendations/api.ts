/* eslint-disable @typescript-eslint/naming-convention -- de JSON-velden van de server-API (B03-035) zijn snake_case */
/**
 * Jelly Leon: aanroepen naar de module Recommendations van de serverplugin (B03-035, bouwplan B03 §F2.5.3).
 *
 * Alles loopt via de bestaande `ApiClient` van de webclient: die zet de sessieheader en geeft bij 401 het
 * bestaande Jellyfin-signaal (terug naar inloggen). Een status >= 400 komt als afgewezen belofte met de `Response`.
 */
import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';
import type { ApiClient } from 'jellyfin-apiclient';

/** Time-out voor het laden van de rij (tabel W-1, toestand "laden"). */
export const REC_TIMEOUT_MS = 3000;

const BASE = 'media/v1/recommendations';

export type FeedbackKind = 'not_interested' | 'more_like_this' | 'less_like_this';
export type FeedbackScope = 'item' | 'series' | 'collection';

export interface RecReason {
    code: string;
    text_nl: string;
}

export interface RecItem {
    item_id: string;
    item_type: string;
    reasons?: RecReason[];
}

export interface RecRow {
    row_id: string;
    kind: string;
    title_nl: string;
    items: RecItem[];
}

export interface RecHome {
    user_state: string;
    rows: RecRow[];
}

/** De eigen instellingen; velden die de server (nog) niet levert, ontbreken en krijgen de standaardwaarde. */
export interface RecSettings {
    enabled?: boolean;
    home_row_position?: string;
    include_types?: string[];
    anime_mode?: string;
    history_paused?: boolean;
    household_share_mine?: boolean;
    household_use_others?: boolean;
    show_reasons?: boolean;
    exploration_level?: number | null;
    evaluation_opt_out?: boolean;
    locked_fields?: string[];
}

export interface RecWhy {
    reasons: RecReason[];
    excluded?: boolean;
}

export interface RecCandidates {
    genres: { name_nl: string, count: number }[];
    items: { item_id: string, item_type: string }[];
}

export interface RecFeedbackEntry {
    feedback_id: string;
    item_id: string;
    kind: FeedbackKind;
    scope: string;
}

export interface RecFeedback {
    feedback_id: string;
}

export class RecTimeoutError extends Error {
    constructor() {
        super('time-out');
        this.name = 'RecTimeoutError';
    }
}

/** Wijst af met {@link RecTimeoutError} als `promise` niet binnen `ms` afrondt. */
export function withTimeout<T>(promise: Promise<T>, ms = REC_TIMEOUT_MS): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => reject(new RecTimeoutError()), ms);
        promise.then(value => {
            clearTimeout(timer);
            resolve(value);
        }, (error: unknown) => {
            clearTimeout(timer);
            // De afwijzing blijft ongewijzigd: de ApiClient wijst af met de Response (status), zie httpStatus.
            reject(error as Error);
        });
    });
}

/** De HTTP-status van een afgewezen aanroep, of `undefined` (netwerkfout, time-out, programmafout). */
export function httpStatus(error: unknown): number | undefined {
    try {
        const status = (error as { status?: unknown } | null)?.status;
        return typeof status === 'number' ? status : undefined;
    } catch {
        return undefined;
    }
}

/**
 * UUID v4 voor de Idempotency-Key. `crypto.randomUUID` ontbreekt buiten een beveiligde context (http in het LAN);
 * `getRandomValues` werkt daar wel. Zonder Web Crypto (zeer oude tv-browser) volstaat Math.random: de sleutel hoeft
 * alleen uniek te zijn per verzoek, niet geheim.
 */
export function uuid4(): string {
    const bytes = new Uint8Array(16);
    const webCrypto = (window as { crypto?: Crypto }).crypto;
    if (webCrypto?.getRandomValues) {
        webCrypto.getRandomValues(bytes);
    } else {
        // eslint-disable-next-line sonarjs/pseudo-random -- alleen uniekheid nodig, zie hierboven
        for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function getHome(apiClient: ApiClient, limit = 20): Promise<RecHome> {
    return apiClient.fetch({
        type: 'GET',
        url: apiClient.getUrl(`${BASE}/home`, { limit }),
        dataType: 'json'
    }) as Promise<RecHome>;
}

/** Leest de eigen instellingen met hun ETag (nodig voor `If-Match` bij een wijziging). */
export async function getSettings(apiClient: ApiClient): Promise<{ etag: string | null, settings: RecSettings }> {
    const response = await apiClient.fetch({ type: 'GET', url: apiClient.getUrl(`${BASE}/settings/me`) }) as Response;
    return { etag: response.headers.get('ETag'), settings: await response.json() as RecSettings };
}

export function postFeedback(
    apiClient: ApiClient,
    itemId: string,
    kind: FeedbackKind,
    scope: FeedbackScope = 'item'
): Promise<RecFeedback> {
    return apiClient.fetch({
        type: 'POST',
        url: apiClient.getUrl(`${BASE}/feedback`),
        data: JSON.stringify({ item_id: itemId, kind, scope }),
        contentType: 'application/json',
        dataType: 'json',
        headers: { 'Idempotency-Key': uuid4() }
    }) as Promise<RecFeedback>;
}

export function deleteFeedback(apiClient: ApiClient, feedbackId: string): Promise<unknown> {
    return apiClient.fetch({
        type: 'DELETE',
        url: apiClient.getUrl(`${BASE}/feedback/${encodeURIComponent(feedbackId)}`),
        headers: { 'Idempotency-Key': uuid4() }
    });
}

/** Zet "Geschiedenis pauzeren" uit (knop "Hervatten"); `If-Match` met de ETag van een verse GET. */
export async function resumeHistory(apiClient: ApiClient): Promise<unknown> {
    const { etag } = await getSettings(apiClient);
    return apiClient.fetch({
        type: 'PUT',
        url: apiClient.getUrl(`${BASE}/settings/me`),
        data: JSON.stringify({ history_paused: false }),
        contentType: 'application/json',
        headers: { 'Idempotency-Key': uuid4(), 'If-Match': etag ?? '' }
    });
}

/** Sleutel voor een item-ID: Jellyfin geeft 32 hex zonder streepjes, de server-API een UUID met streepjes. */
export function idKey(id: string): string {
    return id.replace(/-/g, '').toLowerCase();
}

/** Haalt de kaarten bij `ids` op; Jellyfin past de toegang opnieuw toe (dubbel slot, §F2.5.3), wat ontbreekt valt weg. */
export async function loadItems(apiClient: ApiClient, userId: string, ids: string[]): Promise<Map<string, BaseItemDto>> {
    const byId = new Map<string, BaseItemDto>();
    if (!ids.length) return byId;
    const result = await apiClient.getItems(userId, {
        Ids: ids.join(','),
        Fields: 'PrimaryImageAspectRatio',
        EnableTotalRecordCount: false
    });
    for (const item of result.Items ?? []) {
        if (item.Id) byId.set(idKey(item.Id), item); // zoek op met idKey(id)
    }
    return byId;
}

export function getWhy(apiClient: ApiClient, itemId: string): Promise<RecWhy> {
    return apiClient.fetch({
        type: 'GET',
        url: apiClient.getUrl(`${BASE}/items/${encodeURIComponent(itemId)}/why`),
        dataType: 'json'
    }) as Promise<RecWhy>;
}

export function getCandidates(apiClient: ApiClient, limit = 24): Promise<RecCandidates> {
    return apiClient.fetch({
        type: 'GET',
        url: apiClient.getUrl(`${BASE}/onboarding/candidates`, { limit }),
        dataType: 'json'
    }) as Promise<RecCandidates>;
}

/** Slaat de koude-startkeuzes op; `skipped` zonder keuzes is "Overslaan". */
export function putOnboarding(apiClient: ApiClient, body: { genres?: string[], liked_item_ids?: string[], skipped: boolean }): Promise<unknown> {
    return apiClient.fetch({
        type: 'PUT',
        url: apiClient.getUrl(`${BASE}/onboarding/me`),
        data: JSON.stringify(body),
        contentType: 'application/json',
        headers: { 'Idempotency-Key': uuid4() }
    });
}

/** Schrijft alleen de gewijzigde velden, met `If-Match`: een 412 (elders gewijzigd) wordt nooit stil overschreven. */
export function putSettings(apiClient: ApiClient, patch: RecSettings, etag: string | null): Promise<unknown> {
    return apiClient.fetch({
        type: 'PUT',
        url: apiClient.getUrl(`${BASE}/settings/me`),
        data: JSON.stringify(patch),
        contentType: 'application/json',
        headers: { 'Idempotency-Key': uuid4(), 'If-Match': etag ?? '' }
    });
}

export async function getFeedbackList(apiClient: ApiClient, cursor?: string): Promise<{ items: RecFeedbackEntry[], next_cursor: string | null }> {
    const params: Record<string, string | number> = { limit: 50 };
    if (cursor) params.cursor = cursor;
    return await apiClient.fetch({
        type: 'GET',
        url: apiClient.getUrl(`${BASE}/feedback`, params),
        dataType: 'json'
    }) as { items: RecFeedbackEntry[], next_cursor: string | null };
}

/** Wist alleen de eigen aanbevelingsgegevens; zonder exact "WIS" gaat er geen verzoek de deur uit. */
export function forgetMyData(apiClient: ApiClient, confirm: string): Promise<unknown> {
    if (confirm !== 'WIS') return Promise.reject(new Error('bevestiging ontbreekt'));
    return apiClient.fetch({
        type: 'POST',
        url: apiClient.getUrl(`${BASE}/me/forget`),
        data: JSON.stringify({ confirm }),
        contentType: 'application/json',
        headers: { 'Idempotency-Key': uuid4() }
    });
}
/* eslint-enable @typescript-eslint/naming-convention */
