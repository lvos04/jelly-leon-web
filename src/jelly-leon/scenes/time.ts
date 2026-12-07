/** Jelly Leon: tijdcode van een ondertitelcue (B03-008). Server: milliseconden; Jellyfin: ticks (10 000 per ms). */
export const TICKS_PER_MS = 10_000;

/** Geldig = eindig, geheel en niet negatief; anders geven we niets weer en bieden we geen afspeelknop. */
export function isValidMs(ms: unknown): ms is number {
    return typeof ms === 'number' && Number.isInteger(ms) && ms >= 0;
}

/** `MM:SS`, vanaf een uur `HH:MM:SS`. */
export function formatTimecode(ms: number): string {
    const total = Math.floor(ms / 1000);
    const pad = (n: number) => String(n).padStart(2, '0');
    const h = Math.floor(total / 3600);
    const m = Math.floor(total / 60) % 60;
    const s = total % 60;
    return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

/** `startPositionTicks` voor de upstream-speler. */
export function msToTicks(ms: number): number {
    return ms * TICKS_PER_MS;
}
