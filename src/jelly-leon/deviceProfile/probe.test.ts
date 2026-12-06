/* eslint-disable @typescript-eslint/naming-convention -- ProbeReport gebruikt snake_case contractvelden */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MAX_PROBE_BYTES, sendProbeReport, utf8ByteLength } from './api';
import { collectProbeReport, detectProbeLayout, MAX_PROBE_RESULTS, PROBE_SUITE_VERSION } from './probe';
import type { ProbeReport } from './types';

const ALLOWED_TOP_KEYS = new Set([ 'suite_version', 'client', 'results', 'display', 'audio', 'subtitles', 'measured_at' ]);
const ALLOWED_CLIENT_KEYS = new Set([ 'name', 'version', 'role', 'layout' ]);
const ALLOWED_RESULT_KEYS = new Set([ 'config', 'supported', 'smooth', 'power_efficient', 'method' ]);
const ALLOWED_CONFIG_KEYS = new Set([
    'type', 'content_type', 'width', 'height', 'framerate', 'bitrate',
    'hdr_metadata_type', 'color_gamut', 'transfer_function', 'channels', 'spatial_rendering'
]);
const ALLOWED_DISPLAY_KEYS = new Set([ 'dynamic_range_high', 'video_dynamic_range_high', 'color_gamut', 'width_px', 'height_px' ]);
const ALLOWED_AUDIO_KEYS = new Set([ 'max_channel_count', 'passthrough' ]);
const ALLOWED_SUBTITLE_KEYS = new Set([ 'canvas2d', 'libass' ]);

function keysWithin(obj: Record<string, unknown>, allowed: Set<string>): boolean {
    return Object.keys(obj).every(k => allowed.has(k));
}

beforeEach(() => {
    localStorage.clear();
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    localStorage.clear();
});

