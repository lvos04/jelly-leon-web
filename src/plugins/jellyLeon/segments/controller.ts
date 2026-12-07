/* eslint-disable @typescript-eslint/naming-convention -- sleutels volgen de waarden uit de server-API (F6.5.4) */
/**
 * Jelly Leon: de kern van de segmentenplugin (B03-075 webdeel, B03-076; bouwplan B03 §F6.6.1).
 *
 * - Hint "Na de aftiteling volgt nog een scène" als de server een beschermd interval geeft; slaat nooit zelf iets over.
 * - OSD-knoppen via `SHOW_VIDEO_OSD` op `document` (zoals `skipsegment.ts`): "Klopt niet" voor volwassen kijkers,
 *   "Segmenten" (correctiepaneel) voor editors en "Mijn overslaan-voorkeur".
 * Schrijft nooit in persistente browseropslag. Elke fout blijft binnen de plugin: speler en OSD van upstream werken door.
 * Module uit, 404 of 501: geen hint, geen knop.
 */
import type { ApiClient } from 'jellyfin-apiclient';

import {
    getSegments, isKidProfile, postCorrection, postReport, postUndo, putPreferences,
    type Correction, type Outcome, type SegmentDto, type SegmentView
} from './api';
import { SEG_STRINGS as S } from './strings';

export const ROOT_CLASS = 'jlSegments';
export const HINT_CLASS = 'jlSegmentsHint';
export const HINT_MS = 5000;
const TICKS = 10_000_000;
const PREFERENCE_TYPES = [ 'intro', 'recap', 'credits', 'preview', 'commercial' ];

export interface PlayingNow {
    itemId: string;
    positionS: number;
    durationS?: number;
    apiClient: ApiClient;
}

export interface ControllerDeps {
    /** Het item dat nu speelt (HTML-videospeler), of `undefined`. */
    playing: () => PlayingNow | undefined;
    /** Module Segments aan? (route 17 antwoordde; zie `skipHooks`.) */
    moduleActive: () => boolean;
    /** De voorkeur zoals het geheugen die kent, en het verversen na een geslaagde PUT. */
    preferences: () => { actions: Readonly<Record<string, unknown>>, etag: string };
    applyPreferences: (actions: Record<string, unknown>, etag: string) => void;
    onStart: (handler: () => void) => () => void;
    now?: () => number;
}

function safe<A extends unknown[]>(fn: (...args: A) => void | Promise<void>): (...args: A) => void {
    return (...args: A) => {
        try {
            const result = fn(...args);
            if (result && typeof (result as Promise<void>).catch === 'function') (result as Promise<void>).catch(() => undefined);
        } catch {
            // Foutgrens: upstream werkt door.
        }
    };
}

