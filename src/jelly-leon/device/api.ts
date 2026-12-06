/* eslint-disable @typescript-eslint/naming-convention -- JSON-contractvelden van module Devices (F5.5.2) zijn snake_case */
/**
 * Jelly Leon: aanroepen van het scherm "Dit apparaat" (W4/W5) naar module Devices (bouwplan B03 §F5.5.2):
 * E6 lezen, E7 beslissen, E8 vergeten en E8b de opt-in. Alles via de bestaande `ApiClient` (sessieheader). Een status
 * >= 400 komt terug als {@link DeviceApiError} met de foutcode uit de foutcatalogus (`code`, `details.reason`).
 */
import type { ApiClient } from 'jellyfin-apiclient';

import { httpStatus, uuid4, withTimeout } from 'jelly-leon/recommendations/api';
import type { AdviceRule, ClientRole } from 'jelly-leon/deviceProfile/types';

export const DEVICE_TIMEOUT_MS = 5000;

/** E6 `DeviceDetail` (verkort): alleen de velden die het scherm toont. Een kind krijgt geen `stats`. */
export interface DeviceDetail {
    device_id?: string;
    role?: ClientRole;
    client?: string | null;
    client_version?: string | null;
    state?: string;
    first_seen?: string | null;
    last_seen?: string | null;
    rules?: AdviceRule[];
    client_advice?: boolean;
    server_correction?: boolean;
    stats?: Record<string, unknown>;
}

export type DeviceLoad =
    | { kind: 'ok', detail: DeviceDetail, etag: string | null }
    /** 404/501: module uit of stock-server; het scherm en het menupunt bestaan dan niet. */
    | { kind: 'absent' }
    | { kind: 'error', traceId?: string };

export class DeviceApiError extends Error {
    readonly status: number;
    readonly code: string;
    readonly traceId?: string;
    constructor(status: number, code: string, traceId?: string) {
        super(code);
        this.name = 'DeviceApiError';
        this.status = status;
        this.code = code;
        this.traceId = traceId;
    }
}

/**
 * Herkent een {@link DeviceApiError} zonder `instanceof`: in de ES5-productiebuild verliest een subklasse van `Error`
 * haar prototype (gemeten in de browser: een 404 van E6 viel daardoor in de fouttoestand in plaats van "module uit").
 */
export function asDeviceApiError(error: unknown): DeviceApiError | undefined {
    const e = error as Partial<DeviceApiError> | null;
    return e?.name === 'DeviceApiError' && typeof e.status === 'number' && typeof e.code === 'string' ?
        e as DeviceApiError :
        undefined;
}

const SAFE_TEXT = /^[\w.:-]{1,80}$/;

/** Leest `code`, `details.reason` en `trace_id` uit een foutantwoord; alleen korte, veilige woorden. */
async function toApiError(error: unknown): Promise<DeviceApiError> {
    const status = httpStatus(error) ?? 0;
    let code = 'request_failed';
    let traceId: string | undefined;
    try {
        const body = await (error as Response).json() as { code?: unknown, trace_id?: unknown, details?: { reason?: unknown } };
        const reason = body?.details?.reason;
        // 403 en 409 dragen de eigenlijke reden in details.reason (kid_profile) of in code (decision_exists, …).
        if (typeof reason === 'string' && SAFE_TEXT.test(reason)) code = reason;
        else if (typeof body?.code === 'string' && SAFE_TEXT.test(body.code)) code = body.code;
        if (typeof body?.trace_id === 'string' && SAFE_TEXT.test(body.trace_id)) traceId = body.trace_id;
    } catch {
        // Geen JSON: alleen de status telt.
    }
    return new DeviceApiError(status, code, traceId);
}

async function send(apiClient: ApiClient, options: Record<string, unknown>): Promise<Response> {
    try {
        return await withTimeout(apiClient.fetch(options as never) as Promise<Response>, DEVICE_TIMEOUT_MS);
    } catch (error) {
        throw await toApiError(error);
    }
}

/** E6: `GET /media/v1/devices/self` met de ETag (nodig voor `If-Match` bij E8b). Wordt nooit afgewezen. */
export async function loadDevice(apiClient: ApiClient): Promise<DeviceLoad> {
    try {
        const response = await send(apiClient, { type: 'GET', url: apiClient.getUrl('media/v1/devices/self') });
        const detail = await response.json() as DeviceDetail;
        if (!detail || typeof detail !== 'object' || Array.isArray(detail)) return { kind: 'error' };
        return { kind: 'ok', detail, etag: response.headers?.get?.('ETag') ?? null };
    } catch (error) {
        const e = asDeviceApiError(error);
        if (e?.status === 404 || e?.status === 501) return { kind: 'absent' };
        return { kind: 'error', traceId: e?.traceId };
    }
}

/** E7: een beslissing over een regel van het eigen apparaat; If-Match is de ETag van de regel. */
export async function decideRule(
    apiClient: ApiClient,
    rule: AdviceRule,
    decision: 'confirm' | 'reject',
    testPlaySessionId?: string
): Promise<AdviceRule> {
    const body: Record<string, string> = { decision };
    if (testPlaySessionId) body.test_play_session_id = testPlaySessionId;
    const response = await send(apiClient, {
        type: 'POST',
        url: apiClient.getUrl(`media/v1/devices/self/rules/${encodeURIComponent(rule.rule_id)}/decision`),
        data: JSON.stringify(body),
        contentType: 'application/json',
        headers: { 'Idempotency-Key': uuid4(), 'If-Match': rule.etag ?? '' }
    });
    return await response.json() as AdviceRule;
}

/** E8: "Vergeet dit apparaat". */
export async function forgetDevice(apiClient: ApiClient): Promise<void> {
    await send(apiClient, {
        type: 'POST',
        url: apiClient.getUrl('media/v1/devices/self/reset'),
        data: JSON.stringify({ confirm: true }),
        contentType: 'application/json',
        headers: { 'Idempotency-Key': uuid4() }
    });
}

/** E8b: opt-in voor profieladvies op een officiële app; If-Match is de ETag van E6. */
export async function setClientAdvice(apiClient: ApiClient, enabled: boolean, etag: string | null): Promise<boolean> {
    const response = await send(apiClient, {
        type: 'PUT',
        url: apiClient.getUrl('media/v1/devices/self/correction'),
        data: JSON.stringify({ client_advice: enabled }),
        contentType: 'application/json',
        headers: { 'Idempotency-Key': uuid4(), 'If-Match': etag ?? '' }
    });
    const body = await response.json() as { client_advice?: unknown };
    return body?.client_advice === true;
}
/* eslint-enable @typescript-eslint/naming-convention */
