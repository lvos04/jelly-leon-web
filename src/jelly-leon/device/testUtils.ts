/* eslint-disable @typescript-eslint/naming-convention -- JSON-contractvelden van module Devices (F5.5.1/F5.5.2) */
/** Jelly Leon: hulpstukken voor de tests van "Dit apparaat" (nagebootste ApiClient zonder server). */
import type { ApiClient } from 'jellyfin-apiclient';

import type { AdviceRule } from 'jelly-leon/deviceProfile/types';

export interface FakeCall {
    type?: string;
    url?: string;
    data?: string;
    headers?: Record<string, string>;
}

/** Een `Response`-achtig object; `ok: false` laat de ApiClient ermee afwijzen zoals de echte. */
export function response(status: number, body: unknown = {}, headers: Record<string, string> = {}): Response {
    const lower = new Map(Object.entries(headers).map(([ k, v ]) => [ k.toLowerCase(), v ]));
    return {
        status,
        ok: status < 400,
        headers: { get: (name: string) => lower.get(name.toLowerCase()) ?? null } as Headers,
        json: () => Promise.resolve(body)
    } as Response;
}

export type Handler = (call: FakeCall) => Response | Promise<Response>;

/** De ApiClient wijst bij status >= 400 af met de Response, zoals `jellyfin-apiclient` doet. */
export function fakeApiClient(handler: Handler, items: unknown[] = []): { apiClient: ApiClient, calls: FakeCall[] } {
    const calls: FakeCall[] = [];
    const apiClient = {
        getUrl: (path: string) => `http://srv/${path}`,
        getCurrentUserId: () => 'user-1',
        fetch: async (call: FakeCall) => {
            calls.push(call);
            const r = await handler(call);
            if (r.status >= 400) throw r;
            return r;
        },
        getItems: (_userId: string, query: Record<string, unknown>) => {
            calls.push({ type: 'GET', url: `items?${JSON.stringify(query)}` });
            return Promise.resolve({ Items: items });
        }
    } as unknown as ApiClient;
    return { apiClient, calls };
}

export function error(status: number, code: string, reason?: string): Response {
    return response(status, { code, message: 'x', trace_id: 'trace-1', ...(reason ? { details: { reason } } : {}) });
}

export function rule(overrides: Partial<AdviceRule> = {}): AdviceRule {
    return {
        rule_id: 'r-1',
        kind: 'enable',
        scope: { video_range: 'DOVIWithHDR10' },
        effect: { options: { supportsDolbyVision: true } },
        state: 'voorgesteld',
        source: 'probe',
        decided_role: null,
        etag: '"r1"',
        ...overrides
    };
}

/** Een eigen titel met één bron: mkv, HEVC Dolby Vision 8.1 en E-AC-3 5.1. */
export const DV_ITEM = {
    Id: 'item-dv',
    Name: 'Eigen film',
    ServerId: 'srv',
    MediaSources: [ {
        Id: 'ms-1',
        Container: 'mkv',
        MediaStreams: [
            { Type: 'Video', Codec: 'HEVC', Profile: 'Main 10', VideoRangeType: 'DOVIWithHDR10', DvProfile: 8, Height: 2160 },
            { Type: 'Audio', Codec: 'eac3', Channels: 6, IsDefault: true }
        ]
    } ]
};
/* eslint-enable @typescript-eslint/naming-convention */
