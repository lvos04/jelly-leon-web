/* eslint-disable @typescript-eslint/naming-convention -- de JSON-velden van de server-API (E3) zijn snake_case */
/**
 * Jelly Leon: de kern van de afspeelplugin (B03-065 webdeel 2, B03-067 webdeel; bouwplan B03 §F5.6.1 W1/W3, §F5.6.2).
 *
 * - Stall-detectie op het `<video>`-element van de HTML-videospeler ({@link watchElement}). Bij een stall in Direct
 *   Play of Direct Stream laat de plugin de **bestaande upstream-terugval** het werk doen: het `error`-event van de
 *   speler, waarop `playbackmanager.js` (`onPlaybackError`) zelf omschakelt naar omzetten. Geen wijziging in de
 *   afspeelbeheerder. Hangt de start nog in `play()` (vóór `playbackstart`), dan pauzeert de plugin eerst het element:
 *   upstream slikt de AbortError, meldt `playbackstart`, en daarna volgt dezelfde terugval.
 * - Uitkomsten naar E3 (eerste beeld, stall, terugval); de server onthoudt ze (S-G4-06).
 * - Melding bij een echte terugval (W3) met "Details" (Playback Info) en "Dit klopt niet" (E4); niet bij een
 *   Watch Together-groep (deelnemers kunnen daar niets kiezen; alleen het label).
 * - Kwaliteitslabel in de OSD via `SHOW_VIDEO_OSD` op `document` (zoals `skipsegment.ts`; Modern en Legacy, geen haak
 *   in de videoroute), alleen bij afwijking van het origineel (BG-29 a).
 *
 * Alles is fire-and-forget en heeft een foutgrens: een fout in deze code laat speler, OSD en terugval van upstream
 * gewoon werken. Plugin of module uit, of een stock-server: niets gebeurt, er gaat geen verzoek naar E3, E4 of E5.
 */
import type { ApiClient } from 'jellyfin-apiclient';

import { uuid4 } from 'jelly-leon/recommendations/api';

import { markModuleOff, explainFor, moduleOn } from './state';
import { postFeedback, postOutcome, type Outcome, type PlayMethod } from './api';
import { qualityLabelText } from './explain';
import { watchElement, type StallInfo, type StallWatch } from './stall';
import { PB_STRINGS } from './strings';

export const LABEL_CLASS = 'jlPlaybackQuality';
export const TOAST_CLASS = 'jlFallbackToast';
export const TOAST_MS = 10_000;

/** Het deel van de upstream-`PlaybackManager` dat de plugin gebruikt (alleen lezen). */
export interface ManagerLike {
    getPlayers: () => unknown[];
    playMethod: (player: unknown) => string | null | undefined;
    playSessionId: (player: unknown) => string | null | undefined;
    currentItem: (player: unknown) => { Id?: string, ServerId?: string } | null | undefined;
    currentMediaSource: (player: unknown) => { Id?: string, TranscodingUrl?: string } | null | undefined;
}

export interface EventsLike {
    on: (target: object, type: string, fn: (...args: never[]) => void) => void;
    off: (target: object, type: string, fn: (...args: never[]) => void) => void;
    trigger: (target: object, type: string, args?: unknown[]) => void;
}

export interface ControllerDeps {
    manager: ManagerLike;
    events: EventsLike;
    getApiClient: (serverId?: string) => ApiClient | undefined;
    isSyncPlayActive: () => boolean;
    /** Opent Playback Info van de videospeler (W2). */
    showDetails: () => void;
    /** Upstream-toast voor een korte bevestiging. */
    notify: (text: string) => void;
    now?: () => number;
}

const FALLBACK_FROM: ReadonlySet<string> = new Set([ 'DirectPlay', 'DirectStream' ]);
const METHODS: ReadonlySet<string> = new Set([ 'DirectPlay', 'DirectStream', 'Transcode' ]);
// MediaError.MEDIA_DECODE_ERROR (src/types/mediaError.ts); upstream probeert dan opnieuw met omzetten.
const DECODE_ERROR = 'MEDIA_DECODE_ERROR';

interface Fallback {
    from: 'DirectPlay' | 'DirectStream';
    playSessionId: string;
    itemId: string;
    mediaSourceId?: string;
    reported: boolean;
}

function safe<A extends unknown[]>(fn: (...args: A) => void): (...args: A) => void {
    return (...args: A) => {
        try {
            fn(...args);
        } catch {
            // Foutgrens: upstream werkt door.
        }
    };
}

function shortId(value: unknown, max: number): string | undefined {
    return typeof value === 'string' && value.length > 0 && value.length <= max ? value : undefined;
}

/** Codec van het doel uit de upstream-TranscodingUrl (`VideoCodec=h264,…`), voor het W1-label. */
export function targetCodec(transcodingUrl: unknown): string | undefined {
    if (typeof transcodingUrl !== 'string') return undefined;
    const match = /[?&]VideoCodec=([\w,.-]{1,64})/i.exec(transcodingUrl);
    return match ? match[1].split(',')[0] : undefined;
}

