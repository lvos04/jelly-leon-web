/**
 * Jelly Leon: de kern van de webplugin Watch Together (B03-024). Bereikt de upstream-SyncPlay-kern zonder haak via de
 * plugin-instance (`plugins/syncPlay/plugin.ts`, `this.instance = SyncPlay`) en doet drie dingen:
 *
 * 1. Zaad: na elke inlog en elk begin van een groep leest hij de capabilities (E1). Module aan met `sync_seed` → zaaien
 *    (alleen ontbrekende sleutels); `sync_seed` uit, of capabilities 404/501 → nog ongewijzigde gezaaide waarden terug.
 *    Andere uitkomsten (401, 5xx, netwerk) veranderen niets.
 * 2. Telemetrie: per 10 s één geaggregeerd venster naar E10, alleen in een groep en als `features.telemetry` aan is.
 * 3. Haper-melding (W7, eigen apparaat): bij een achterstand van 1,5 s of meer en aangezette synccorrectie hooguit één
 *    upstream-toast per 30 s.
 *
 * Elke fout in deze code blijft hier: de upstream-events en het afspelen lopen door (alle handlers in try/catch).
 */
import type { ApiClient } from 'jellyfin-apiclient';

import Events from 'utils/events';

import { installAdmissionGuard } from './admission';
import { getCapabilities, httpStatus, postTelemetry, uuid4, type ModuleState } from './api';
import { applySeed, releaseSeed, revertSeed, seedLabel, storageKey } from './seed';
import { WT_STRINGS } from './strings';
import { playerLabel, TelemetryWindowCollector, WINDOW_MS } from './telemetry';

/** Achterstand vanaf waar de eigen haper-melding verschijnt (gelijk aan het gezaaide `minDelaySkipToSync`). */
export const LAG_TOAST_MS = 1500;
/** Kleinste afstand tussen twee haper-meldingen. */
export const LAG_TOAST_INTERVAL_MS = 30_000;

/** Het deel van de upstream-`SyncPlay.Manager` dat de plugin gebruikt. */
export interface SyncPlayManagerLike {
    isSyncPlayEnabled: () => boolean;
    getGroupInfo: () => { GroupId?: string | null } | null | undefined;
    getController?: () => object | null | undefined;
    getPlayerWrapper: () => { player?: { id?: unknown } | null } | null | undefined;
}

export interface ControllerDeps {
    getApiClient: () => ApiClient | null | undefined;
    getManager: () => SyncPlayManagerLike | null | undefined;
    toast: (text: string) => void;
    now?: () => number;
    setInterval?: (fn: () => void, ms: number) => unknown;
    clearInterval?: (id: unknown) => void;
}

function logProblem(what: string): void {
    try {
        console.warn(`[Jelly Leon] Watch Together: ${what}`);
    } catch {
        // De console mag niets breken.
    }
}

export class WatchTogetherController {
    state: ModuleState = { kind: 'unknown' };
    private readonly deps: Required<ControllerDeps>;
    private boundManager: SyncPlayManagerLike | null = null;
    private boundWrapper: object | null = null;
    private collector: TelemetryWindowCollector;
    private timer: unknown = null;
    private lastToastAt = -Infinity;
    private refreshing: Promise<void> | null = null;
    /** Waar tijdens de eigen `settings-update`; elke andere komt van de upstream-editor (de gebruiker sloeg op). */
    private ownSettingsUpdate = false;

    constructor(deps: ControllerDeps) {
        this.deps = {
            now: () => Date.now(),
            setInterval: (fn, ms) => window.setInterval(fn, ms),
            clearInterval: id => window.clearInterval(id as number),
            ...deps
        };
        this.collector = new TelemetryWindowCollector(this.deps.now());
    }

    /** Koppelt aan de SyncPlay-kern zodra die er is. Mag vaker worden aangeroepen. */
    bindManager(): void {
        const manager = this.deps.getManager();
        if (!manager || manager === this.boundManager) return;
        this.boundManager = manager;
        Events.on(manager, 'playback-diff', (_e, diff: unknown) => this.guard('playback-diff', () => this.onDiff(diff)));
        Events.on(manager, 'syncing', (_e, isSyncing: unknown, method: unknown) => this.guard('syncing', () => this.collector.addSyncing(isSyncing, method)));
        Events.on(manager, 'enabled', (_e, enabled: unknown) => this.guard('enabled', () => {
            if (enabled === true) void this.refresh();
            else this.collector.flush({ now: this.deps.now(), groupId: '', player: 'onbekend', seed: 'none', uuid: '' });
            this.updateTimer();
        }));
        Events.on(manager, 'settings-update', () => this.guard('settings-update', () => {
            if (!this.ownSettingsUpdate) releaseSeed();
        }));
        Events.on(manager, 'playerchange', () => this.guard('playerchange', () => this.bindWrapper()));
        this.bindWrapper();
        this.guard('admission', () => installAdmissionGuard(manager.getController?.(), {
            getApiClient: this.deps.getApiClient,
            getGroupId: () => manager.getGroupInfo()?.GroupId
        }));
    }

