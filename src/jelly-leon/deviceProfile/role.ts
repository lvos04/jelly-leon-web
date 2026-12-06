import type { ClientRole } from './types';

const OPTIN_STORAGE_PREFIX = 'jl_device_client_advice:';
const inMemoryOptIn = new Map<string, boolean>();

function storageKey(deviceId?: string | null): string {
    return `${OPTIN_STORAGE_PREFIX}${deviceId || 'default'}`;
}

/**
 * Bepaalt de clientrol volgens bouwplan B03 §F5.3.3:
 * - geen `NativeShell` → `jelly_leon_web`
 * - `NativeShell` met eigen booleaanse eigenschap `jellyLeonBuild === true` → `jelly_leon_app`
 * - `NativeShell` zonder die marker → `official_app_serverweb` (profiel standaard ongewijzigd upstream).
 */
export function resolveClientRole(nativeShell?: unknown): ClientRole {
    if (!nativeShell) {
        return 'jelly_leon_web';
    }
    if (
        typeof nativeShell === 'object'
        && Object.prototype.hasOwnProperty.call(nativeShell, 'jellyLeonBuild')
        && (nativeShell as { jellyLeonBuild?: unknown }).jellyLeonBuild === true
    ) {
        return 'jelly_leon_app';
    }
    return 'official_app_serverweb';
}

/**
 * Controleert of profieladvies voor een officiële app met serverweb expliciet is aangezet (E8b).
 * Standaard altijd `false` (fail-closed) en schrijft nooit in browseropslag bij lezen.
 */
export function isOfficialAppAdviceEnabled(deviceId?: string | null): boolean {
    const key = storageKey(deviceId);
    if (inMemoryOptIn.has(key)) {
        return inMemoryOptIn.get(key) === true;
    }
    try {
        if (typeof window !== 'undefined' && window.localStorage) {
            return window.localStorage.getItem(key) === 'true';
        }
    } catch {
        // Opslag niet beschikbaar (privévenster / testomgeving): blijf fail-closed.
    }
    return false;
}

/**
 * Zet de opt-in-stand (E8b) voor een officiële app lokaal bij zodat volgende `getDeviceProfile`-aanroepen
 * die zonder extra netwerkverzoek kennen. Wordt alleen expliciet vanuit instellingen/tests aangeroepen.
 */
export function setOfficialAppAdviceOptIn(enabled: boolean, deviceId?: string | null): void {
    const key = storageKey(deviceId);
    inMemoryOptIn.set(key, enabled);
    try {
        if (typeof window !== 'undefined' && window.localStorage) {
            if (enabled) {
                window.localStorage.setItem(key, 'true');
            } else {
                window.localStorage.removeItem(key);
            }
        }
    } catch {
        // Negeer opslagfouten; geheugenstand blijft geldig voor deze sessie.
    }
}

export function clearOfficialAppAdviceOptIn(): void {
    inMemoryOptIn.clear();
}