export class PlaybackController {
    private readonly deps: ControllerDeps;
    private readonly now: () => number;
    private elem: HTMLVideoElement | null = null;
    private watch: StallWatch | null = null;
    private started = false;
    private pendingStart = false;
    private fallback: Fallback | null = null;
    private okReported = '';
    private osdOpen = false;
    private label: HTMLButtonElement | null = null;
    private osdRequest = 0;
    /** Eigen sessie-ID per bron als upstream er geen heeft (Direct Play/Stream in 12.4 zet geen PlaySessionId). */
    private localSessionId = '';

    constructor(deps: ControllerDeps) {
        this.deps = deps;
        this.now = deps.now ?? (() => Date.now());
    }

    /** Koppelt zich aan document en afspeelbeheerder; gooit nooit. Geeft een functie die alles weer loskoppelt. */
    start(manager: object, doc: Document = document): () => void {
        const onLoad = safe((e: Event) => this.onLoadStart(e));
        const onPlaying = safe((e: Event) => this.onPlaying(e));
        const onStart = safe((_e: unknown, player: unknown) => this.onPlaybackStart(player));
        const onStop = safe(() => this.onPlaybackStop());
        const onOsd = safe((_e: unknown, open: boolean) => this.onOsd(open));
        try {
            doc.addEventListener('loadstart', onLoad, true);
            doc.addEventListener('playing', onPlaying, true);
            this.deps.events.on(manager, 'playbackstart', onStart);
            this.deps.events.on(manager, 'playbackstop', onStop);
            this.deps.events.on(doc, 'SHOW_VIDEO_OSD', onOsd);
        } catch {
            // Zonder koppeling gedraagt de webclient zich als upstream.
        }
        return safe(() => {
            doc.removeEventListener('loadstart', onLoad, true);
            doc.removeEventListener('playing', onPlaying, true);
            this.deps.events.off(manager, 'playbackstart', onStart);
            this.deps.events.off(manager, 'playbackstop', onStop);
            this.deps.events.off(doc, 'SHOW_VIDEO_OSD', onOsd);
            this.watch?.stop();
            this.removeLabel();
        });
    }

    /** De HTML-videospeler (upstream `htmlVideoPlayer`); andere spelers (cast, extern) laat de plugin met rust. */
    private player(): object | undefined {
        return this.deps.manager.getPlayers().find((p): p is object => {
            const q = p as { isLocalPlayer?: boolean, id?: string };
            return !!q && q.isLocalPlayer === true && q.id === 'htmlvideoplayer';
        });
    }

    private apiClientFor(player: object): ApiClient | undefined {
        return this.deps.getApiClient(this.deps.manager.currentItem(player)?.ServerId);
    }

    private ids(player: object) {
        const m = this.deps.manager;
        return {
            method: String(m.playMethod(player) ?? ''),
            // Upstream geeft alleen bij omzetten een PlaySessionId (uit de TranscodingUrl). Zonder ID meldt de plugin
            // onder een eigen ID per bron: de server legt dan een eigen rij aan en leert daar niets van (geen
            // combinatie); het leren gebeurt op de omgezette sessie met `fallback_from`, die de server wel kent.
            playSessionId: shortId(m.playSessionId(player), 128) ?? (this.localSessionId || undefined),
            itemId: shortId(m.currentItem(player)?.Id, 64),
            mediaSourceId: shortId(m.currentMediaSource(player)?.Id, 64)
        };
    }

    private report(apiClient: ApiClient, outcome: Outcome): void {
        void postOutcome(apiClient, outcome).then(status => {
            if (status === 404 || status === 501) markModuleOff(apiClient);
        });
    }

    private onLoadStart(e: Event): void {
        const elem = e.target as HTMLVideoElement | null;
        if (!elem || elem.tagName !== 'VIDEO' || !elem.classList.contains('htmlvideoplayer')) return;
        if (elem !== this.elem) {
            this.watch?.stop();
            this.elem = elem;
            this.watch = watchElement(elem, info => safe(() => this.onStall(info))(), { now: this.now });
        } else {
            this.watch?.restart();
        }
        this.okReported = '';
        this.localSessionId = `jlw-${uuid4()}`;
    }

    private onPlaybackStart(player: unknown): void {
        if (!player || player !== this.player()) return;
        this.started = true;
        if (this.pendingStart) {
            this.pendingStart = false;
            this.deps.events.trigger(player, 'error', [ { type: DECODE_ERROR } ]);
        }
    }

    private onPlaybackStop(): void {
        this.started = false;
        this.pendingStart = false;
        this.fallback = null;
        this.removeLabel();
    }

