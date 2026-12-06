import ServerConnections from 'lib/jellyfin-apiclient/ServerConnections';
import Events from 'utils/events';

import { rememberProbeReport } from 'jelly-leon/device/capabilities';

import { fetchAdvice, sendProbeReport } from './api';
import { mergeAdviceIntoProfile } from './merge';
import { collectProbeReport, detectProbeLayout } from './probe';
import { isOfficialAppAdviceEnabled, resolveClientRole } from './role';
import type { AdviceResponse, AdviceRule, ApiClientLike, ClientRole, DeviceProfileHookContext, DeviceProfileLike } from './types';

export const ADVICE_REFRESH_TTL_MS = 60_000;

interface CachedAdviceEntry {
    advice: AdviceResponse;
    etag: string | null;
    fetchedAt: number;
}

const adviceCache = new Map<string, CachedAdviceEntry>();
const inFlightAdvice = new Map<string, Promise<CachedAdviceEntry | undefined>>();
const probedVersions = new Set<string>();
const pendingProbes = new Set<Promise<void>>();
let eventsBound = false;
let cacheEpoch = 0;
/** S-G4-41: de kandidaat-regel van een lopende bevestigingsproef (W5); alleen in het geheugen en alleen tijdens de proef. */
let trialRule: AdviceRule | null = null;

function clearAdviceCache(): void {
    cacheEpoch += 1;
    adviceCache.clear();
}

/** S-G4-41: na een beslissing (E7), vergeten (E8) of opt-in (E8b) haalt de volgende start het advies opnieuw op. */
export function invalidateAdvice(): void {
    clearAdviceCache();
}

/**
 * S-G4-41 (W5): zet de kandidaat-regel voor de bevestigingsproef, of `null` om hem weg te halen. Tijdens de proef telt
 * de regel voor dit ene apparaat als bevestigd; de server blijft hem "voorgesteld" houden tot E7 na een gelukte proef.
 */
export function setTrialRule(rule: AdviceRule | null): void {
    trialRule = rule;
}

function withTrialRule(advice: AdviceResponse): AdviceResponse {
    if (!trialRule) return advice;
    // eslint-disable-next-line @typescript-eslint/naming-convention -- contractveld van de regel (F5.5.1)
    const trial: AdviceRule = { ...trialRule, state: 'bevestigd', decided_role: 'user' };
    return { ...advice, rules: [ ...(advice.rules ?? []).filter(r => r?.rule_id !== trial.rule_id), trial ] };
}

function bindConnectionEventsOnce(): void {
    if (eventsBound) return;
    eventsBound = true;
    try {
        Events.on(ServerConnections, 'localusersignedout', () => {
            clearAdviceCache();
        });
        Events.on(ServerConnections, 'localusersignedin', () => {
            clearAdviceCache();
        });
    } catch {
        // Testomgevingen zonder volledige eventbus mogen dit negeren.
    }
}

function resolveApiClient(ctx: DeviceProfileHookContext): ApiClientLike | undefined {
    if (typeof ctx.getApiClient === 'function') {
        return ctx.getApiClient() ?? undefined;
    }
    try {
        const serverId = ctx.item?.ServerId;
        if (typeof serverId === 'string' && serverId) {
            const client = ServerConnections.getApiClient?.(serverId);
            if (client) return client as ApiClientLike;
        }
        return ServerConnections.currentApiClient?.() as ApiClientLike | undefined;
    } catch {
        return undefined;
    }
}

function makeCacheKey(serverId: string, deviceId: string, role: ClientRole, clientVersion: string): string {
    return `${serverId}:${deviceId}:${role}:${clientVersion}`;
}

async function loadAndCacheAdvice(
    apiClient: ApiClientLike,
    cacheKey: string,
    role: ClientRole,
    clientVersion: string
): Promise<CachedAdviceEntry | undefined> {
    const existing = inFlightAdvice.get(cacheKey);
    if (existing) return existing;

    const current = adviceCache.get(cacheKey);
    const startEpoch = cacheEpoch;
    const task = fetchAdvice(apiClient, {
        role,
        clientVersion,
        cachedEtag: current?.etag ?? null
    }).then(result => {
        if (cacheEpoch !== startEpoch) {
            return undefined;
        }
        if (result.kind === 'ok') {
            const entry: CachedAdviceEntry = {
                advice: result.advice,
                etag: result.etag,
                fetchedAt: Date.now()
            };
            adviceCache.set(cacheKey, entry);
            return entry;
        }
        if (result.kind === 'not_modified' && current) {
            const refreshed: CachedAdviceEntry = {
                ...current,
                etag: result.etag ?? current.etag,
                fetchedAt: Date.now()
            };
            adviceCache.set(cacheKey, refreshed);
            return refreshed;
        }
        return undefined;
    }).finally(() => {
        inFlightAdvice.delete(cacheKey);
    });

    inFlightAdvice.set(cacheKey, task);
    return task;
}

