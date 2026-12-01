import { beforeEach, describe, expect, it, vi } from 'vitest';

import PlaybackCore from 'plugins/syncPlay/core/PlaybackCore';

import { applySeed, storageKey } from 'plugins/jellyLeon/watchTogether/seed';

/**
 * (e) De echte upstream-`PlaybackCore.syncPlaybackTime` met de gezaaide waarden: de afspeelsnelheid komt nooit boven
 * 1,3× (M9), voor elke achterstand of voorsprong. Ter vergelijking haalt dezelfde kern met de upstream-standaarden
 * (60/3000/1000 ms) veel hogere snelheden.
 */
function maxRate(): number {
    const rates: number[] = [];
    const wrapper = {
        hasPlaybackRate: () => true,
        setPlaybackRate: (rate: number) => rates.push(rate),
        localSeek: vi.fn()
    };
    const manager = {
        getTimeSyncCore: () => ({ localDateToRemote: (d: Date) => d }),
        isPlaybackActive: () => true,
        getQueueCore: () => ({ getCurrentPlaylistItemId: () => 'p1' }),
        getPlayerWrapper: () => wrapper,
        showSyncIcon: vi.fn(),
        clearSyncIcon: vi.fn()
    };
    const core = new PlaybackCore();
    core.init(manager);
    let t = Date.now();
    for (let diff = -6000; diff <= 6000; diff += 5) {
        t += 10_000; // ruim boven de drempel "Avoid overloading the browser"
        const now = new Date(t);
        core.lastCommand = { Command: 'Unpause', PlaylistItemId: 'p1', PositionTicks: 0, When: now };
        core.syncEnabled = true;
        // diff = (serverpositie - eigen positie); de serverpositie is hier 0.
        core.syncPlaybackTime({ currentTime: now, currentPosition: -diff });
        clearTimeout(core.syncTimeout ?? undefined);
    }
    return Math.max(...rates);
}

beforeEach(() => {
    localStorage.clear();
    vi.spyOn(console, 'log').mockImplementation(() => { /* stil in de test */ });
    vi.spyOn(console, 'debug').mockImplementation(() => { /* stil in de test */ });
});

describe('Jelly Leon Watch Together: snelheidsgrens met het zaad (M9)', () => {
    it('(e) should never set a playback rate above 1.3 with the seeded values and correction on', () => {
        applySeed();
        localStorage.setItem(storageKey('enableSyncCorrection'), 'true');

        const rate = maxRate();

        expect(rate).toBeGreaterThan(1);
        expect(rate).toBeLessThanOrEqual(1.3);
    });

    it('should show that the upstream defaults alone exceed 1.3 (the seed is what limits the rate)', () => {
        localStorage.setItem(storageKey('enableSyncCorrection'), 'true');

        expect(maxRate()).toBeGreaterThan(1.3);
    });
});
