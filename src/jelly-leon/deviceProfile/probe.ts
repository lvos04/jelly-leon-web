/* eslint-disable @typescript-eslint/naming-convention -- API-contractvelden voor ProbeReport (F5.5.2) zijn snake_case */
import type {
    ClientRole,
    ColorGamut,
    HdrMetadataType,
    ProbeConfig,
    ProbeLayout,
    ProbeReport,
    ProbeResult,
    TransferFunction
} from './types';

export const PROBE_SUITE_VERSION = '1.0';
export const PROBE_TIMEOUT_MS = 2000;
export const MAX_PROBE_RESULTS = 200;

interface VideoMatrixEntry {
    contentType: string;
    width: number;
    height: number;
    framerate: number;
    bitrate: number;
    hdrMetadataType?: HdrMetadataType;
    colorGamut?: ColorGamut;
    transferFunction?: TransferFunction;
}

interface AudioMatrixEntry {
    contentType: string;
    channels: string;
    spatialRendering?: boolean;
}

const VIDEO_PROBE_MATRIX: readonly VideoMatrixEntry[] = [
    { contentType: 'video/mp4; codecs="avc1.640028"', width: 1920, height: 1080, framerate: 24, bitrate: 10_000_000, colorGamut: 'srgb', transferFunction: 'srgb' },
    { contentType: 'video/mp4; codecs="hvc1.1.4.L123"', width: 1920, height: 1080, framerate: 24, bitrate: 15_000_000, colorGamut: 'srgb', transferFunction: 'srgb' },
    { contentType: 'video/mp4; codecs="hvc1.2.4.L153"', width: 3840, height: 2160, framerate: 23.976, bitrate: 40_000_000, hdrMetadataType: 'smpteSt2086', colorGamut: 'rec2020', transferFunction: 'pq' },
    { contentType: 'video/mp4; codecs="hvc1.2.4.L153"', width: 3840, height: 2160, framerate: 23.976, bitrate: 40_000_000, hdrMetadataType: 'smpteSt2094-40', colorGamut: 'rec2020', transferFunction: 'pq' },
    { contentType: 'video/mp4; codecs="hvc1.2.4.L153"', width: 3840, height: 2160, framerate: 23.976, bitrate: 40_000_000, hdrMetadataType: 'smpteSt2086', colorGamut: 'rec2020', transferFunction: 'hlg' },
    { contentType: 'video/mp4; codecs="dvh1.05.06"', width: 3840, height: 2160, framerate: 23.976, bitrate: 40_000_000, hdrMetadataType: 'smpteSt2094-10', colorGamut: 'rec2020', transferFunction: 'pq' },
    { contentType: 'video/mp4; codecs="dvh1.08.06"', width: 3840, height: 2160, framerate: 23.976, bitrate: 40_000_000, hdrMetadataType: 'smpteSt2086', colorGamut: 'rec2020', transferFunction: 'pq' },
    { contentType: 'video/webm; codecs="vp09.02.10.10.01.09.16.09.01"', width: 3840, height: 2160, framerate: 23.976, bitrate: 30_000_000, hdrMetadataType: 'smpteSt2086', colorGamut: 'rec2020', transferFunction: 'pq' },
    { contentType: 'video/mp4; codecs="av01.0.15M.08"', width: 1920, height: 1080, framerate: 24, bitrate: 15_000_000, colorGamut: 'srgb', transferFunction: 'srgb' },
    { contentType: 'video/mp4; codecs="av01.0.15M.10"', width: 3840, height: 2160, framerate: 23.976, bitrate: 30_000_000, hdrMetadataType: 'smpteSt2086', colorGamut: 'rec2020', transferFunction: 'pq' },
    { contentType: 'video/mp4; codecs="dav1.10.06"', width: 3840, height: 2160, framerate: 23.976, bitrate: 30_000_000, hdrMetadataType: 'smpteSt2094-10', colorGamut: 'rec2020', transferFunction: 'pq' }
];

