import type {
    AdviceResponse,
    AdviceRule,
    CodecProfileLike,
    CombinationScope,
    DeviceProfileLike,
    DirectPlayProfileLike,
    ProfileBuilderFn,
    ProfileConditionLike,
    RuleCodecCondition,
    RuleConditionOperator,
    RuleOptions
} from './types';

const BOOL_OPTION_KEYS = [
    'supportsHdr10',
    'supportsHlg',
    'supportsDolbyVision',
    'supportsDts',
    'supportsTrueHd',
    'enablePgsRender'
] as const;

type BoolOptionKey = (typeof BOOL_OPTION_KEYS)[number];

const VALID_OPERATORS = new Set<RuleConditionOperator>([
    'Equals',
    'NotEquals',
    'LessThanEqual',
    'GreaterThanEqual',
    'EqualsAny'
]);

const DOVI_RANGES = [
    'DOVI',
    'DOVIWithHDR10',
    'DOVIWithHLG',
    'DOVIWithSDR',
    'DOVIWithHDR10Plus',
    'DOVIWithEL',
    'DOVIWithELHDR10Plus',
    'DOVIInvalid'
];

export function isConfirmedEnableRule(rule: AdviceRule | null | undefined): rule is AdviceRule {
    return Boolean(
        rule
        && rule.kind === 'enable'
        && (rule.state === 'bevestigd' || rule.state === 'actief')
        && (rule.decided_role === 'user' || rule.decided_role === 'admin')
    );
}

export function isActiveRestrictRule(rule: AdviceRule | null | undefined): rule is AdviceRule {
    return Boolean(
        rule
        && rule.kind === 'restrict'
        && (rule.state === 'actief' || rule.state === 'bevestigd')
    );
}

function minPositiveInt(current: number | undefined, candidate: unknown): number | undefined {
    if (typeof candidate !== 'number' || !Number.isInteger(candidate) || candidate < 1 || candidate > 16) {
        return current;
    }
    return current === undefined ? candidate : Math.min(current, candidate);
}

function collectBoolFlags(opts: RuleOptions, targetValue: boolean, bucket: Set<BoolOptionKey>): void {
    for (const key of BOOL_OPTION_KEYS) {
        if (opts[key] === targetValue) bucket.add(key);
    }
}

/**
 * Bepaalt de effectieve optie-aanpassingen uit een adviesantwoord:
 * - verruimende opties (`true`) mogen UITSLUITEND vanuit een bevestigde `enable`-regel (I1/I2);
 * - beperkende opties (`false` en `maxAudioChannels`) mogen altijd en winnen altijd van verruiming.
 */
export function extractEffectiveOptions(advice: AdviceResponse): RuleOptions {
    const confirmedEnable = new Set<BoolOptionKey>();
    const restrictFalse = new Set<BoolOptionKey>();
    let maxAudioChannels: number | undefined;

    for (const rule of advice.rules ?? []) {
        const opts = rule?.effect?.options;
        if (!opts || typeof opts !== 'object') continue;
        if (isConfirmedEnableRule(rule)) {
            collectBoolFlags(opts, true, confirmedEnable);
        } else if (isActiveRestrictRule(rule)) {
            collectBoolFlags(opts, false, restrictFalse);
            maxAudioChannels = minPositiveInt(maxAudioChannels, opts.maxAudioChannels);
        }
    }

    if (advice.options && typeof advice.options === 'object') {
        collectBoolFlags(advice.options, false, restrictFalse);
        maxAudioChannels = minPositiveInt(maxAudioChannels, advice.options.maxAudioChannels);
    }

    const effective: RuleOptions = {};
    for (const key of BOOL_OPTION_KEYS) {
        if (restrictFalse.has(key)) effective[key] = false;
        else if (confirmedEnable.has(key)) effective[key] = true;
    }
    if (maxAudioChannels !== undefined) {
        effective.maxAudioChannels = maxAudioChannels;
    }
    return effective;
}

function splitCsv(value: string | undefined): string[] {
    return (value ?? '')
        .split(',')
        .map(part => part.trim())
        .filter(Boolean);
}

function matchesCsv(csv: string | undefined, target: string): boolean {
    const needle = target.toLowerCase();
    return splitCsv(csv).some(item => item.toLowerCase() === needle);
}

