import { beforeEach, describe, expect, it } from 'vitest';

import { applySeed, MARKER_KEY, readMarker, revertSeed, SEED_SETTINGS, SEED_VALUES, SEED_VERSION, seedLabel, storageKey } from 'plugins/jellyLeon/watchTogether/seed';

/** Alle sleutels van de upstream-SyncPlay-instellingen (prefix `syncPlay-`, Settings.js) in localStorage. */
function syncPlayKeys(): Record<string, string> {
    const result: Record<string, string> = {};
    for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key?.startsWith('syncPlay-')) result[key] = localStorage.getItem(key) ?? '';
    }
    return result;
}

beforeEach(() => {
    localStorage.clear();
});

describe('Jelly Leon Watch Together: zaaien (B03-024)', () => {
    it('should seed all five upstream settings on a fresh device and record them in the marker', () => {
        expect(applySeed()).toBe(true);

        for (const name of SEED_SETTINGS) {
            expect(localStorage.getItem(`syncPlay-${name}`)).toBe(SEED_VALUES[name]);
        }
        expect(readMarker()).toEqual({ version: SEED_VERSION, values: SEED_VALUES });
        expect(seedLabel()).toBe('wt-1');
        // Een tweede keer verandert niets.
        expect(applySeed()).toBe(false);
    });

    it('should use the start values of bouwplan B03 §F1.7 and keep enableSyncCorrection at the upstream default until JLT-01', () => {
        expect(SEED_VALUES).toEqual({
            enableSyncCorrection: 'false',
            minDelaySpeedToSync: '80',
            maxDelaySpeedToSync: '1500',
            speedToSyncDuration: '5000',
            minDelaySkipToSync: '1500'
        });
        // M9: SpeedToSync-snelheid = 1 + diff / duur met diff < maxDelaySpeedToSync, dus < 1 + 1500/5000 = 1,3.
        expect(Number(SEED_VALUES.maxDelaySpeedToSync) / Number(SEED_VALUES.speedToSyncDuration)).toBeLessThanOrEqual(0.3);
    });

    it('(a) should never overwrite a setting the user set before seeding', () => {
        localStorage.setItem(storageKey('minDelaySpeedToSync'), '200');
        localStorage.setItem(storageKey('enableSyncCorrection'), 'true');

        applySeed();

        expect(localStorage.getItem('syncPlay-minDelaySpeedToSync')).toBe('200');
        expect(localStorage.getItem('syncPlay-enableSyncCorrection')).toBe('true');
        expect(readMarker()?.values).not.toHaveProperty('minDelaySpeedToSync');
        expect(readMarker()?.values).not.toHaveProperty('enableSyncCorrection');
        expect(seedLabel()).toBe('user');
    });

    it('(a) should never overwrite a seeded setting that the user changed afterwards, also not after a new seed version', () => {
        applySeed();
        localStorage.setItem(storageKey('maxDelaySpeedToSync'), '2500'); // gebruiker past aan (SettingsEditor)
        // Een volgende zaadversie: de markeersleutel staat op een oude versie met andere waarden.
        localStorage.setItem(MARKER_KEY, JSON.stringify({ version: 0, values: { ...SEED_VALUES, minDelaySkipToSync: '1000' } }));
        localStorage.setItem(storageKey('minDelaySkipToSync'), '1000');

        applySeed();

        expect(localStorage.getItem('syncPlay-maxDelaySpeedToSync')).toBe('2500');
        // Nog ongewijzigde gezaaide waarde van de oude versie: bijgewerkt naar de nieuwe.
        expect(localStorage.getItem('syncPlay-minDelaySkipToSync')).toBe(SEED_VALUES.minDelaySkipToSync);
        expect(readMarker()?.values).not.toHaveProperty('maxDelaySpeedToSync');
        expect(readMarker()?.version).toBe(SEED_VERSION);

        // Ook als de gebruiker later precies de zaadwaarde terugzet, blijft het zijn waarde.
        localStorage.setItem(storageKey('maxDelaySpeedToSync'), SEED_VALUES.maxDelaySpeedToSync);
        revertSeed();
        expect(localStorage.getItem('syncPlay-maxDelaySpeedToSync')).toBe(SEED_VALUES.maxDelaySpeedToSync);
    });

    it('should treat every existing setting as the user\'s when the marker is unreadable', () => {
        localStorage.setItem(MARKER_KEY, '{kapot');
        localStorage.setItem(storageKey('minDelaySpeedToSync'), '80');

        expect(applySeed()).toBe(false);
        expect(revertSeed()).toBe(false);

        expect(syncPlayKeys()).toEqual({ 'syncPlay-minDelaySpeedToSync': '80' });
    });
});

describe('Jelly Leon Watch Together: terugdraaien (B03-024)', () => {
    it('(b) should leave only user-set syncPlay values in localStorage after "uit"', () => {
        localStorage.setItem(storageKey('speedToSyncDuration'), '3000'); // vooraf door de gebruiker
        localStorage.setItem('syncPlay-useSpeedToSync', 'false'); // upstream-instelling buiten het zaad
        applySeed();
        localStorage.setItem(storageKey('minDelaySkipToSync'), '900'); // na het zaaien door de gebruiker

        expect(revertSeed()).toBe(true);

        expect(syncPlayKeys()).toEqual({
            'syncPlay-speedToSyncDuration': '3000',
            'syncPlay-useSpeedToSync': 'false',
            'syncPlay-minDelaySkipToSync': '900'
        });
        expect(localStorage.getItem(MARKER_KEY)).toBeNull();
        expect(seedLabel()).toBe('user');
    });

    it('should leave a device that was never seeded exactly as it was', () => {
        localStorage.setItem('syncPlay-minDelaySpeedToSync', '80');

        expect(revertSeed()).toBe(false);

        expect(syncPlayKeys()).toEqual({ 'syncPlay-minDelaySpeedToSync': '80' });
        expect(seedLabel()).toBe('user');
    });

    it('should report "none" when nothing is set', () => {
        expect(seedLabel()).toBe('none');
    });
});
