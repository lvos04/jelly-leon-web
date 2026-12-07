/* eslint-disable @typescript-eslint/naming-convention -- velden van de server-API (F5.5.1 Combination) en van Jellyfin (PascalCase) */
/**
 * Jelly Leon: de bevestigingsproef (W5, bouwplan B03 §F5.6.1; JLT-42).
 *
 * De proef speelt 8 s van een door de gebruiker gekozen eigen titel met de kandidaat-instelling (via
 * `setTrialRule` in de haak H-DEVICEPROFILE, alleen voor dit apparaat en alleen tijdens de proef). Lukt Direct Play,
 * dan meldt de proef de uitkomst via E3 onder een eigen sessie-ID (upstream 12.4 geeft bij Direct Play geen
 * PlaySessionId) mét de combinatie; die ID gaat als `test_play_session_id` mee naar E7. Zonder gelukte proef geeft de
 * server 409 `test_session_required` en blijft de regel "voorgesteld".
 */
import type { ApiClient } from 'jellyfin-apiclient';

import type { AdviceRule, CombinationScope } from 'jelly-leon/deviceProfile/types';
import { setTrialRule } from 'jelly-leon/deviceProfile/deviceProfileHook';
import { postOutcome } from 'plugins/jellyLeon/playback/api';
import { uuid4 } from 'jelly-leon/recommendations/api';

export const TRIAL_PLAY_MS = 8000;
export const TRIAL_START_TIMEOUT_MS = 30_000;
export const MAX_TRIAL_TITLES = 20;

interface MediaStreamLike {
    Type?: string;
    Codec?: string | null;
    Profile?: string | null;
    VideoRangeType?: string | null;
    DvProfile?: number | null;
    Channels?: number | null;
    Height?: number | null;
    IsDefault?: boolean;
}

export interface MediaSourceLike {
    Id?: string | null;
    Container?: string | null;
    MediaStreams?: MediaStreamLike[] | null;
}

export interface TrialItem {
    Id?: string | null;
    Name?: string | null;
    ServerId?: string | null;
    MediaSources?: MediaSourceLike[] | null;
}

/** De combinatie (F5.5.1) van een bron: zoals de server haar uit de mediastromen afleidt (`Combinatie.Van`). */
export function combinationOf(source: MediaSourceLike | null | undefined): CombinationScope {
    const streams = source?.MediaStreams ?? [];
    const video = streams.find(s => s?.Type === 'Video');
    const audio = streams.find(s => s?.Type === 'Audio' && s.IsDefault) ?? streams.find(s => s?.Type === 'Audio');
    const word = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().toLowerCase() : undefined);
    const combination: CombinationScope = {
        container: word(source?.Container?.split(',')[0]),
        video_codec: word(video?.Codec),
        video_profile: word(video?.Profile),
        video_range: video ? (video.VideoRangeType || 'unknown') : undefined,
        dv_profile: typeof video?.DvProfile === 'number' ? video.DvProfile : undefined,
        audio_codec: word(audio?.Codec),
        audio_channels: typeof audio?.Channels === 'number' && audio.Channels >= 1 && audio.Channels <= 16 ? audio.Channels : undefined,
        max_height: typeof video?.Height === 'number' && video.Height >= 1 ? video.Height : undefined
    };
    for (const key of Object.keys(combination) as (keyof CombinationScope)[]) {
        if (combination[key] === undefined) delete combination[key];
    }
    return combination;
}

/** Valt de combinatie binnen de scope? Elk gevuld scopeveld moet gelijk zijn (zoals `Combinatie.Valt` op de server). */
export function inScope(scope: CombinationScope | null | undefined, combination: CombinationScope): boolean {
    for (const [ key, wanted ] of Object.entries(scope ?? {})) {
        if (wanted === null || wanted === undefined) continue;
        const have = combination[key as keyof CombinationScope];
        let same = wanted === have;
        // Codecnamen vergelijkt de server in kleine letters; het videobereik exact.
        if (typeof wanted === 'string' && typeof have === 'string' && key !== 'video_range') {
            same = wanted.toLowerCase() === have.toLowerCase();
        }
        if (!same) return false;
    }
    return true;
}

/** Eigen titels met een bron in de scope van de regel (hooguit 20). Wordt nooit afgewezen. */
export async function findTrialTitles(apiClient: ApiClient, userId: string, rule: AdviceRule): Promise<TrialItem[]> {
    try {
        const result = await apiClient.getItems(userId, {
            Recursive: true,
            IncludeItemTypes: 'Movie,Episode,MusicVideo,Video',
            Fields: 'MediaSources',
            SortBy: 'DateCreated',
            SortOrder: 'Descending',
            Limit: 300,
            EnableImages: false,
            EnableTotalRecordCount: false
        }) as { Items?: TrialItem[] };
        return (result?.Items ?? [])
            .filter(item => item?.Id && (item.MediaSources ?? []).some(s => inScope(rule.scope, combinationOf(s))))
            .slice(0, MAX_TRIAL_TITLES);
    } catch {
        return [];
    }
}