function cloneProfile(profile: DeviceProfileLike): DeviceProfileLike {
    return {
        ...profile,
        DirectPlayProfiles: (profile.DirectPlayProfiles ?? []).map(p => ({ ...p })),
        TranscodingProfiles: (profile.TranscodingProfiles ?? []).map(p => ({ ...p })),
        ContainerProfiles: (profile.ContainerProfiles ?? []).map(p => ({
            ...p,
            Conditions: (p.Conditions ?? []).map(c => ({ ...c }))
        })),
        CodecProfiles: (profile.CodecProfiles ?? []).map(p => ({
            ...p,
            Conditions: (p.Conditions ?? []).map(c => ({ ...c })),
            ...(p.ApplyConditions ? { ApplyConditions: p.ApplyConditions.map(c => ({ ...c })) } : {})
        })),
        SubtitleProfiles: (profile.SubtitleProfiles ?? []).map(p => ({ ...p }))
    };
}

function splitContainerIfNeeded(entry: DirectPlayProfileLike, container?: string): DirectPlayProfileLike[] {
    if (!container) return [ entry ];
    const containers = splitCsv(entry.Container);
    if (containers.length <= 1) return [ entry ];
    const needle = container.toLowerCase();
    const remaining = containers.filter(c => c.toLowerCase() !== needle).join(',');
    return [ { ...entry, Container: remaining }, { ...entry, Container: container } ];
}

function filterAudioDirectPlayEntry(entry: DirectPlayProfileLike, blocked: Set<string>): DirectPlayProfileLike[] {
    if (entry.AudioCodec) {
        const remaining = splitCsv(entry.AudioCodec).filter(c => !blocked.has(c.toLowerCase()));
        return remaining.length > 0 ? [ { ...entry, AudioCodec: remaining.join(',') } ] : [];
    }
    if (!entry.Container) return [ entry ];
    const remainingContainers = splitCsv(entry.Container).filter(c => !blocked.has(c.toLowerCase()));
    return remainingContainers.length > 0 ? [ { ...entry, Container: remainingContainers.join(',') } ] : [];
}

function shouldModifyVideoEntry(
    entry: DirectPlayProfileLike,
    field: 'AudioCodec' | 'VideoCodec',
    blocked: Set<string>,
    container?: string,
    otherCodecFilter?: { field: 'AudioCodec' | 'VideoCodec', value: string }
): boolean {
    if (entry.Type !== 'Video') return false;
    if (container && !matchesCsv(entry.Container, container)) return false;
    if (otherCodecFilter && !matchesCsv(entry[otherCodecFilter.field], otherCodecFilter.value)) return false;
    return splitCsv(entry[field]).some(c => blocked.has(c.toLowerCase()));
}

function filterEntryCodec(
    entry: DirectPlayProfileLike,
    field: 'AudioCodec' | 'VideoCodec',
    blocked: Set<string>,
    container?: string
): DirectPlayProfileLike[] {
    const pieces = splitContainerIfNeeded(entry, container);
    if (pieces.length === 1) {
        const filtered = splitCsv(entry[field]).filter(c => !blocked.has(c.toLowerCase()));
        return filtered.length > 0 ? [ { ...entry, [field]: filtered.join(',') } ] : [];
    }
    const [ rest, isolated ] = pieces;
    const filtered = splitCsv(isolated[field]).filter(c => !blocked.has(c.toLowerCase()));
    return filtered.length > 0 ? [ rest, { ...isolated, [field]: filtered.join(',') } ] : [ rest ];
}

function removeCodecFromDirectPlay(
    profile: DeviceProfileLike,
    field: 'AudioCodec' | 'VideoCodec',
    codecs: string[],
    container?: string,
    otherCodecFilter?: { field: 'AudioCodec' | 'VideoCodec', value: string }
): void {
    const blocked = new Set(codecs.map(c => c.toLowerCase()));
    const next: DirectPlayProfileLike[] = [];

    for (const entry of profile.DirectPlayProfiles ?? []) {
        if (entry.Type === 'Audio' && field === 'AudioCodec' && !container) {
            next.push(...filterAudioDirectPlayEntry(entry, blocked));
            continue;
        }
        if (!shouldModifyVideoEntry(entry, field, blocked, container, otherCodecFilter)) {
            next.push(entry);
            continue;
        }
        next.push(...filterEntryCodec(entry, field, blocked, container));
    }

    profile.DirectPlayProfiles = next;
}

