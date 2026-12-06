import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
    clearOfficialAppAdviceOptIn,
    isOfficialAppAdviceEnabled,
    resolveClientRole,
    setOfficialAppAdviceOptIn
} from './role';

beforeEach(() => {
    localStorage.clear();
    clearOfficialAppAdviceOptIn();
});

afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    clearOfficialAppAdviceOptIn();
});

describe('Jelly Leon: rolbepaling en opt-in (B03-065, F5.3.3)', () => {
    it('herkent Jelly Leon-web zonder NativeShell', () => {
        expect(resolveClientRole()).toBe('jelly_leon_web');
        expect(resolveClientRole(null)).toBe('jelly_leon_web');
    });

    it('herkent Jelly Leon-app alleen bij eigen booleaanse eigenschap jellyLeonBuild === true', () => {
        expect(resolveClientRole({ jellyLeonBuild: true })).toBe('jelly_leon_app');

        const inherited = Object.create({ jellyLeonBuild: true });
        expect(resolveClientRole(inherited)).toBe('official_app_serverweb');
        expect(resolveClientRole({ jellyLeonBuild: false })).toBe('official_app_serverweb');
        expect(resolveClientRole({ jellyLeonBuild: 'true' })).toBe('official_app_serverweb');
        expect(resolveClientRole({ jellyLeonBuild: 1 })).toBe('official_app_serverweb');
        expect(resolveClientRole({})).toBe('official_app_serverweb');
    });

    it('houdt opt-in standaard uit zonder naar localStorage te schrijven', () => {
        const before = localStorage.length;
        expect(isOfficialAppAdviceEnabled('dev-1')).toBe(false);
        expect(localStorage.length).toBe(before);
    });

    it('zet en wist opt-in per apparaat en blijft fail-closed bij opslagfouten', () => {
        setOfficialAppAdviceOptIn(true, 'dev-1');
        expect(isOfficialAppAdviceEnabled('dev-1')).toBe(true);
        expect(isOfficialAppAdviceEnabled('dev-2')).toBe(false);

        setOfficialAppAdviceOptIn(false, 'dev-1');
        expect(isOfficialAppAdviceEnabled('dev-1')).toBe(false);

        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
            throw new Error('storage blocked');
        });
        expect(isOfficialAppAdviceEnabled('dev-9')).toBe(false);
    });
});