const AUDIO_PROBE_MATRIX: readonly AudioMatrixEntry[] = [
    { contentType: 'audio/mp4; codecs="mp4a.40.2"', channels: '2' },
    { contentType: 'audio/mp4; codecs="ac-3"', channels: '6' },
    { contentType: 'audio/mp4; codecs="ec-3"', channels: '6', spatialRendering: true },
    { contentType: 'audio/mp4; codecs="opus"', channels: '6' },
    { contentType: 'audio/mp4; codecs="flac"', channels: '6' },
    { contentType: 'audio/mp4; codecs="dts-"', channels: '6' },
    { contentType: 'audio/mp4; codecs="mlpa"', channels: '8', spatialRendering: true }
];

const DV_CANPLAY_CODECS: readonly string[] = [
    'video/mp4; codecs="dvh1.05.06"',
    'video/mp4; codecs="dvh1.08.06"',
    'video/mp4; codecs="dav1.10.06"'
];

const PASSTHROUGH_CODEC_PROBES: ReadonlyArray<{ codec: string, mime: string }> = [
    { codec: 'ac3', mime: 'audio/mp4; codecs="ac-3"' },
    { codec: 'eac3', mime: 'audio/mp4; codecs="ec-3"' },
    { codec: 'dts', mime: 'video/mp4; codecs="dts-"' },
    { codec: 'dts', mime: 'video/mp4; codecs="dts+"' },
    { codec: 'truehd', mime: 'audio/mp4; codecs="mlpa"' }
];

function toProbeVideoConfig(entry: VideoMatrixEntry): ProbeConfig {
    const config: ProbeConfig = {
        type: 'media-source',
        content_type: entry.contentType,
        width: entry.width,
        height: entry.height,
        framerate: entry.framerate,
        bitrate: entry.bitrate
    };
    if (entry.hdrMetadataType) config.hdr_metadata_type = entry.hdrMetadataType;
    if (entry.colorGamut) config.color_gamut = entry.colorGamut;
    if (entry.transferFunction) config.transfer_function = entry.transferFunction;
    return config;
}

function toProbeAudioConfig(entry: AudioMatrixEntry): ProbeConfig {
    const config: ProbeConfig = {
        type: 'media-source',
        content_type: entry.contentType,
        channels: entry.channels
    };
    if (entry.spatialRendering !== undefined) config.spatial_rendering = entry.spatialRendering;
    return config;
}

function matchMediaBool(query: string): boolean | undefined {
    try {
        if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
            return Boolean(window.matchMedia(query).matches);
        }
    } catch {
        // Oude browsers of geblokkeerde matchMedia.
    }
    return undefined;
}

function probeColorGamut(): 'rec2020' | 'p3' | 'srgb' | undefined {
    for (const gamut of [ 'rec2020', 'p3', 'srgb' ] as const) {
        if (matchMediaBool(`(color-gamut: ${gamut})`)) return gamut;
    }
    return undefined;
}

function probeScreenPixels(): { widthPx?: number, heightPx?: number } {
    try {
        if (typeof window === 'undefined' || !window.screen) return {};
        const rawDpr = window.devicePixelRatio;
        const dpr = typeof rawDpr === 'number' && Number.isFinite(rawDpr) ? rawDpr : 1;
        const w = Math.floor((window.screen.width || 0) * dpr);
        const h = Math.floor((window.screen.height || 0) * dpr);
        return {
            widthPx: w > 0 && Number.isFinite(w) ? Math.min(65535, w) : undefined,
            heightPx: h > 0 && Number.isFinite(h) ? Math.min(65535, h) : undefined
        };
    } catch {
        // Negeer onleesbare screen-eigenschappen.
        return {};
    }
}

function probeDisplay(): ProbeReport['display'] {
    const display: NonNullable<ProbeReport['display']> = {};
    const drHigh = matchMediaBool('(dynamic-range: high)');
    if (drHigh !== undefined) display.dynamic_range_high = drHigh;
    const vdrHigh = matchMediaBool('(video-dynamic-range: high)');
    if (vdrHigh !== undefined) display.video_dynamic_range_high = vdrHigh;

    const gamut = probeColorGamut();
    if (gamut) display.color_gamut = gamut;

    const screen = probeScreenPixels();
    if (screen.widthPx !== undefined) display.width_px = screen.widthPx;
    if (screen.heightPx !== undefined) display.height_px = screen.heightPx;

    return Object.keys(display).length ? display : undefined;
}