function removeContainerFromDirectPlay(profile: DeviceProfileLike, container: string): void {
    const needle = container.toLowerCase();
    const next: DirectPlayProfileLike[] = [];
    for (const entry of profile.DirectPlayProfiles ?? []) {
        if (entry.Type !== 'Video') {
            next.push(entry);
            continue;
        }
        const remaining = splitCsv(entry.Container).filter(c => c.toLowerCase() !== needle);
        if (remaining.length > 0) {
            next.push({ ...entry, Container: remaining.join(',') });
        }
    }
    profile.DirectPlayProfiles = next;
}

function removeSubtitleFormats(profile: DeviceProfileLike, formats: string[], container?: string): void {
    const blocked = new Set(formats.map(f => f.toLowerCase()));
    profile.SubtitleProfiles = (profile.SubtitleProfiles ?? []).filter(sub => {
        const format = (sub.Format ?? '').toLowerCase();
        if (!blocked.has(format)) return true;
        if (container && (sub.Container ?? '').toLowerCase() !== container.toLowerCase()) return true;
        return false;
    });
}

function buildScopeApplyConditions(scope?: CombinationScope): ProfileConditionLike[] {
    if (!scope) return [];
    const apply: ProfileConditionLike[] = [];
    if (scope.video_profile) {
        apply.push({ Condition: 'Equals', Property: 'VideoProfile', Value: scope.video_profile, IsRequired: false });
    }
    if (typeof scope.max_height === 'number' && Number.isFinite(scope.max_height)) {
        apply.push({ Condition: 'LessThanEqual', Property: 'Height', Value: String(scope.max_height), IsRequired: false });
    }
    return apply;
}

function canNarrowCodecProfile(cp: CodecProfileLike, codecFilter?: string, containerFilter?: string): boolean {
    if (cp.Type !== 'Video') return false;
    if (codecFilter && cp.Codec?.toLowerCase() !== codecFilter) return false;
    if (containerFilter && cp.Container && !matchesCsv(cp.Container, containerFilter)) return false;
    return true;
}

function narrowEqualsAnyVideoRange(conditions: ProfileConditionLike[], blocked: Set<string>): boolean {
    let narrowed = false;
    for (const cond of conditions) {
        if (cond.Property === 'VideoRangeType' && cond.Condition === 'EqualsAny') {
            cond.Value = cond.Value.split('|').filter(v => v && !blocked.has(v)).join('|');
            narrowed = true;
        }
    }
    return narrowed;
}

function denyVideoRange(profile: DeviceProfileLike, ranges: string[], scope?: CombinationScope): void {
    const blocked = new Set(ranges);
    const codecFilter = scope?.video_codec?.toLowerCase();
    const containerFilter = scope?.container?.toLowerCase();
    const applyConditions = buildScopeApplyConditions(scope);
    let updatedExisting = false;

    if (applyConditions.length === 0 && !containerFilter) {
        for (const cp of profile.CodecProfiles ?? []) {
            if (canNarrowCodecProfile(cp, codecFilter, containerFilter)) {
                updatedExisting = narrowEqualsAnyVideoRange(cp.Conditions, blocked) || updatedExisting;
            }
        }
    }

    if (!updatedExisting || applyConditions.length > 0 || containerFilter) {
        const conditions: ProfileConditionLike[] = Array.from(blocked).map(range => ({
            Condition: 'NotEquals',
            Property: 'VideoRangeType',
            Value: range,
            IsRequired: false
        }));
        const extra: CodecProfileLike = {
            Type: 'Video',
            ...(scope?.video_codec ? { Codec: scope.video_codec } : {}),
            ...(scope?.container ? { Container: scope.container } : {}),
            Conditions: conditions,
            ...(applyConditions.length > 0 ? { ApplyConditions: applyConditions } : {})
        };
        profile.CodecProfiles = [ ...(profile.CodecProfiles ?? []), extra ];
    }
}

function sanitizeConditions(conditions: RuleCodecCondition[]): ProfileConditionLike[] {
    const valid: ProfileConditionLike[] = [];
    for (const cond of conditions) {
        if (
            cond
            && VALID_OPERATORS.has(cond.Condition)
            && typeof cond.Property === 'string'
            && cond.Property.length > 0
            && typeof cond.Value === 'string'
            && cond.Value.length > 0
        ) {
            valid.push({
                Condition: cond.Condition,
                Property: cond.Property,
                Value: cond.Value,
                IsRequired: cond.IsRequired ?? false
            });
        }
    }
    return valid;
}

