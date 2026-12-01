/**
 * Jelly Leon: telemetrie van Watch Together (B03-024, bouwplan B03 §F1.5 E10). Verzamelt het upstream-event
 * `playback-diff` (`PlaybackCore.js`, `syncPlaybackTime`) en de upstream-events `syncing` en `buffering` tot één
 * geaggregeerd venster: aantallen en tijden, geen namen, geen titels.
 */
import type { PlayerLabel, SeedLabel, TelemetryWindow } from './api';

/** Venster en kleinste afstand tussen twee meldingen (E10: hooguit één per 10 s). */
export const WINDOW_MS = 10_000;

/** Grenzen van de server (E10): `samples` 0–1000, drift 0–600000 ms. */
const MAX_SAMPLES = 1000;
const MAX_DRIFT_MS = 600_000;

function clampDrift(ms: number): number {
    return Math.min(MAX_DRIFT_MS, Math.max(0, Math.round(Math.abs(ms))));
}

/** Percentiel volgens de nearest-rank-methode op een oplopend gesorteerde, niet-lege lijst. */
export function percentile(sorted: readonly number[], p: number): number {
    const rank = Math.ceil((p / 100) * sorted.length);
    return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1];
}

const PLAYERS: readonly PlayerLabel[] = [ 'htmlvideoplayer', 'htmlaudioplayer', 'mpv' ];

export function playerLabel(id: unknown): PlayerLabel {
    return PLAYERS.find(p => p === id) ?? 'onbekend';
}

export class TelemetryWindowCollector {
    private drifts: number[] = [];
    private speed = 0;
    private skip = 0;
    private buffering = 0;
    private startedAt: number;

    constructor(now: number) {
        this.startedAt = now;
    }

    addDiff(diffMs: unknown): void {
        if (typeof diffMs !== 'number' || !Number.isFinite(diffMs)) return;
        if (this.drifts.length < MAX_SAMPLES) this.drifts.push(clampDrift(diffMs));
    }

    /** Het upstream-event `syncing` meldt `SpeedToSync (x1.05)` of `SkipToSync (n)`. */
    addSyncing(isSyncing: unknown, method: unknown): void {
        if (isSyncing !== true || typeof method !== 'string') return;
        if (method.startsWith('SpeedToSync')) this.speed = Math.min(1000, this.speed + 1);
        else if (method.startsWith('SkipToSync')) this.skip = Math.min(1000, this.skip + 1);
    }

    addBuffering(): void {
        this.buffering = Math.min(1000, this.buffering + 1);
    }

    /**
     * Sluit het venster af en begint een nieuw. Geeft `null` zonder metingen (dan valt er niets te melden).
     * `uuid` en `now` komen van buiten, zodat de test ze kan vastzetten.
     */
    flush(opts: { now: number, groupId: string, player: PlayerLabel, seed: SeedLabel, uuid: string }): TelemetryWindow | null {
        const drifts = this.drifts.slice().sort((a, b) => a - b);
        const startedAt = this.startedAt;
        const speed = this.speed;
        const skip = this.skip;
        const buffering = this.buffering;
        this.drifts = [];
        this.speed = 0;
        this.skip = 0;
        this.buffering = 0;
        this.startedAt = opts.now;
        if (drifts.length === 0) return null;
        /* eslint-disable @typescript-eslint/naming-convention -- de JSON-velden van E10 zijn snake_case */
        return {
            group_id: opts.groupId,
            window_id: opts.uuid,
            window_started_at: new Date(startedAt).toISOString(),
            window_s: Math.min(60, Math.max(1, Math.round((opts.now - startedAt) / 1000))),
            samples: drifts.length,
            drift_ms: { p50: percentile(drifts, 50), p95: percentile(drifts, 95), max: drifts[drifts.length - 1] },
            corrections: { speed, skip },
            buffer_events: buffering,
            player: opts.player,
            settings_seed: opts.seed
        };
        /* eslint-enable @typescript-eslint/naming-convention */
    }
}