    /** Leest de capabilities en past zaad en telemetrie aan. Wordt nooit afgewezen. */
    refresh(): Promise<void> {
        this.refreshing ??= this.doRefresh().catch(() => logProblem('verversen mislukt')).finally(() => {
            this.refreshing = null;
        });
        return this.refreshing;
    }

    private async doRefresh(): Promise<void> {
        this.bindManager();
        const apiClient = this.deps.getApiClient();
        if (!apiClient?.accessToken?.()) return;
        this.state = await getCapabilities(apiClient);
        let changed = false;
        try {
            if (this.state.kind === 'on' && this.state.capabilities.features?.sync_seed === true) {
                changed = applySeed();
            } else if (this.state.kind !== 'unknown') {
                changed = revertSeed();
            }
        } catch {
            logProblem('opslag niet bruikbaar');
        }
        if (changed && this.boundManager) {
            // De upstream-kern leest zijn voorkeuren opnieuw (PlaybackCore: Events.on(manager, 'settings-update')).
            this.ownSettingsUpdate = true;
            try {
                Events.trigger(this.boundManager, 'settings-update');
            } finally {
                this.ownSettingsUpdate = false;
            }
        }
        this.updateTimer();
    }

    private telemetryOn(): boolean {
        return this.state.kind === 'on' && this.state.capabilities.features?.telemetry === true
            && this.boundManager?.isSyncPlayEnabled() === true;
    }

    private updateTimer(): void {
        if (this.telemetryOn()) {
            if (this.timer === null) {
                this.collector.flush({ now: this.deps.now(), groupId: '', player: 'onbekend', seed: 'none', uuid: '' });
                this.timer = this.deps.setInterval(() => this.guard('telemetrie', () => this.tick()), WINDOW_MS);
            }
        } else if (this.timer !== null) {
            this.deps.clearInterval(this.timer);
            this.timer = null;
        }
    }

    /** Eén venster afsluiten en melden; zonder metingen of buiten een groep gaat er niets weg. */
    tick(): void {
        const manager = this.boundManager;
        const apiClient = this.deps.getApiClient();
        const groupId = manager?.getGroupInfo()?.GroupId;
        if (!this.telemetryOn() || !apiClient || !groupId) {
            this.updateTimer();
            return;
        }
        const window = this.collector.flush({
            now: this.deps.now(),
            groupId,
            player: playerLabel(manager?.getPlayerWrapper()?.player?.id),
            seed: seedLabel(),
            uuid: uuid4()
        });
        if (window) {
            postTelemetry(apiClient, window).catch((error: unknown) => {
                // Best effort: een fout verandert niets aan het afspelen. Bij 404/501 (module mogelijk uitgezet) de
                // capabilities opnieuw lezen; is de module uit, dan stopt de timer en gaat het zaad terug.
                const code = httpStatus(error);
                if (code === 404 || code === 501) void this.refresh();
            });
        }
    }

    private onDiff(diff: unknown): void {
        this.collector.addDiff(diff);
        if (typeof diff !== 'number' || diff < LAG_TOAST_MS || this.state.kind !== 'on') return;
        let correctionOn = false;
        try {
            correctionOn = localStorage.getItem(storageKey('enableSyncCorrection')) === 'true';
        } catch {
            correctionOn = false;
        }
        const now = this.deps.now();
        // Positieve diff = de server is verder dan dit apparaat: dit apparaat loopt achter.
        if (correctionOn && now - this.lastToastAt >= LAG_TOAST_INTERVAL_MS) {
            this.lastToastAt = now;
            this.deps.toast(WT_STRINGS.catchingUp);
        }
    }

    private bindWrapper(): void {
        const wrapper = this.boundManager?.getPlayerWrapper();
        if (!wrapper || wrapper === this.boundWrapper) return;
        this.boundWrapper = wrapper;
        Events.on(wrapper, 'buffering', () => this.guard('buffering', () => this.collector.addBuffering()));
    }

    private guard(what: string, fn: () => void): void {
        try {
            fn();
        } catch {
            logProblem(`fout bij ${what}`);
        }
    }
}