describe('Jelly Leon: capability-probe en 64 KiB-grens (B03-065)', () => {
    it('meet MediaCapabilities, matchMedia, canPlayType, AudioContext en ondertitels in geldig schema binnen 2 s', async () => {
        const decodingInfo = vi.fn(async (cfg: MediaDecodingConfiguration) => ({
            supported: cfg.video?.transferFunction === 'pq' || cfg.audio?.contentType?.includes('ec-3') || false,
            smooth: true,
            powerEfficient: true
        }));
        Object.defineProperty(navigator, 'mediaCapabilities', {
            configurable: true,
            value: { decodingInfo }
        });

        vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => ({
            matches: query.includes('dynamic-range: high') || query.includes('p3'),
            media: query,
            onchange: null,
            addListener: vi.fn(),
            removeListener: vi.fn(),
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
            dispatchEvent: vi.fn()
        }));

        const realVideo = document.createElement('video');
        realVideo.canPlayType = vi.fn((mime: string) => (mime.includes('dvh1.05.06') || mime.includes('ec-3') ? 'probably' : ''));
        const realCanvas = document.createElement('canvas');
        realCanvas.getContext = vi.fn(() => ({}) as CanvasRenderingContext2D) as never;
        const createSpy = vi.spyOn(document, 'createElement' as never);
        createSpy.mockImplementation(((tagName: string) => {
            if (tagName === 'video') return realVideo;
            if (tagName === 'canvas') return realCanvas;
            return document.createElement('div');
        }) as never);

        const closeAudio = vi.fn(() => Promise.resolve());
        (window as { AudioContext?: unknown }).AudioContext = vi.fn(() => ({
            destination: { maxChannelCount: 6 },
            close: closeAudio
        }));

        const report = await collectProbeReport({
            clientName: 'Jellyfin Web',
            clientVersion: '12.4.0',
            role: 'jelly_leon_web',
            layout: 'modern'
        });

        expect(report.suite_version).toBe(PROBE_SUITE_VERSION);
        expect(report.measured_at).toContain('T');
        expect(keysWithin(report as unknown as Record<string, unknown>, ALLOWED_TOP_KEYS)).toBe(true);
        expect(keysWithin(report.client as unknown as Record<string, unknown>, ALLOWED_CLIENT_KEYS)).toBe(true);
        expect(keysWithin(report.display as unknown as Record<string, unknown>, ALLOWED_DISPLAY_KEYS)).toBe(true);
        expect(keysWithin(report.audio as unknown as Record<string, unknown>, ALLOWED_AUDIO_KEYS)).toBe(true);
        expect(keysWithin(report.subtitles as unknown as Record<string, unknown>, ALLOWED_SUBTITLE_KEYS)).toBe(true);
        expect(report.results.length).toBeGreaterThan(0);
        expect(report.results.length).toBeLessThanOrEqual(MAX_PROBE_RESULTS);
        for (const r of report.results) {
            expect(keysWithin(r as unknown as Record<string, unknown>, ALLOWED_RESULT_KEYS)).toBe(true);
            expect(keysWithin(r.config as unknown as Record<string, unknown>, ALLOWED_CONFIG_KEYS)).toBe(true);
        }

        expect(decodingInfo).toHaveBeenCalled();
        expect(report.display?.dynamic_range_high).toBe(true);
        expect(report.display?.color_gamut).toBe('p3');
        expect(report.audio?.max_channel_count).toBe(6);
        expect(report.audio?.passthrough).toEqual([ 'eac3' ]);
        expect(report.subtitles?.canvas2d).toBe(true);
        expect(closeAudio).toHaveBeenCalledTimes(1);
        expect(utf8ByteLength(JSON.stringify(report))).toBeLessThanOrEqual(MAX_PROBE_BYTES);
    });

    it('breekt een hangende MediaCapabilities-probe binnen 2 s af en levert toch de synchrone metingen', async () => {
        vi.useFakeTimers();
        Object.defineProperty(navigator, 'mediaCapabilities', {
            configurable: true,
            value: {
                decodingInfo: vi.fn(() => new Promise(() => undefined)) // hangt oneindig
            }
        });

        const promise = collectProbeReport({
            clientName: 'Jellyfin Web',
            clientVersion: '12.4.0',
            role: 'jelly_leon_web',
            layout: 'modern',
            timeoutMs: 2000
        });
        await vi.advanceTimersByTimeAsync(2000);
        const report = await promise;

        expect(report.suite_version).toBe(PROBE_SUITE_VERSION);
        expect(report.results.some(r => r.method === 'canPlayType')).toBe(true);
    });

    it('detecteert de layout binnen de vijf toegestane waarden', () => {
        expect(detectProbeLayout()).toBe('modern');
        localStorage.setItem('layout', 'desktop-legacy');
        expect(detectProbeLayout()).toBe('legacy');
        expect(detectProbeLayout({ AppHost: { getDefaultLayout: () => 'mobile' } })).toBe('mobile');
    });

    it('(negatief e) verstuurt geen proberapport groter dan 64 KiB (65 536 bytes)', async () => {
        const fetchMock = vi.fn(() => Promise.resolve({ status: 202 }));
        const apiClient = {
            getUrl: (path: string) => `https://server/${path}`,
            fetch: fetchMock
        };

        const oversized: ProbeReport = {
            suite_version: '1.0',
            results: Array.from({ length: 200 }, () => ({
                config: { type: 'media-source', content_type: `video/mp4; codecs="${'a'.repeat(300)}"` },
                supported: false,
                method: 'mediaCapabilities'
            })),
            measured_at: '2026-12-06T10:00:00Z'
        };
        expect(utf8ByteLength(JSON.stringify(oversized))).toBeGreaterThan(MAX_PROBE_BYTES);

        const sentOversized = await sendProbeReport(apiClient as never, oversized);
        expect(sentOversized).toBe(false);
        expect(fetchMock).not.toHaveBeenCalled();

        const valid: ProbeReport = {
            suite_version: '1.0',
            results: [ { config: { type: 'file', content_type: 'video/mp4; codecs="dvh1.05.06"' }, supported: false, method: 'canPlayType' } ],
            measured_at: '2026-12-06T10:00:00Z'
        };
        const sentValid = await sendProbeReport(apiClient as never, valid);
        expect(sentValid).toBe(true);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        const req = (fetchMock.mock.calls as unknown[][])[0][0] as { type: string, url: string, headers: Record<string, string> };
        expect(req.type).toBe('PUT');
        expect(req.url).toBe('https://server/media/v1/devices/self/probe');
        expect(req.headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
    });
});
/* eslint-enable @typescript-eslint/naming-convention */