function inferCodecProfileType(scope: CombinationScope, conditions: ProfileConditionLike[]): { type: string, codec?: string } {
    if (scope.video_codec) {
        return { type: 'Video', codec: scope.video_codec };
    }
    if (scope.audio_codec) {
        return { type: 'VideoAudio', codec: scope.audio_codec };
    }
    const allAudio = conditions.every(c => c.Property.startsWith('Audio') || c.Property === 'IsSecondaryAudio');
    return { type: allAudio ? 'VideoAudio' : 'Video' };
}

function audioAliases(codec: string): string[] {
    return codec.toLowerCase() === 'dts' ? [ 'dts', 'dca' ] : [ codec ];
}

function applyDirectPlayDeny(profile: DeviceProfileLike, scope: CombinationScope): void {
    if (scope.subtitle_format) {
        removeSubtitleFormats(profile, [ scope.subtitle_format ], scope.container ?? undefined);
        return;
    }
    if (scope.video_range && scope.video_range !== 'SDR' && scope.video_range !== 'unknown') {
        denyVideoRange(profile, [ scope.video_range ], scope);
        return;
    }
    if (scope.audio_codec) {
        removeCodecFromDirectPlay(
            profile,
            'AudioCodec',
            audioAliases(scope.audio_codec),
            scope.container ?? undefined,
            scope.video_codec ? { field: 'VideoCodec', value: scope.video_codec } : undefined
        );
        return;
    }
    if (scope.video_codec) {
        removeCodecFromDirectPlay(profile, 'VideoCodec', [ scope.video_codec ], scope.container ?? undefined);
        return;
    }
    if (scope.container) {
        removeContainerFromDirectPlay(profile, scope.container);
    }
}

function applyCodecConditions(
    profile: DeviceProfileLike,
    scope: NonNullable<AdviceRule['scope']>,
    effect: NonNullable<AdviceRule['effect']>
): void {
    if (!Array.isArray(effect.codec_conditions) || effect.codec_conditions.length === 0) return;
    const conditions = sanitizeConditions(effect.codec_conditions);
    if (conditions.length === 0) return;
    const target = inferCodecProfileType(scope, conditions);
    const entry: CodecProfileLike = {
        Type: target.type,
        ...(target.codec ? { Codec: target.codec } : {}),
        ...(scope.container ? { Container: scope.container } : {}),
        Conditions: conditions
    };
    profile.CodecProfiles = [ ...(profile.CodecProfiles ?? []), entry ];
}

function applyPreferRestriction(
    profile: DeviceProfileLike,
    scope: NonNullable<AdviceRule['scope']>,
    prefer: string | undefined
): void {
    if (prefer === 'audio_transcode' && scope.audio_codec) {
        removeCodecFromDirectPlay(profile, 'AudioCodec', audioAliases(scope.audio_codec), scope.container ?? undefined);
    } else if (prefer === 'video_transcode' && scope.video_codec) {
        removeCodecFromDirectPlay(profile, 'VideoCodec', [ scope.video_codec ], scope.container ?? undefined);
    } else if (prefer === 'remux' && scope.container) {
        removeContainerFromDirectPlay(profile, scope.container);
    }
}

function applyRestrictRule(profile: DeviceProfileLike, rule: AdviceRule): void {
    const scope = rule.scope ?? {};
    const effect = rule.effect ?? {};

    applyCodecConditions(profile, scope, effect);

    if (effect.direct_play === 'deny') {
        applyDirectPlayDeny(profile, scope);
    }

    applyPreferRestriction(profile, scope, effect.prefer);
}

