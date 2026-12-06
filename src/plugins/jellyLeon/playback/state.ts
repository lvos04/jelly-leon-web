/**
 * Jelly Leon: gedeelde toestand van de afspeelplugin. Geen bijwerkingen bij het importeren: `playbackInfo.ts` wordt
 * statisch door upstream `playerstats.js` geïmporteerd (JLW-0009) en doet niets zolang de plugin niet via `config.json`
 * geladen is ({@link setPluginActive}).
 *
 * Module Devices aan? Alleen als E1 (`GET /media/v1/devices/self/advice`) op deze server antwoordde (cache van
 * `deviceProfileHook`, S-G4-21). Een stock-server of een server met de module uit geeft daar 404/501/time-out: dan gaat
 * er geen enkel verzoek naar E3, E4 of E5. Een 404/501 van E3 of 501 van E5 zet de module voor die server alsnog uit.
 */
import type { ApiClient } from 'jellyfin-apiclient';

import { adviceAnsweredFor } from 'jelly-leon/deviceProfile/deviceProfileHook';

import { fetchExplain, type ExplainResult } from './api';

let active = false;
const offServers = new Set<string>();

export function setPluginActive(value: boolean): void {
    active = value;
}

function serverIdOf(apiClient: ApiClient | undefined): string {
    try {
        return apiClient?.serverId?.() || '';
    } catch {
        return '';
    }
}

/** Mag de plugin voor deze server iets doen (label, blok, E3/E4/E5)? */
export function moduleOn(apiClient: ApiClient | undefined): apiClient is ApiClient {
    const serverId = serverIdOf(apiClient);
    return active && !!serverId && !offServers.has(serverId) && adviceAnsweredFor(serverId);
}

export function markModuleOff(apiClient: ApiClient): void {
    const serverId = serverIdOf(apiClient);
    if (serverId) offServers.add(serverId);
}

/** Na 10 s opnieuw vragen: na een terugval verandert de uitleg (zelfde PlaySessionId). */
export const EXPLAIN_TTL_MS = 10_000;

interface CacheEntry {
    at: number;
    result?: ExplainResult;
    pending?: Promise<ExplainResult>;
}

const cache = new Map<string, CacheEntry>();

/** Het laatst bekende E5-antwoord voor deze sessie (of `undefined` tijdens het eerste laden); vraagt zo nodig opnieuw. */
export function explainFor(apiClient: ApiClient, playSessionId: string): { result?: ExplainResult, pending?: Promise<ExplainResult> } {
    const key = `${serverIdOf(apiClient)}:${playSessionId}`;
    let entry = cache.get(key);
    if (!entry || (!entry.pending && Date.now() - entry.at > EXPLAIN_TTL_MS)) {
        const next: CacheEntry = { at: Date.now(), result: entry?.result };
        next.pending = fetchExplain(apiClient, playSessionId).then(result => {
            if (result.kind === 'absent' && result.status === 501) markModuleOff(apiClient);
            next.result = result;
            next.pending = undefined;
            next.at = Date.now();
            return result;
        });
        if (cache.size > 50) cache.clear();
        cache.set(key, next);
        entry = next;
    }
    return { result: entry.result, pending: entry.pending };
}

export function resetPlaybackStateForTests(): void {
    active = false;
    offServers.clear();
    cache.clear();
}
