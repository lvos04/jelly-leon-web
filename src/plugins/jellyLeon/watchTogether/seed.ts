/**
 * Jelly Leon: gezaaide SyncPlay-instellingen per apparaat (B03-024, bouwplan B03 §F1.7 `WatchTogether.SyncSeed.*`).
 *
 * De upstream-SyncPlay-kern leest vijf instellingen uit localStorage met de sleutel `syncPlay-<naam>`
 * (`plugins/syncPlay/core/Settings.js`: `appSettings.get(naam, 'syncPlay')`, standaarden in `PlaybackCore.js`
 * `loadPreferences`). De webplugin zet hier alleen een waarde neer als de sleutel op dit apparaat ontbreekt, dus als de
 * gebruiker hem nooit zelf zette. De markeersleutel `jellyLeon-wt-seed` bewaart de versie en de gezaaide waarden.
 *
 * Een sleutel telt als "van ons" zolang zijn waarde gelijk is aan de gezaaide waarde in de markeersleutel. Wijkt hij af,
 * dan heeft de gebruiker hem gezet: dan verdwijnt hij uit de markeersleutel en raakt de plugin hem nooit meer aan.
 * Terugdraaien (SyncSeed uit, module uit, capabilities 404/501) verwijdert alleen de waarden die nog van ons zijn.
 * Is de markeersleutel onleesbaar, dan telt elke bestaande sleutel als van de gebruiker (nooit overschrijven).
 * Slaat de gebruiker de SyncPlay-instellingen op (upstream-editor, event `settings-update`), dan laat de plugin alles los
 * ({@link releaseSeed}), ook waarden die toevallig gelijk zijn aan het zaad.
 */

/** Versie van het zaad; een nieuwe versie werkt alleen nog ongewijzigde gezaaide waarden bij. */
export const SEED_VERSION = 1;

export const MARKER_KEY = 'jellyLeon-wt-seed';

const PREFIX = 'syncPlay-';

/**
 * De gezaaide waarden: de startwaarden van bouwplan B03 §F1.7. `enableSyncCorrection` blijft `false` (gelijk aan
 * upstream) tot de driftmeting JLT-01 een andere standaard onderbouwt. De verhouding
 * `maxDelaySpeedToSync / speedToSyncDuration` = 1500 / 5000 begrenst SpeedToSync op minder dan 1,3× (M9).
 */
export const SEED_VALUES: Readonly<Record<SeedSetting, string>> = {
    enableSyncCorrection: 'false',
    minDelaySpeedToSync: '80',
    maxDelaySpeedToSync: '1500',
    speedToSyncDuration: '5000',
    minDelaySkipToSync: '1500'
};

export type SeedSetting =
    | 'enableSyncCorrection'
    | 'minDelaySpeedToSync'
    | 'maxDelaySpeedToSync'
    | 'speedToSyncDuration'
    | 'minDelaySkipToSync';

export const SEED_SETTINGS = Object.keys(SEED_VALUES) as SeedSetting[];

interface Marker {
    version: number;
    values: Partial<Record<SeedSetting, string>>;
}

export function storageKey(name: SeedSetting): string {
    return PREFIX + name;
}

function read(key: string): string | null {
    try {
        return localStorage.getItem(key);
    } catch {
        return null;
    }
}

/** Leest de markeersleutel; `null` als hij ontbreekt of onleesbaar is. */
export function readMarker(): Marker | null {
    const raw = read(MARKER_KEY);
    if (raw === null) return null;
    try {
        const parsed: unknown = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return null;
        const { version, values } = parsed as { version?: unknown, values?: unknown };
        if (typeof version !== 'number' || !values || typeof values !== 'object') return null;
        const clean: Partial<Record<SeedSetting, string>> = {};
        for (const name of SEED_SETTINGS) {
            const value = (values as Record<string, unknown>)[name];
            if (typeof value === 'string') clean[name] = value;
        }
        return { version, values: clean };
    } catch {
        return null;
    }
}

function writeMarker(values: Partial<Record<SeedSetting, string>>): void {
    if (Object.keys(values).length === 0) {
        localStorage.removeItem(MARKER_KEY);
    } else {
        localStorage.setItem(MARKER_KEY, JSON.stringify({ version: SEED_VERSION, values }));
    }
}

/** De gezaaide waarden die nu nog van ons zijn (gelijk aan de markeersleutel). */
function ownedValues(marker: Marker | null): Partial<Record<SeedSetting, string>> {
    const owned: Partial<Record<SeedSetting, string>> = {};
    if (!marker) return owned;
    for (const name of SEED_SETTINGS) {
        const seeded = marker.values[name];
        if (seeded !== undefined && read(storageKey(name)) === seeded) owned[name] = seeded;
    }
    return owned;
}

/**
 * Zaait ontbrekende instellingen en werkt nog ongewijzigde gezaaide waarden bij. Geeft `true` als er iets in
 * localStorage veranderde (dan moet de SyncPlay-kern zijn voorkeuren opnieuw lezen). Gooit bij een onbruikbare opslag.
 */
export function applySeed(): boolean {
    const marker = readMarker();
    const markerUnreadable = marker === null && read(MARKER_KEY) !== null;
    const owned = ownedValues(marker);
    const next: Partial<Record<SeedSetting, string>> = {};
    let changed = false;
    for (const name of SEED_SETTINGS) {
        const key = storageKey(name);
        const current = read(key);
        const wanted = SEED_VALUES[name];
        if (owned[name] !== undefined || (current === null && !markerUnreadable)) {
            if (current !== wanted) {
                localStorage.setItem(key, wanted);
                changed = true;
            }
            next[name] = wanted;
        }
    }
    if (!markerUnreadable) writeMarker(next);
    return changed;
}

/**
 * Draait elke nog ongewijzigde gezaaide waarde terug (de sleutel verdwijnt, de upstream-standaard geldt weer) en wist
 * de markeersleutel. Door de gebruiker gezette waarden blijven staan. Geeft `true` als er iets veranderde.
 */
export function revertSeed(): boolean {
    const marker = readMarker();
    if (!marker) return false;
    const owned = ownedValues(marker);
    for (const name of Object.keys(owned) as SeedSetting[]) {
        localStorage.removeItem(storageKey(name));
    }
    localStorage.removeItem(MARKER_KEY);
    return Object.keys(owned).length > 0;
}

/**
 * Laat het eigendom van alle gezaaide waarden los: de gebruiker heeft ze opgeslagen in de upstream-SyncPlay-editor
 * (ook als ze gelijk zijn aan het zaad). Daarna raakt de plugin deze sleutels nooit meer aan, ook niet bij terugdraaien
 * of een nieuwe zaadversie.
 */
export function releaseSeed(): void {
    try {
        localStorage.removeItem(MARKER_KEY);
    } catch {
        // Onbruikbare opslag: er valt niets los te laten.
    }
}

/** Voor de telemetrie (E10 `settings_seed`): wie bepaalt de waarden op dit apparaat. */
export function seedLabel(): 'wt-1' | 'user' | 'none' {
    const owned = ownedValues(readMarker());
    for (const name of SEED_SETTINGS) {
        if (owned[name] === undefined && read(storageKey(name)) !== null) return 'user';
    }
    return Object.keys(owned).length > 0 ? 'wt-1' : 'none';
}