/** Start een belofte zonder erop te wachten; elke fout blijft binnen de plugin. */
function fire(promise: Promise<unknown>): void {
    promise.catch(() => undefined);
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function button(label: string, onClick: () => void, className = 'jlSegments-button'): HTMLButtonElement {
    const b = el('button', className, label);
    b.type = 'button';
    b.addEventListener('click', safe(onClick));
    return b;
}

function format(seconds: number): string {
    const s = Math.max(0, Math.round(seconds));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** De server noemt het type `credits`, Jellyfin `Outro`; beide komen in `type` van route 1 als de korte naam. */
export class SegmentsController {
    private readonly deps: ControllerDeps;
    private root: HTMLElement | null = null;
    private hint: HTMLElement | null = null;
    private hintTimer: ReturnType<typeof setTimeout> | undefined;
    private osdOpen = false;
    private hovered = false;
    private request = 0;
    private hintItem = '';
    private hintAt: number | null = null;
    private hintShown = false;
    private kid: boolean | undefined;
    private editor: boolean | undefined;
    private cacheKey = '';
    // Toestand van het correctiepaneel.
    private view: SegmentView | null = null;
    private lastCorrection = '';
    private selected = '';
    private pendingStart: number | undefined;
    private pendingEnd: number | undefined;
    private type = 'intro';

    constructor(deps: ControllerDeps) {
        this.deps = deps;
    }

    /** Koppelt zich aan document; gooit nooit. Geeft een functie die alles weer loskoppelt. */
    start(events: { on: (t: object, e: string, f: (...a: never[]) => void) => void, off: (t: object, e: string, f: (...a: never[]) => void) => void }, doc: Document = document): () => void {
        const onOsd = safe((_e: unknown, open: boolean) => this.onOsd(open === true));
        const onTime = safe((e: Event) => this.onTimeUpdate(e));
        const offStart = this.deps.onStart(safe(() => this.onPlaybackStart()));
        try {
            events.on(doc, 'SHOW_VIDEO_OSD', onOsd);
            doc.addEventListener('timeupdate', onTime, true);
        } catch {
            // Zonder koppeling gedraagt de webclient zich als upstream.
        }
        return safe(() => {
            events.off(doc, 'SHOW_VIDEO_OSD', onOsd);
            doc.removeEventListener('timeupdate', onTime, true);
            offStart();
            this.removeRoot();
            this.removeHint();
        });
    }

    // ---- hint ----

    private async onPlaybackStart(): Promise<void> {
        this.removeHint();
        this.hintAt = null;
        this.hintShown = false;
        const now = this.deps.playing();
        this.hintItem = now?.itemId ?? '';
        if (!now || !this.deps.moduleActive()) return;
        const result = await getSegments(now.apiClient, now.itemId, 'published');
        if (result.kind !== 'ok' || this.hintItem !== now.itemId) return;
        const value = result.value;
        const intervals = Array.isArray(value.protected) ? value.protected.filter(p => p && p.end_ticks > p.start_ticks) : [];
        if (!intervals.length) return;
        const credits = (Array.isArray(value.segments) ? value.segments : []).filter(s => s.type === 'credits').sort((a, b) => a.start_ticks - b.start_ticks)[0];
        // Zonder aftiteling in de set is er geen moment om de hint aan te knopen: geen hint.
        this.hintAt = credits ? credits.start_ticks / TICKS : null;
    }

    private onTimeUpdate(e: Event): void {
        const video = e.target as HTMLVideoElement | null;
        if (this.hintAt === null || this.hintShown || !video || video.tagName !== 'VIDEO') return;
        if (video.currentTime >= this.hintAt) {
            this.hintShown = true;
            this.showHint();
        }
    }

    private showHint(): void {
        this.removeHint();
        const hint = el('div', HINT_CLASS);
        hint.setAttribute('role', 'status');
        hint.setAttribute('aria-live', 'polite');
        hint.appendChild(el('span', undefined, S.hint));
        const close = button('×', () => this.removeHint(), `${HINT_CLASS}-close`);
        close.setAttribute('aria-label', S.close);
        hint.appendChild(close);
        document.body.appendChild(hint);
        this.hint = hint;
        this.hintTimer = setTimeout(() => this.removeHint(), HINT_MS);
    }

    private removeHint(): void {
        if (this.hintTimer) clearTimeout(this.hintTimer);
        this.hintTimer = undefined;
        this.hint?.remove();
        this.hint = null;
    }

    // ---- OSD ----

    private onOsd(open: boolean): void {
        this.osdOpen = open;
        if (!open) {
            // Upstream sluit de OSD na een tijdje; een knop of paneel waar de gebruiker nu mee bezig is blijft staan.
            if (!this.busy()) this.removeRoot();
            return;
        }
        fire(this.render());
    }

    private busy(): boolean {
        const root = this.root;
        return !!root && (this.hovered || root.contains(document.activeElement));
    }

    private removeRoot(): void {
        this.request++;
        this.hovered = false;
        this.root?.remove();
        this.root = null;
    }

    private async render(): Promise<void> {
        const request = ++this.request;
        const now = this.deps.playing();
        if (!now || !this.deps.moduleActive()) {
            this.root?.remove();
            this.root = null;
            return;
        }
        const key = `${now.apiClient.serverId?.() ?? ''}:${now.apiClient.getCurrentUserId?.() ?? ''}`;
        if (key !== this.cacheKey) {
            this.cacheKey = key;
            this.kid = undefined;
            this.editor = undefined;
        }
        if (this.kid === undefined) this.kid = await isKidProfile(now.apiClient);
        if (this.editor === undefined && !this.kid) {
            const probe = await getSegments(now.apiClient, now.itemId, 'candidate');
            if (probe.kind === 'ok') this.editor = true;
            else if (probe.kind === 'error' && probe.status === 403) this.editor = false;
            // Onbekend (404/501/netwerk): deze keer geen knop, de volgende keer opnieuw proberen.
        }
        if (request !== this.request || !this.osdOpen) return;
        // Elke muisbeweging toont de OSD opnieuw: een bestaand paneel nooit opnieuw opbouwen terwijl de gebruiker eraan werkt.
        if (this.root?.isConnected) return;
        const root = el('div', ROOT_CLASS);
        if (!this.root) {
            root.addEventListener('mouseenter', safe(() => {
                this.hovered = true;
            }));
            root.addEventListener('mouseleave', safe(() => {
                this.hovered = false;
                if (!this.osdOpen) this.removeRoot();
            }));
        }
        root.textContent = '';
        const bar = el('div', `${ROOT_CLASS}-bar`);
        const body = el('div', `${ROOT_CLASS}-body`);
        body.setAttribute('aria-live', 'polite');
        if (this.kid === false) bar.appendChild(button(S.wrongButton, () => this.openReport(body)));
        if (this.editor === true) bar.appendChild(button(S.panelButton, () => fire(this.openPanel(body))));
        bar.appendChild(button(S.prefButton, () => this.openPreferences(body)));
        root.appendChild(bar);
        root.appendChild(body);
        if (!root.isConnected) document.body.appendChild(root);
        this.root = root;
    }

    private message(body: HTMLElement, text: string, className = `${ROOT_CLASS}-message`): void {
        body.textContent = '';
        body.appendChild(el('p', className, text));
    }

    // ---- "Klopt niet" (kijkers) ----

    private openReport(body: HTMLElement): void {
        body.textContent = '';
        body.appendChild(el('p', `${ROOT_CLASS}-title`, S.wrongTitle));
        for (const [ kind, label ] of Object.entries(S.reportKinds)) {
            body.appendChild(button(label, () => fire(this.sendReport(body, kind))));
        }
    }

    private async sendReport(body: HTMLElement, kind: string): Promise<void> {
        const now = this.deps.playing();
        if (!now) return;
        const result = await postReport(now.apiClient, now.itemId, kind, now.positionS);
        if (result.kind === 'ok') {
            this.message(body, S.reportSent);
        } else if (result.kind === 'error' && result.status === 429) {
            this.message(body, S.reportRateLimited);
        } else if (result.kind === 'error' && result.reason === 'kid_profile') {
            this.kid = true;
            this.root?.remove();
            this.root = null;
        } else if (result.kind === 'absent') {
            this.root?.remove();
            this.root = null;
        } else {
            this.message(body, S.reportFailed);
        }
    }

    // ---- voorkeur per gebruiker ----

    private openPreferences(body: HTMLElement): void {
        body.textContent = '';
        const { actions } = this.deps.preferences();
        const allowSkip = this.kid === false;
        for (const type of PREFERENCE_TYPES) {
            const label = el('label', `${ROOT_CLASS}-row`, S.types[type]);
            const select = el('select', `${ROOT_CLASS}-select`);
            select.setAttribute('aria-label', S.types[type]);
            for (const [ value, text ] of Object.entries(S.actions)) {
                if (value === 'skip' && !allowSkip) continue;
                const option = el('option', undefined, text);
                option.value = value;
                select.appendChild(option);
            }
            const current = String(actions[type] ?? 'default');
            select.value = current;
            select.dataset.previous = select.value;
            select.addEventListener('change', safe(() => this.savePreference(body, type, select)));
            label.appendChild(select);
            body.appendChild(label);
        }
    }

    private async savePreference(body: HTMLElement, type: string, select: HTMLSelectElement): Promise<void> {
        const now = this.deps.playing();
        const previous = select.dataset.previous ?? 'default';
        const fail = () => {
            select.value = previous;
            this.message(body, S.prefFailed);
        };
        if (!now) return fail();
        const { actions, etag } = this.deps.preferences();
        const next: Record<string, string> = {};
        for (const t of PREFERENCE_TYPES) next[t] = String(actions[t] ?? 'default');
        next[type] = select.value;
        const result = await putPreferences(now.apiClient, next, etag);
        if (result.kind !== 'ok' || !result.value?.actions || typeof result.value.actions !== 'object') return fail();
        select.dataset.previous = select.value;
        // De speler gebruikt de nieuwe voorkeur direct; upstream-sleutels en browseropslag blijven ongemoeid.
        this.deps.applyPreferences({ ...result.value.actions }, typeof result.value.etag === 'string' ? result.value.etag : '');
    }

    // ---- correctiepaneel (editors) ----

    private async openPanel(body: HTMLElement): Promise<void> {
        const now = this.deps.playing();
        if (!now) return;
        this.message(body, S.loading);
        const result = await getSegments(now.apiClient, now.itemId, 'candidate');
        if (result.kind === 'ok') {
            this.view = result.value;
            this.lastCorrection = '';
            this.selected = '';
            this.pendingStart = undefined;
            this.pendingEnd = undefined;
            this.paintPanel(body);
        } else if (result.kind === 'error' && result.status === 403) {
            this.editor = false;
            this.message(body, S.noRights);
        } else if (result.kind === 'absent') {
            this.root?.remove();
            this.root = null;
        } else {
            this.message(body, S.loadFailed + (result.kind === 'error' && result.traceId ? ` (${S.traceId}: ${result.traceId})` : ''));
        }
    }

    private paintPanel(body: HTMLElement, note?: string): void {
        const view = this.view;
        body.textContent = '';
        if (!view) return;
        body.appendChild(el('p', `${ROOT_CLASS}-title`, S.panelTitle));
        if (view.publication !== 'published' || view.segments.some(s => s.status === 'shadow')) {
            body.appendChild(el('p', `${ROOT_CLASS}-shadow`, S.shadow));
        }
        if (note) body.appendChild(el('p', `${ROOT_CLASS}-message`, note));
        const segments = Array.isArray(view.segments) ? view.segments : [];
        if (!segments.length) body.appendChild(el('p', `${ROOT_CLASS}-empty`, S.empty));
        const list = el('select', `${ROOT_CLASS}-select`);
        list.setAttribute('aria-label', S.panelTitle);
        const fresh = el('option', undefined, S.newSegment);
        fresh.value = '';
        list.appendChild(fresh);
        for (const s of segments) list.appendChild(this.segmentOption(s));
        list.value = this.selected;
        list.addEventListener('change', safe(() => {
            this.selected = list.value;
            const chosen = segments.find(s => s.id === this.selected);
            if (chosen) this.type = chosen.type;
            this.paintPanel(body);
        }));
        body.appendChild(list);
        const type = el('select', `${ROOT_CLASS}-select`);
        type.setAttribute('aria-label', S.types[this.type] ?? this.type);
        for (const [ value, text ] of Object.entries(S.types)) {
            const option = el('option', undefined, text);
            option.value = value;
            type.appendChild(option);
        }
        type.value = this.type;
        type.addEventListener('change', safe(() => {
            this.type = type.value;
        }));
        body.appendChild(type);
        const row = el('div', `${ROOT_CLASS}-actions`);
        row.appendChild(button(S.startHere, () => this.mark(body, 'start')));
        row.appendChild(button(S.endHere, () => this.mark(body, 'end')));
        row.appendChild(button(S.save, () => fire(this.save(body))));
        row.appendChild(button(S.confirm, () => fire(this.apply(body, { op: 'confirm', segment_id: this.selected }))));
        row.appendChild(button(S.reject, () => fire(this.apply(body, { op: 'reject', segment_id: this.selected }))));
        row.appendChild(button(S.undo, () => fire(this.undo(body))));
        row.appendChild(button(S.postCredit, () => fire(this.postCreditHere(body))));
        body.appendChild(row);
        if (this.pendingStart !== undefined || this.pendingEnd !== undefined) {
            body.appendChild(el('p', `${ROOT_CLASS}-pending`, `${format(this.pendingStart ?? 0)} – ${this.pendingEnd === undefined ? '…' : format(this.pendingEnd)}`));
        }
    }

    private segmentOption(s: SegmentDto): HTMLOptionElement {
        const confidence = typeof s.confidence === 'number' ? `${Math.round(s.confidence * 100)}%` : '?';
        const option = el('option', undefined,
            `${S.types[s.type] ?? s.type} ${format(s.start_s)}–${format(s.end_s)} · ${S.source}: ${S.sources[s.source] ?? s.source} · ${S.confidence}: ${confidence}`);
        option.value = s.id;
        return option;
    }

    private mark(body: HTMLElement, which: 'start' | 'end'): void {
        const now = this.deps.playing();
        if (!now) return;
        if (which === 'start') this.pendingStart = now.positionS;
        else this.pendingEnd = now.positionS;
        this.paintPanel(body);
    }

    private async save(body: HTMLElement): Promise<void> {
        const chosen = this.view?.segments.find(s => s.id === this.selected);
        const start = this.pendingStart ?? chosen?.start_s;
        const end = this.pendingEnd ?? chosen?.end_s;
        if (start === undefined || end === undefined || end <= start) {
            this.paintPanel(body, S.saveFailed);
            return;
        }
        const correction: Correction = chosen ?
            { op: 'adjust', segment_id: chosen.id, type: this.type, start_s: start, end_s: end } :
            { op: 'add', type: this.type, start_s: start, end_s: end };
        await this.apply(body, correction);
    }

    private async postCreditHere(body: HTMLElement): Promise<void> {
        const now = this.deps.playing();
        const end = now?.durationS;
        if (!now || end === undefined || end <= now.positionS) {
            this.paintPanel(body, S.saveFailed);
            return;
        }
        await this.apply(body, { op: 'mark_protected', protected_kind: 'post_credit', start_s: now.positionS, end_s: end });
    }

    private async undo(body: HTMLElement): Promise<void> {
        const now = this.deps.playing();
        if (!now || !this.view || !this.lastCorrection) return;
        await this.finish(body, await postUndo(now.apiClient, now.itemId, this.lastCorrection, this.view.etag), true);
    }

    private async apply(body: HTMLElement, correction: Correction): Promise<void> {
        const now = this.deps.playing();
        if (!now || !this.view) return;
        if (!correction.segment_id && (correction.op === 'confirm' || correction.op === 'reject')) {
            this.paintPanel(body, S.saveFailed);
            return;
        }
        await this.finish(body, await postCorrection(now.apiClient, now.itemId, correction, this.view.etag), false);
    }

    private async finish(body: HTMLElement, result: Outcome<{ correction_id: string, etag: string, segments: SegmentView }>, undone: boolean): Promise<void> {
        if (result.kind === 'ok' && result.value.segments && Array.isArray(result.value.segments.segments)) {
            this.view = { ...result.value.segments, etag: result.value.etag ?? result.value.segments.etag };
            this.lastCorrection = undone ? '' : result.value.correction_id;
            this.selected = '';
            this.pendingStart = undefined;
            this.pendingEnd = undefined;
            this.paintPanel(body);
            return;
        }
        // Niets is overschreven: de lokale weergave blijft staan zoals de editor haar zag.
        if (result.kind === 'error' && result.status === 412) {
            this.paintPanel(body, S.stale);
            body.appendChild(button(S.reload, () => fire(this.openPanel(body))));
            return;
        }
        const trace = result.kind === 'error' && result.traceId ? ` (${S.traceId}: ${result.traceId})` : '';
        this.paintPanel(body, S.saveFailed + trace);
    }
}
/* eslint-enable @typescript-eslint/naming-convention */