function applyPostBuildOptionRestrictions(profile: DeviceProfileLike, effective: RuleOptions): void {
    if (effective.supportsDts === false) {
        removeCodecFromDirectPlay(profile, 'AudioCodec', [ 'dts', 'dca' ]);
    }
    if (effective.supportsTrueHd === false) {
        removeCodecFromDirectPlay(profile, 'AudioCodec', [ 'truehd' ]);
    }
    if (effective.enablePgsRender === false) {
        removeSubtitleFormats(profile, [ 'pgssub', 'vobsub' ]);
    }
    if (effective.supportsHdr10 === false) {
        denyVideoRange(profile, [ 'HDR10', 'HDR10Plus' ]);
    }
    if (effective.supportsHlg === false) {
        denyVideoRange(profile, [ 'HLG' ]);
    }
    if (effective.supportsDolbyVision === false) {
        denyVideoRange(profile, DOVI_RANGES);
    }
    if (typeof effective.maxAudioChannels === 'number') {
        const cond: ProfileConditionLike = {
            Condition: 'LessThanEqual',
            Property: 'AudioChannels',
            Value: String(effective.maxAudioChannels),
            IsRequired: false
        };
        profile.CodecProfiles = [
            ...(profile.CodecProfiles ?? []),
            { Type: 'Audio', Conditions: [ { ...cond } ] },
            { Type: 'VideoAudio', Conditions: [ { ...cond } ] }
        ];
    }
}

function hasHlg(profile: DeviceProfileLike): boolean {
    return (profile.CodecProfiles ?? []).some(cp => cp.Conditions?.some(
        c => c.Property === 'VideoRangeType' && c.Value.split('|').includes('HLG')
    ));
}

/** Verlaagt bestaande kanaalgrenzen tot `min(bestaand, max)`; verhoogt nooit. */
function capAudioChannels(profile: DeviceProfileLike, max: number | undefined): void {
    if (typeof max !== 'number') return;
    const cap = (value: string): string => {
        const n = parseInt(value, 10);
        return Number.isFinite(n) && n > max ? String(max) : value;
    };
    for (const tp of profile.TranscodingProfiles ?? []) {
        if (typeof tp.MaxAudioChannels === 'string') tp.MaxAudioChannels = cap(tp.MaxAudioChannels);
    }
    for (const cp of profile.CodecProfiles ?? []) {
        for (const c of cp.Conditions ?? []) {
            if (c.Property === 'AudioChannels' && (c.Condition === 'LessThanEqual' || c.Condition === 'Equals')) {
                c.Value = cap(c.Value);
            }
        }
    }
}

function toBuilderOptionOverrides(effective: RuleOptions): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const key of BOOL_OPTION_KEYS) {
        if (typeof effective[key] === 'boolean') {
            out[key] = effective[key];
        }
    }
    return out;
}

/**
 * Voegt het verkregen profieladvies samen met de upstream-profielbouwer.
 * Geeft `undefined` terug als er geen actief advies of geen effectieve wijziging is, zodat de
 * aanroeper exact het ongewijzigde upstreamprofiel gebruikt.
 */
export function mergeAdviceIntoProfile(params: {
    advice: AdviceResponse;
    profileBuilder: ProfileBuilderFn;
    buildProfile: (builder?: ProfileBuilderFn) => DeviceProfileLike;
}): DeviceProfileLike | undefined {
    const { advice, profileBuilder, buildProfile } = params;
    if (!advice || advice.advice_active !== true) {
        return undefined;
    }

    const restrictRules = (advice.rules ?? []).filter(isActiveRestrictRule);
    const effective = extractEffectiveOptions(advice);
    const builderOverrides = toBuilderOptionOverrides(effective);
    const hasOptionOverrides = Object.keys(builderOverrides).length > 0 || effective.maxAudioChannels !== undefined;

    if (!hasOptionOverrides && restrictRules.length === 0) {
        return undefined;
    }

    const wrappedBuilder: ProfileBuilderFn = (opts?: Record<string, unknown>) => {
        const merged: Record<string, unknown> = {
            ...(opts ?? {}),
            ...builderOverrides
        };
        // Upstream leidt HLG af van HDR10 (`options.supportsHlg ?? supportsHdr10`): zonder eigen bevestigde
        // HLG-regel blijft HLG daarom op de ongewijzigde upstreamwaarde (I1).
        if (builderOverrides.supportsHdr10 === true && !('supportsHlg' in builderOverrides)) {
            merged.supportsHlg = opts?.supportsHlg ?? hasHlg(profileBuilder(opts));
        }
        // `audioChannels` wordt bewust niet doorgegeven: upstream zet het niet en een grens zou verruimen.
        return profileBuilder(merged);
    };

    const built = buildProfile(wrappedBuilder);
    const profile = cloneProfile(built);
    applyPostBuildOptionRestrictions(profile, effective);
    capAudioChannels(profile, effective.maxAudioChannels);
    for (const rule of restrictRules) {
        applyRestrictRule(profile, rule);
    }
    return profile;
}
