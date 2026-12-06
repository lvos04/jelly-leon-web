import { describe, expect, it } from 'vitest';

import { asDeviceApiError, DeviceApiError, loadDevice } from './api';
import { fakeApiClient, response } from './testUtils';

/** Zo ziet een DeviceApiError eruit in de ES5-productiebuild: een gewone Error zonder het eigen prototype. */
function es5Error(status: number, code: string) {
    return Object.assign(new Error(code), { name: 'DeviceApiError', status, code });
}

describe('Jelly Leon: foutherkenning "Dit apparaat" zonder instanceof (ES5-build)', () => {
    it('herkent de fout ook zonder het eigen prototype, en niets anders', () => {
        expect(asDeviceApiError(new DeviceApiError(409, 'decision_exists'))?.code).toBe('decision_exists');
        expect(asDeviceApiError(es5Error(404, 'request_failed'))?.status).toBe(404);
        expect(asDeviceApiError(new Error('x'))).toBeUndefined();
        expect(asDeviceApiError(response(404))).toBeUndefined();
        expect(asDeviceApiError(null)).toBeUndefined();
    });

    it('(g) een 404 met lege body (stock-server) is "module uit", geen fout', async () => {
        const empty = { ...response(404), json: () => Promise.reject(new SyntaxError('leeg')) } as Response;
        const { apiClient } = fakeApiClient(() => empty);
        expect(await loadDevice(apiClient)).toEqual({ kind: 'absent' });
    });
});