export interface ManagerLike {
    play: (options: Record<string, unknown>) => Promise<unknown>;
    stop: (player?: unknown) => unknown;
    playMethod: (player: unknown) => unknown;
    currentMediaSource: (player: unknown) => MediaSourceLike | null | undefined;
}

export interface EventsLike {
    on: (target: object, name: string, fn: (...args: unknown[]) => void) => void;
    off: (target: object, name: string, fn: (...args: unknown[]) => void) => void;
}

export type TrialPlayback =
    /** 8 s gespeeld; `method` zoals upstream hem koos. */
    | { kind: 'played', method: string, source: MediaSourceLike | undefined }
    /** Fout bij het afspelen of geen start binnen de tijd: "afgewezen (technisch)". */
    | { kind: 'error' }
    /** De gebruiker stopte zelf vóór 8 s: geen beslissing. */
    | { kind: 'aborted' };

/** Stopt de speler; mislukt dat, dan loopt de speler door en is de proef toch afgerond. */
function stopQuietly(manager: ManagerLike, player: unknown): void {
    Promise.resolve().then(() => manager.stop(player)).catch(ignore);
}

function ignore(): void {
    // bewust leeg
}

/**
 * Speelt 8 s van `item` met de kandidaat-regel en stopt dan. De kandidaat-regel staat alleen tijdens de proef in de
 * haak; hij wordt altijd weer weggehaald. Wordt nooit afgewezen.
 */
export function playTrial(item: TrialItem, rule: AdviceRule, manager: ManagerLike, events: EventsLike): Promise<TrialPlayback> {
    return new Promise<TrialPlayback>(resolve => {
        let done = false;
        let playTimer: ReturnType<typeof setTimeout> | undefined;
        const startTimer = setTimeout(() => finish({ kind: 'error' }), TRIAL_START_TIMEOUT_MS);

        const onStart = (_e: unknown, player: unknown) => {
            if (done || playTimer) return;
            clearTimeout(startTimer);
            playTimer = setTimeout(() => {
                let method = '';
                let source: MediaSourceLike | undefined;
                try {
                    method = String(manager.playMethod(player) ?? '');
                    source = manager.currentMediaSource(player) ?? undefined;
                } catch {
                    // Zonder methode telt de proef niet als Direct Play.
                }
                finish({ kind: 'played', method, source });
                stopQuietly(manager, player);
            }, TRIAL_PLAY_MS);
        };
        const onError = () => finish({ kind: 'error' });
        const onStop = () => finish({ kind: 'aborted' });

        function finish(result: TrialPlayback) {
            if (done) return;
            done = true;
            clearTimeout(startTimer);
            if (playTimer) clearTimeout(playTimer);
            setTrialRule(null);
            events.off(manager, 'playbackstart', onStart);
            events.off(manager, 'playbackerror', onError);
            events.off(manager, 'playbackstop', onStop);
            resolve(result);
        }

        setTrialRule(rule);
        events.on(manager, 'playbackstart', onStart);
        events.on(manager, 'playbackerror', onError);
        events.on(manager, 'playbackstop', onStop);
        Promise.resolve()
            .then(() => manager.play({ items: [ item ], fullscreen: true }))
            .catch(onError);
    });
}

/**
 * Meldt een gelukte Direct Play-proef via E3 onder een eigen sessie-ID met de combinatie. Geeft de sessie-ID voor
 * E7, of `undefined` als er geen geldige proef is (geen Direct Play of E3 geweigerd).
 */
export async function reportTrial(apiClient: ApiClient, item: TrialItem, playback: TrialPlayback): Promise<string | undefined> {
    if (playback.kind !== 'played' || playback.method !== 'DirectPlay' || !item.Id) return undefined;
    const playSessionId = `jlt-${uuid4()}`;
    const status = await postOutcome(apiClient, {
        play_session_id: playSessionId,
        item_id: item.Id,
        media_source_id: playback.source?.Id ?? undefined,
        method: 'DirectPlay',
        outcome: 'ok',
        combination: combinationOf(playback.source) as Record<string, string | number>
    });
    return status === 202 ? playSessionId : undefined;
}
/* eslint-enable @typescript-eslint/naming-convention */