function probeCanPlay(videoEl: HTMLVideoElement | null, mime: string): boolean {
    if (!videoEl || typeof videoEl.canPlayType !== 'function') return false;
    try {
        return videoEl.canPlayType(mime).replace(/no/, '').length > 0;
    } catch {
        return false;
    }
}

function probeAudioMaxChannels(): number | undefined {
    try {
        const win = typeof window !== 'undefined' ?
            window as { AudioContext?: typeof AudioContext, webkitAudioContext?: typeof AudioContext } :
            undefined;
        const AudioCtx = win?.AudioContext || win?.webkitAudioContext;
        if (!AudioCtx) return undefined;
        const ctx = new AudioCtx();
        const count = ctx?.destination?.maxChannelCount;
        if (typeof ctx?.close === 'function') {
            Promise.resolve(ctx.close()).catch(() => undefined);
        }
        if (typeof count === 'number' && Number.isFinite(count) && count >= 0) {
            return Math.min(64, Math.floor(count));
        }
    } catch {
        // AudioContext kan door autoplay-/testbeleid weigeren.
    }
    return undefined;
}

function probeAudio(videoEl: HTMLVideoElement | null): ProbeReport['audio'] {
    const audio: NonNullable<ProbeReport['audio']> = {};
    const maxChannelCount = probeAudioMaxChannels();
    if (maxChannelCount !== undefined) {
        audio.max_channel_count = maxChannelCount;
    }

    const passthrough = new Set<string>();
    for (const item of PASSTHROUGH_CODEC_PROBES) {
        if (probeCanPlay(videoEl, item.mime)) {
            passthrough.add(item.codec);
        }
    }
    if (passthrough.size > 0) {
        audio.passthrough = Array.from(passthrough).slice(0, 32);
    }

    return Object.keys(audio).length ? audio : undefined;
}

function probeSubtitles(): ProbeReport['subtitles'] {
    let canvas2d = false;
    try {
        if (typeof document !== 'undefined') {
            const canvas = document.createElement('canvas');
            canvas2d = typeof canvas.getContext === 'function' && canvas.getContext('2d') != null;
        }
    } catch {
        canvas2d = false;
    }
    const libass = typeof WebAssembly !== 'undefined';
    return { canvas2d, libass };
}

async function runDecodingInfoCheck(
    mc: MediaCapabilities,
    nativeConfig: MediaDecodingConfiguration,
    reportConfig: ProbeConfig
): Promise<ProbeResult> {
    try {
        const info = await mc.decodingInfo(nativeConfig);
        const result: ProbeResult = {
            config: reportConfig,
            supported: Boolean(info?.supported),
            method: 'mediaCapabilities'
        };
        if (typeof info?.smooth === 'boolean') result.smooth = info.smooth;
        if (typeof info?.powerEfficient === 'boolean') result.power_efficient = info.powerEfficient;
        return result;
    } catch {
        return {
            config: reportConfig,
            supported: false,
            method: 'mediaCapabilities'
        };
    }
}

function createMediaCapabilitiesTasks(mc: MediaCapabilities): Promise<ProbeResult>[] {
    const tasks: Promise<ProbeResult>[] = [];
    for (const entry of VIDEO_PROBE_MATRIX) {
        const nativeCfg: MediaDecodingConfiguration = {
            type: 'media-source',
            video: {
                contentType: entry.contentType,
                width: entry.width,
                height: entry.height,
                framerate: entry.framerate,
                bitrate: entry.bitrate,
                ...(entry.hdrMetadataType ? { hdrMetadataType: entry.hdrMetadataType } : {}),
                ...(entry.colorGamut ? { colorGamut: entry.colorGamut } : {}),
                ...(entry.transferFunction ? { transferFunction: entry.transferFunction } : {})
            }
        };
        tasks.push(runDecodingInfoCheck(mc, nativeCfg, toProbeVideoConfig(entry)));
    }
    for (const entry of AUDIO_PROBE_MATRIX) {
        const nativeCfg: MediaDecodingConfiguration = {
            type: 'media-source',
            audio: {
                contentType: entry.contentType,
                channels: entry.channels,
                ...(entry.spatialRendering !== undefined ? { spatialRendering: entry.spatialRendering } : {})
            }
        };
        tasks.push(runDecodingInfoCheck(mc, nativeCfg, toProbeAudioConfig(entry)));
    }
    return tasks;
}

