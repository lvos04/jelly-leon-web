import type { AdviceResponse, ApiClientLike, ClientRole, ProbeReport } from './types';

export const ADVICE_TIMEOUT_MS = 1500;
export const MAX_PROBE_BYTES = 65536;

export type AdviceFetchResult =
    | { kind: 'ok', advice: AdviceResponse, etag: string | null }
    | { kind: 'not_modified', etag: string | null }
    | { kind: 'unavailable' };

/**
 * UUID v4 voor de `Idempotency-Key`-header. `crypto.randomUUID` ontbreekt in onbeveiligde LAN-contexten;
 * `getRandomValues` werkt daar wel en oude browsers vallen terug op Math.random (alleen uniekheid nodig).
 */
export function uuid4(): string {
    const bytes = new Uint8Array(16);
    const webCrypto = typeof window !== 'undefined' ? (window as { crypto?: Crypto }).crypto : undefined;
    if (webCrypto?.getRandomValues) {
        webCrypto.getRandomValues(bytes);
    } else {
        // eslint-disable-next-line sonarjs/pseudo-random -- alleen uniekheid per verzoek nodig, geen geheim
        for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Berekent de UTF-8-bytelengte zonder Node-specifieke `Buffer`. */
export function utf8ByteLength(text: string): number {
    if (typeof TextEncoder !== 'undefined') {
        return new TextEncoder().encode(text).length;
    }
    let bytes = 0;
    for (let i = 0; i < text.length; i++) {
        const code = text.charCodeAt(i);
        if (code < 0x80) {
            bytes += 1;
        } else if (code < 0x800) {
            bytes += 2;
        } else if (code >= 0xd800 && code <= 0xdbff) {
            bytes += 4;
            i += 1;
        } else {
            bytes += 3;
        }
    }
    return bytes;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('timeout')), ms);
        promise.then(value => {
            clearTimeout(timer);
            resolve(value);
        }, (error: unknown) => {
            clearTimeout(timer);
            reject(error instanceof Error ? error : new Error('request_failed'));
        });
    });
}

function isAdviceResponse(value: unknown): value is AdviceResponse {
    if (!value || typeof value !== 'object') return false;
    const v = value as Record<string, unknown>;
    return typeof v.advice_active === 'boolean' && Array.isArray(v.rules);
}

async function parseFetchResponse(raw: unknown): Promise<{ status: number, etag: string | null, body: unknown }> {
    if (raw && typeof raw === 'object' && typeof (raw as Response).json === 'function') {
        const resp = raw as Response;
        const etag = resp.headers?.get?.('ETag') ?? null;
        if (resp.status === 304) {
            return { status: 304, etag, body: null };
        }
        const body = await resp.json();
        return { status: resp.status ?? 200, etag, body };
    }
    return { status: 200, etag: null, body: raw };
}

/**
 * Haalt profieladvies op via E1 (`GET /media/v1/devices/self/advice`).
 * De server geeft altijd 200 met ETag (besluit S-G4-05); de client vergelijkt de ETag zelf en ondersteunt 304
 * als een proxy dat geeft. Elke fout (404, 501, 503, time-out, ongeldige JSON) geeft `unavailable`.
 */
export async function fetchAdvice(
    apiClient: ApiClientLike,
    opts: {
        role: ClientRole;
        clientVersion: string;
        cachedEtag?: string | null;
        timeoutMs?: number;
    }
): Promise<AdviceFetchResult> {
    const params: Record<string, string> = {
        role: opts.role.slice(0, 32)
    };
    if (opts.clientVersion) {
        params.client_version = opts.clientVersion.slice(0, 64);
    }
    const headers: Record<string, string> = {};
    if (opts.cachedEtag) {
        headers['If-None-Match'] = opts.cachedEtag;
    }

    try {
        const request = apiClient.fetch({
            type: 'GET',
            url: apiClient.getUrl('media/v1/devices/self/advice', params),
            headers: Object.keys(headers).length ? headers : undefined
        }) as Promise<unknown>;
        const raw = await withTimeout(request, opts.timeoutMs ?? ADVICE_TIMEOUT_MS);
        const { status, etag, body } = await parseFetchResponse(raw);
        if (status === 304 || (etag && opts.cachedEtag && etag === opts.cachedEtag)) {
            if (isAdviceResponse(body)) {
                return { kind: 'ok', advice: body, etag };
            }
            return { kind: 'not_modified', etag };
        }
        if (!isAdviceResponse(body)) {
            return { kind: 'unavailable' };
        }
        return { kind: 'ok', advice: body, etag };
    } catch {
        return { kind: 'unavailable' };
    }
}

/**
 * Verstuurt het proberapport naar E2 (`PUT /media/v1/devices/self/probe`).
 * Weigert elk rapport boven 64 KiB (65 536 UTF-8-bytes) zonder een verzoek te sturen.
 */
export async function sendProbeReport(apiClient: ApiClientLike, report: ProbeReport): Promise<boolean> {
    let payload: string;
    try {
        payload = JSON.stringify(report);
    } catch {
        return false;
    }
    if (!payload || utf8ByteLength(payload) > MAX_PROBE_BYTES) {
        return false;
    }
    try {
        await apiClient.fetch({
            type: 'PUT',
            url: apiClient.getUrl('media/v1/devices/self/probe'),
            data: payload,
            contentType: 'application/json',
            headers: { 'Idempotency-Key': uuid4() }
        });
        return true;
    } catch {
        return false;
    }
}