function triggerProbeIfNeeded(params: {
    apiClient: ApiClientLike;
    advice: AdviceResponse;
    role: ClientRole;
    clientVersion: string;
    serverId: string;
    deviceId: string;
    nativeShell: unknown;
}): void {
    const { apiClient, advice, role, clientVersion, serverId, deviceId, nativeShell } = params;
    if (advice.probe_requested !== true) return;
    const versionKey = `${serverId}:${deviceId}:${clientVersion}`;
    if (probedVersions.has(versionKey)) return;

    probedVersions.add(versionKey);
    const clientName = apiClient.appName?.() || 'Jellyfin Web';
    const layout = detectProbeLayout(nativeShell);

    const task = collectProbeReport({
        clientName,
        clientVersion,
        role,
        layout
    }).then(report => {
        rememberProbeReport(report);
        return sendProbeReport(apiClient, report);
    })
        .then(() => undefined)
        .catch(() => undefined)
        .finally(() => {
            pendingProbes.delete(task);
        });

    pendingProbes.add(task);
}

function resolveNativeShell(ctx: DeviceProfileHookContext): unknown {
    if ('nativeShell' in ctx) {
        return ctx.nativeShell;
    }
    return typeof window !== 'undefined' ? (window as { NativeShell?: unknown }).NativeShell : undefined;
}

/**
 * Handler voor haak `deviceProfile` (`JLW-0008` in `src/components/apphost.js`).
 * Geeft het samengevoegde `DeviceProfile` terug, of `undefined` zodat het ongewijzigde
 * upstreamprofiel wordt gebruikt (officiële app zonder opt-in, module uit, 404/501/time-out of fout).
 */
export default async function deviceProfileHook(ctx: DeviceProfileHookContext): Promise<DeviceProfileLike | undefined> {
    if (!ctx || typeof ctx.profileBuilder !== 'function' || typeof ctx.buildProfile !== 'function') {
        return undefined;
    }

    bindConnectionEventsOnce();
    const nativeShell = resolveNativeShell(ctx);
    const role = resolveClientRole(nativeShell);
    const apiClient = resolveApiClient(ctx);
    const deviceId = apiClient?.deviceId?.() || 'default';

    // Harde eis: officiële app zonder marker en zonder opt-in doet niets en stuurt geen verzoek naar E1 of E2.
    if (role === 'official_app_serverweb' && !isOfficialAppAdviceEnabled(deviceId)) {
        return undefined;
    }

    if (!apiClient || !apiClient.accessToken?.()) {
        return undefined;
    }

    const clientVersion = ctx.appVersion || apiClient.appVersion?.() || '12.4.0';
    const serverId = apiClient.serverId?.() || 'default';
    const cacheKey = makeCacheKey(serverId, deviceId, role, clientVersion);

    let entry = adviceCache.get(cacheKey);
    if (entry) {
        if (Date.now() - entry.fetchedAt > ADVICE_REFRESH_TTL_MS) {
            void loadAndCacheAdvice(apiClient, cacheKey, role, clientVersion);
        }
    } else {
        entry = await loadAndCacheAdvice(apiClient, cacheKey, role, clientVersion);
    }

    if (!entry) {
        return undefined;
    }

    const { advice } = entry;
    if (advice.advice_active !== true) {
        return undefined;
    }

    triggerProbeIfNeeded({
        apiClient,
        advice,
        role,
        clientVersion,
        serverId,
        deviceId,
        nativeShell
    });

    return mergeAdviceIntoProfile({
        advice: withTrialRule(advice),
        profileBuilder: ctx.profileBuilder,
        buildProfile: ctx.buildProfile
    });
}

/**
 * S-G4-22: antwoordde E1 op deze server (module Devices bereikbaar)? De afspeelplugin stuurt anders niets naar E3, E4
 * of E5. Een officiële app zonder opt-in vraagt E1 nooit en krijgt hier dus `false`.
 */
export function adviceAnsweredFor(serverId: string): boolean {
    for (const key of adviceCache.keys()) {
        if (key.startsWith(`${serverId}:`)) return true;
    }
    return false;
}

export async function waitForPendingProbes(): Promise<void> {
    if (pendingProbes.size > 0) {
        await Promise.all(Array.from(pendingProbes));
    }
}

export function resetDeviceProfileStateForTests(): void {
    clearAdviceCache();
    inFlightAdvice.clear();
    probedVersions.clear();
    pendingProbes.clear();
    trialRule = null;
}