    private onStall(info: StallInfo): void {
        const player = this.player();
        if (!player || !this.elem) return;
        const apiClient = this.apiClientFor(player);
        if (!moduleOn(apiClient)) return;
        const { method, playSessionId, itemId, mediaSourceId } = this.ids(player);
        if (!playSessionId || !itemId || !METHODS.has(method)) return;
        this.report(apiClient, {
            play_session_id: playSessionId, item_id: itemId, media_source_id: mediaSourceId,
            method: method as PlayMethod, outcome: 'stall', stall_ms: Math.round(info.stallMs),
            first_frame_ms: info.firstFrameMs === undefined ? undefined : Math.round(info.firstFrameMs)
        });
        // Alleen een volgende methode als die er is, en één terugval per afspeelsessie.
        if (!FALLBACK_FROM.has(method) || this.fallback?.playSessionId === playSessionId) return;
        this.fallback = { from: method as Fallback['from'], playSessionId, itemId, mediaSourceId, reported: false };
        if (!this.deps.isSyncPlayActive()) this.showToast(apiClient, playSessionId);
        if (this.started) {
            this.deps.events.trigger(player, 'error', [ { type: DECODE_ERROR } ]);
        } else {
            // De start hangt in play(): pauzeren laat upstream de belofte afronden (AbortError wordt geslikt).
            this.pendingStart = true;
            this.watch?.expectOwnPause();
            this.elem.pause();
        }
    }

    private onPlaying(e: Event): void {
        if (e.target !== this.elem) return;
        const player = this.player();
        if (!player) return;
        const apiClient = this.apiClientFor(player);
        if (!moduleOn(apiClient)) return;
        const { method, playSessionId, itemId, mediaSourceId } = this.ids(player);
        const key = `${playSessionId}:${method}`;
        if (!playSessionId || !itemId || !METHODS.has(method) || this.okReported === key) return;
        const fallback = this.fallback;
        if (fallback && (fallback.reported || method === fallback.from)) return;
        this.okReported = key;
        const firstFrame = this.watch?.firstFrameMs();
        this.report(apiClient, {
            play_session_id: playSessionId, item_id: itemId, media_source_id: mediaSourceId,
            method: method as PlayMethod, outcome: 'ok',
            first_frame_ms: firstFrame === undefined ? undefined : Math.round(firstFrame),
            fallback_from: fallback?.from
        });
        if (fallback) fallback.reported = true;
        if (this.osdOpen) this.updateLabel();
    }

    private showToast(apiClient: ApiClient, playSessionId: string): void {
        document.querySelector(`.${TOAST_CLASS}`)?.remove();
        const toast = document.createElement('div');
        toast.className = `toast toastVisible ${TOAST_CLASS}`;
        toast.setAttribute('role', 'status');
        const text = document.createElement('div');
        text.textContent = PB_STRINGS.fallbackToast;
        toast.appendChild(text);
        const button = (label: string, onClick: () => void) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'button-flat jlFallbackToast-button';
            b.textContent = label;
            b.addEventListener('click', safe(() => {
                toast.remove();
                onClick();
            }));
            toast.appendChild(b);
        };
        button(PB_STRINGS.details, () => this.deps.showDetails());
        button(PB_STRINGS.wrong, () => {
            // Na de terugval hoort de melding bij de omgezette sessie (die kent de server); anders bij de sessie van de stall.
            const player = this.player();
            const current = player && this.fallback?.reported ? this.ids(player).playSessionId : undefined;
            void postFeedback(apiClient, current ?? playSessionId).then(status => {
                if (status === 202) this.deps.notify(PB_STRINGS.feedbackSent);
            });
        });
        document.body.appendChild(toast);
        setTimeout(() => toast.remove(), TOAST_MS);
    }

    private onOsd(open: boolean): void {
        this.osdOpen = open === true;
        if (this.osdOpen) {
            this.updateLabel();
        } else {
            this.removeLabel();
        }
    }

    private removeLabel(): void {
        this.osdRequest++;
        this.label?.remove();
        this.label = null;
    }

    private updateLabel(): void {
        const player = this.player();
        if (!player) return;
        const apiClient = this.apiClientFor(player);
        const { method, playSessionId } = this.ids(player);
        // Direct Play is per definitie het origineel (BG-29 a): geen label en geen verzoek.
        if (!moduleOn(apiClient) || !playSessionId || !METHODS.has(method) || method === 'DirectPlay') {
            this.removeLabel();
            return;
        }
        const request = ++this.osdRequest;
        const codec = targetCodec(this.deps.manager.currentMediaSource(player)?.TranscodingUrl);
        const { result, pending } = explainFor(apiClient, playSessionId);
        const render = safe((r: typeof result) => {
            if (request !== this.osdRequest || !this.osdOpen || !r) return;
            let text: string | null = null;
            if (r.kind === 'ok') text = qualityLabelText(r.explain, codec);
            else if (r.kind === 'timeout' || r.kind === 'error') text = PB_STRINGS.labels.unknown;
            this.setLabel(text, r.kind !== 'ok');
        });
        if (result) render(result);
        void pending?.then(render);
    }

    private setLabel(text: string | null, unknown: boolean): void {
        if (!text) {
            this.label?.remove();
            this.label = null;
            return;
        }
        if (!this.label) {
            this.label = document.createElement('button');
            this.label.type = 'button';
            this.label.className = LABEL_CLASS;
            this.label.addEventListener('click', safe(() => this.deps.showDetails()));
        }
        this.label.classList.toggle(`${LABEL_CLASS}-unknown`, unknown);
        this.label.textContent = text;
        if (!this.label.isConnected) document.body.appendChild(this.label);
    }
}
/* eslint-enable @typescript-eslint/naming-convention */
