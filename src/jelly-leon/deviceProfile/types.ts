/* eslint-disable @typescript-eslint/naming-convention -- JSON-contractvelden van module Devices (F5.5.1/F5.5.2) zijn snake_case of PascalCase */
import type { ApiClient } from 'jellyfin-apiclient';

export type ClientRole =
    | 'jelly_leon_web'
    | 'jelly_leon_app'
    | 'official_app_serverweb'
    | 'stock_native'
    | 'unknown';

export type ProbeLayout = 'modern' | 'legacy' | 'tv' | 'desktop' | 'mobile';

export type ProbeMethod =
    | 'mediaCapabilities'
    | 'canPlayType'
    | 'isTypeSupported'
    | 'MediaCodecList'
    | 'AudioCapabilities';

export type HdrMetadataType = 'smpteSt2086' | 'smpteSt2094-10' | 'smpteSt2094-40';
export type ColorGamut = 'srgb' | 'p3' | 'rec2020';
export type TransferFunction = 'srgb' | 'pq' | 'hlg';

export interface ProbeConfig {
    type?: 'media-source' | 'file';
    content_type?: string;
    width?: number;
    height?: number;
    framerate?: number;
    bitrate?: number;
    hdr_metadata_type?: HdrMetadataType;
    color_gamut?: ColorGamut;
    transfer_function?: TransferFunction;
    channels?: string;
    spatial_rendering?: boolean;
}

export interface ProbeResult {
    config: ProbeConfig;
    supported: boolean;
    smooth?: boolean;
    power_efficient?: boolean;
    method: ProbeMethod;
}

export interface ProbeReport {
    suite_version: string;
    client?: {
        name?: string;
        version?: string;
        role?: ClientRole;
        layout?: ProbeLayout;
    };
    results: ProbeResult[];
    display?: {
        dynamic_range_high?: boolean;
        video_dynamic_range_high?: boolean;
        color_gamut?: ColorGamut;
        width_px?: number;
        height_px?: number;
    };
    audio?: {
        max_channel_count?: number;
        passthrough?: string[];
    };
    subtitles?: {
        canvas2d?: boolean;
        libass?: boolean;
    };
    measured_at: string;
}

export interface CombinationScope {
    container?: string | null;
    video_codec?: string | null;
    video_profile?: string | null;
    video_range?: string | null;
    dv_profile?: number | null;
    audio_codec?: string | null;
    audio_channels?: number | null;
    subtitle_format?: string | null;
    max_height?: number | null;
}

export type RuleConditionOperator =
    | 'Equals'
    | 'NotEquals'
    | 'LessThanEqual'
    | 'GreaterThanEqual'
    | 'EqualsAny';

export interface RuleCodecCondition {
    Condition: RuleConditionOperator;
    Property: string;
    Value: string;
    IsRequired?: boolean;
}

export interface RuleOptions {
    supportsHdr10?: boolean;
    supportsHlg?: boolean;
    supportsDolbyVision?: boolean;
    supportsDts?: boolean;
    supportsTrueHd?: boolean;
    enablePgsRender?: boolean;
    maxAudioChannels?: number;
}

export interface RuleEffect {
    direct_play?: 'deny' | 'allow';
    prefer?: 'remux' | 'audio_transcode' | 'video_transcode';
    options?: RuleOptions;
    codec_conditions?: RuleCodecCondition[];
}

export type RuleState =
    | 'waargenomen'
    | 'voorgesteld'
    | 'bevestigd'
    | 'actief'
    | 'ingetrokken'
    | 'te_herbevestigen';

export interface AdviceRule {
    rule_id: string;
    kind: 'restrict' | 'enable';
    scope: CombinationScope;
    effect: RuleEffect;
    state: RuleState;
    source: string;
    evidence_count?: number;
    decided_role?: 'user' | 'admin' | null;
    decided_at?: string | null;
    etag?: string;
}

export interface AdviceResponse {
    device_id: string;
    advice_version: number;
    advice_active: boolean;
    role: ClientRole;
    rules: AdviceRule[];
    options: RuleOptions;
    probe_requested: boolean;
    server_correction?: boolean;
}

export interface DirectPlayProfileLike {
    Container?: string;
    Type?: string;
    VideoCodec?: string;
    AudioCodec?: string;
    [key: string]: unknown;
}

export interface ProfileConditionLike {
    Condition: string;
    Property: string;
    Value: string;
    IsRequired?: boolean;
}

export interface CodecProfileLike {
    Type: string;
    Codec?: string;
    Container?: string;
    SubContainer?: string;
    Conditions: ProfileConditionLike[];
    ApplyConditions?: ProfileConditionLike[];
    [key: string]: unknown;
}

export interface SubtitleProfileLike {
    Format?: string;
    Container?: string;
    Method?: string;
    [key: string]: unknown;
}

export interface DeviceProfileLike {
    DirectPlayProfiles?: DirectPlayProfileLike[];
    TranscodingProfiles?: Record<string, unknown>[];
    ContainerProfiles?: CodecProfileLike[];
    CodecProfiles?: CodecProfileLike[];
    SubtitleProfiles?: SubtitleProfileLike[];
    ResponseProfiles?: Record<string, unknown>[];
    [key: string]: unknown;
}

export type ProfileBuilderFn = (options?: Record<string, unknown>) => DeviceProfileLike;

export type ApiClientLike = Pick<ApiClient, 'fetch' | 'getUrl'> & {
    accessToken?: () => string | null | undefined;
    appName?: () => string | null | undefined;
    appVersion?: () => string | null | undefined;
    deviceId?: () => string | null | undefined;
    serverId?: () => string | null | undefined;
};

export interface DeviceProfileHookContext {
    item?: { ServerId?: string } | null;
    profileBuilder?: ProfileBuilderFn;
    buildProfile?: (builder?: ProfileBuilderFn) => DeviceProfileLike;
    nativeShell?: unknown;
    appVersion?: string;
    getApiClient?: () => ApiClientLike | null | undefined;
}
/* eslint-enable @typescript-eslint/naming-convention */