/** Bepaalt de actieve layout binnen de vijf toegestane waarden van ProbeReport. */
export function detectProbeLayout(nativeShell?: unknown): ProbeLayout {
    try {
        const shellHost = (nativeShell as { AppHost?: { getDefaultLayout?: () => unknown } } | undefined)?.AppHost;
        const nativeLayout = shellHost?.getDefaultLayout?.();
        if (nativeLayout === 'tv' || nativeLayout === 'desktop' || nativeLayout === 'mobile') {
            return nativeLayout;
        }
    } catch {
        // Negeer fout in externe NativeShell.
    }
    try {
        if (typeof window !== 'undefined' && window.localStorage) {
            const saved = window.localStorage.getItem('layout');
            if (saved === 'desktop-legacy') return 'legacy';
            if (saved === 'tv') return 'tv';
            if (saved === 'mobile') return 'mobile';
        }
    } catch {
        // Opslag onleesbaar: val terug op modern.
    }
    return 'modern';
}

/**
 * Meet de mogelijkheden van deze browser/client binnen uiterlijk `timeoutMs` (standaard 2 s).
 * De uitkomst volgt `ProbeReport` exact (geen onbekende velden, hooguit 200 resultaten).
 */
export async function collectProbeReport(opts: {
    clientName: string;
    clientVersion: string;
    role: ClientRole;
    layout: ProbeLayout;
    timeoutMs?: number;
}): Promise<ProbeReport> {
    const budgetMs = Math.max(50, Math.min(PROBE_TIMEOUT_MS, opts.timeoutMs ?? PROBE_TIMEOUT_MS));
    const videoEl = typeof document !== 'undefined' ? document.createElement('video') : null;
    const syncResults: ProbeResult[] = [];

    for (const mime of DV_CANPLAY_CODECS) {
        syncResults.push({
            config: { type: 'file', content_type: mime },
            supported: probeCanPlay(videoEl, mime),
            method: 'canPlayType'
        });
    }

    const mc = typeof navigator !== 'undefined' ? navigator.mediaCapabilities : undefined; /* eslint-disable-line compat/compat */
    const mcResults: ProbeResult[] = [];
    if (mc && typeof mc.decodingInfo === 'function') {
        const tasks = createMediaCapabilitiesTasks(mc).map(task =>
            task.then(res => {
                mcResults.push(res);
            })
        );
        await new Promise<void>(resolve => {
            let done = false;
            const finish = () => {
                if (!done) {
                    done = true;
                    clearTimeout(timer);
                    resolve();
                }
            };
            const timer = setTimeout(finish, budgetMs);
            Promise.all(tasks).then(finish, finish);
        });
    }

    const results = [ ...mcResults, ...syncResults ].slice(0, MAX_PROBE_RESULTS);
    const display = probeDisplay();
    const audio = probeAudio(videoEl);
    const subtitles = probeSubtitles();

    const report: ProbeReport = {
        suite_version: PROBE_SUITE_VERSION,
        client: {
            name: (opts.clientName || 'Jellyfin Web').slice(0, 64),
            version: (opts.clientVersion || '12.4.0').slice(0, 64),
            role: opts.role,
            layout: opts.layout
        },
        results,
        ...(display ? { display } : {}),
        ...(audio ? { audio } : {}),
        subtitles,
        measured_at: new Date().toISOString()
    };
    return report;
}
/* eslint-enable @typescript-eslint/naming-convention */
