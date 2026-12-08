/* eslint-disable @typescript-eslint/naming-convention -- JSON-velden van module LiveTv (S-G4-53) zijn snake_case */
/** Jelly Leon: aanroepen van `/media/v1/livetv/...` (B03-012). Elke fout of afwijkend antwoord geeft `null`: het scherm blijft stock. */
import type { ApiClient } from 'jellyfin-apiclient';

import { uuid4, withTimeout } from 'jelly-leon/recommendations/api';

export const LIVETV_TIMEOUT_MS = 4000;

export interface Opname {
    id: string;
    title: string;
    channel_id: string;
    tuner_id: string | null; // null bij upstream-timers
    start: string;
    end: string;
    transcode: boolean;
    status: string;
    source?: 'plugin' | 'upstream_timer';
}

export interface Overlap {
    overlap: boolean;
    conflicts: Opname[];
    constraints: { code: string, tuner_id: string, max: number }[];
}

export interface Status {
    recordings: Record<string, number>;
    recording_path_configured: boolean;
    tuners: number;
    gpu_lane_slots: number;
}

export interface OverlapVerzoek {
    title: string;
    channel_id: string;
    tuner_id: string;
    start: string;
    end: string;
    exclude_timer_id?: string;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

async function call(apiClient: ApiClient, type: 'GET' | 'POST', path: string, body?: unknown): Promise<unknown> {
    try {
        const options: Record<string, unknown> = { type, url: apiClient.getUrl(path), dataType: 'json' };
        if (body !== undefined) {
            options.data = JSON.stringify(body);
            options.contentType = 'application/json';
            options.headers = { 'Idempotency-Key': uuid4() };
        }
        const result = await withTimeout(apiClient.fetch(options as never) as Promise<unknown>, LIVETV_TIMEOUT_MS);
        // `fetch` met dataType json geeft de JSON zelf; een Response-achtig antwoord lezen we met json().
        const maybe = result as { json?: () => Promise<unknown> };
        return typeof maybe?.json === 'function' ? await maybe.json() : result;
    } catch {
        return null; // 404 (module uit of stock), 403, 5xx, time-out, netwerk
    }
}

export async function getStatus(apiClient: ApiClient): Promise<Status | null> {
    const b = await call(apiClient, 'GET', 'media/v1/livetv/status');
    return isObject(b) && isObject(b.recordings) ? b as unknown as Status : null;
}

export async function getRecordings(apiClient: ApiClient): Promise<Opname[] | null> {
    const b = await call(apiClient, 'GET', 'media/v1/livetv/recordings?limit=50');
    return isObject(b) && Array.isArray(b.items) ? b.items as Opname[] : null;
}

/** Tuner-id's uit de beheerinstellingen; `null` bij 403/404/fout. */
export async function getTunerIds(apiClient: ApiClient): Promise<string[] | null> {
    const b = await call(apiClient, 'GET', 'media/v1/livetv/settings');
    if (!isObject(b) || !Array.isArray(b.tuners)) return null;
    return b.tuners.map(t => (isObject(t) ? t.id : undefined)).filter((id): id is string => typeof id === 'string');
}

export async function checkOverlap(apiClient: ApiClient, verzoek: OverlapVerzoek): Promise<Overlap | null> {
    const b = await call(apiClient, 'POST', 'media/v1/livetv/overlap-check', verzoek);
    return isObject(b) && typeof b.overlap === 'boolean' && Array.isArray(b.conflicts) && Array.isArray(b.constraints) ?
        b as unknown as Overlap : null;
}
/* eslint-enable @typescript-eslint/naming-convention */
