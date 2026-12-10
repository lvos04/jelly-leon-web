/**
 * Jelly Leon: dialoog "Ondertitels (Jelly Leon)" op de itempagina (W2, S-P5-120; B03-048 webdeel, B03-049, JLT-29).
 *
 * Bron: `GET /media/v1/subtitles/items/{itemId}` (route 1). Knoppen alleen als de server het recht meldt
 * (`permissions.can_request`, `permissions.can_edit`); de server dwingt de rechten zelf af (ADR-0004). Een lopende taak
 * wordt rustig gevolgd via route 3 en het volgen stopt gegarandeerd bij sluiten. Alle servertekst via `textContent`.
 */
/* eslint-disable @typescript-eslint/naming-convention -- JSON-velden van de server (snake_case) */
import type { ApiClient } from 'jellyfin-apiclient';

import { uuid4 } from 'jelly-leon/recommendations/api';

import {
    getItemStatus, getJob, isSubApiError, requestJob, review, sendFeedback,
    type SubItemStatus, type SubTranslationSummary
} from './api';
import {
    NL_STATUS, ORIGIN_WORDS, SUB_STRINGS as S, SYNC_WORDS, type Tone, TRANSLATION_OFF_TEXT, TRANSLATION_STATUS, UNKNOWN_STATUS
} from './strings';
import {
    button, element, errorText, message, openSubDialog, respectRetryAfter, safe, type SubDialog, toneClass
} from './ui';

/** Rustig interval voor de taakstatus (route 3). */
export const JOB_POLL_MS = 5000;

export interface SubContext {
    apiClient: ApiClient;
    itemId: string;
    /** Jellyfin-item (alleen `Type` en `SeriesId` voor de woordenlijst van de editor). */
    item?: { Type?: unknown, SeriesId?: unknown };
    /** Start de upstream-speler op `startPositionTicks` (editor: "Speel vanaf hier"). */
    play: (itemId: string, startPositionTicks: number) => Promise<unknown>;
    /** Opent de editor (W3); los te vervangen in de tests. */
    openEditor?: (ctx: SubContext, translation: SubTranslationSummary, returnFocus?: HTMLElement | null) => Promise<unknown>;
}

type Decision = 'approve' | 'reject' | 'hide' | 'restore';

/**
 * Welke beoordelingen bij een status horen; een onbekende status krijgt er geen. `restore` zet de vorige revisie terug als nieuwe
 * revisie (contract route 8: de huidige revisie geeft 404) en verschijnt dus alleen vanaf revisie 2.
 */
const DECISIONS: Readonly<Record<string, readonly Decision[]>> = {
    te_beoordelen: [ 'approve', 'reject', 'hide', 'restore' ],
    opnieuw_controleren: [ 'approve', 'reject', 'hide' ],
    gepubliceerd: [ 'reject', 'hide' ],
    verborgen: [ 'restore' ],
    afgekeurd: [ 'restore' ]
};
const DECISION_TEXT: Readonly<Record<Decision, string>> = {
    approve: S.approve, reject: S.reject, hide: S.hide, restore: S.restore
};

function statusInfo(table: Readonly<Record<string, { text: string, tone: Tone }>>, value: unknown): { text: string, tone: Tone } {
    return typeof value === 'string' && Object.prototype.hasOwnProperty.call(table, value) ? table[value] : UNKNOWN_STATUS;
}

function percent(score: unknown): string {
    return typeof score === 'number' && Number.isFinite(score) ? `${Math.round(score * 100)}%` : '';
}

export class SubtitlesDialog {
    readonly dialog: SubDialog;
    private status: SubItemStatus | null = null;
    private translationOff = false;
    private pollTimer: ReturnType<typeof setTimeout> | undefined;
    private readonly feedbackSent = new Set<string>();
    private readonly jobArea: HTMLElement;
    private readonly main: HTMLElement;

    constructor(private readonly ctx: SubContext) {
        this.dialog = openSubDialog(S.title, 'jlSubtitlesDialog');
        this.jobArea = element('div', 'jlSubJob');
        this.jobArea.setAttribute('aria-live', 'polite');
        this.main = element('div', 'jlSubMain');
        this.dialog.body.append(this.main, this.jobArea);
        this.dialog.onClose(() => this.stopPolling());
    }

    private get closed(): boolean {
        return this.dialog.isClosed();
    }

    stopPolling(): void {
        if (this.pollTimer !== undefined) clearTimeout(this.pollTimer);
        this.pollTimer = undefined;
    }

    async load(): Promise<void> {
        this.main.textContent = '';
        message(this.main, 'jlSubLoading', S.loading);
        try {
            const status = await getItemStatus(this.ctx.apiClient, this.ctx.itemId);
            if (this.closed) return;
            this.status = status;
            this.render();
        } catch (error) {
            if (this.closed) return;
            this.renderError(error);
        }
    }

    private renderError(error: unknown): void {
        this.main.textContent = '';
        message(this.main, 'jlSubLoadError', isSubApiError(error) && error.status ? errorText(error) : S.loadError, true);
        this.main.appendChild(button(S.retry, 'raised jlSubRetry', safe(this.main, () => this.load())));
    }

    private render(): void {
        const status = this.status;
        this.main.textContent = '';
        if (!status || typeof status !== 'object') {
            this.renderError(undefined);
            return;
        }
        const permissions = status.permissions && typeof status.permissions === 'object' ? status.permissions : null;
        const canRequest = permissions?.can_request === true;
        const canEdit = permissions?.can_edit === true;
        const off = this.translationOff || status.nl_status === 'uit' || status.engine === 'uit';

        this.renderStatusBar(status);
        if (off) message(this.main, 'jlSubOff', TRANSLATION_OFF_TEXT);
        if (!canRequest && !canEdit) message(this.main, 'jlSubNoRights', S.noRights);
        if (canRequest) {
            const actions = element('div', 'jlSubActions');
            if (!off) actions.appendChild(this.jobButton(S.requestTranslation, 'jlSubTranslate', 'translate'));
            actions.appendChild(this.jobButton(S.requestSync, 'jlSubSync', 'sync_copy'));
            this.main.appendChild(actions);
        }

        const tracks = Array.isArray(status.tracks) ? status.tracks : [];
        const translations = Array.isArray(status.translations) ? status.translations : [];
        if (!tracks.length && !translations.length) {
            message(this.main, 'jlSubEmpty', S.empty);
            return;
        }
        this.renderTracks(tracks);
        this.renderTranslations(translations, canEdit);
    }

    /** Statusbalk: eigen tekst per nl_status met de reden; een onbekende waarde is grijs, nooit groen. */
    private renderStatusBar(status: SubItemStatus): void {
        const info = statusInfo(NL_STATUS, status.nl_status);
        const bar = element('div', `jlSubStatus ${toneClass(info.tone)}`);
        bar.setAttribute('role', 'status');
        bar.appendChild(element('strong', 'jlSubStatusText', info.text));
        if (typeof status.reason_nl === 'string' && status.reason_nl) {
            bar.appendChild(element('span', 'jlSubReason', ` ${S.reasonPrefix} ${status.reason_nl}`));
        }
        if (typeof status.wait_until === 'string' && status.wait_until) {
            bar.appendChild(element('span', 'jlSubWait', ` ${S.waitUntil} ${status.wait_until}`));
        }
        this.main.appendChild(bar);
        if (info === UNKNOWN_STATUS) message(this.main, 'jlSubUnknown', S.unknownStatus);
    }

    private renderTracks(tracks: SubItemStatus['tracks']): void {
        this.main.appendChild(element('h4', 'jlSubHeading', S.sourcesHeading));
        if (!tracks.length) {
            message(this.main, 'jlSubNoSources', S.noSources);
            return;
        }
        const list = element('ul', 'jlSubTracks');
        for (const t of tracks) {
            const parts = [
                String(t.language ?? '?'),
                t.kind === 'image' ? 'beeld' : 'tekst',
                ORIGIN_WORDS[String(t.origin)] ?? String(t.origin ?? ''),
                SYNC_WORDS[String(t.sync_verdict)] ?? '',
                Array.isArray(t.flags) ? t.flags.join(', ') : '',
                typeof t.source_score === 'number' ? `score ${percent(t.source_score)}` : ''
            ].filter(Boolean);
            list.appendChild(element('li', 'jlSubTrack', parts.join(' · ')));
        }
        this.main.appendChild(list);
    }

    private renderTranslations(translations: SubTranslationSummary[], canEdit: boolean): void {
        this.main.appendChild(element('h4', 'jlSubHeading', S.translationsHeading));
        if (!translations.length) {
            message(this.main, 'jlSubNoTranslations', S.noTranslations);
            return;
        }
        for (const t of translations) this.main.appendChild(this.translationRow(t, canEdit));
    }

    private translationRow(t: SubTranslationSummary, canEdit: boolean): HTMLElement {
        const row = element('div', 'jlSubTranslation');
        row.setAttribute('data-id', String(t.translation_id));
        const info = statusInfo(TRANSLATION_STATUS, t.status);
        const score = percent(t.quality_score);
        const quality = score ? `${S.quality} ${score}` : S.qualityUnknown;
        row.append(
            element('span', `jlSubBadge ${toneClass(info.tone)}`, info.text),
            element('span', 'jlSubMeta', ` ${String(t.source_language ?? '')} → nl · ${S.revision} ${String(t.revision ?? '?')} · ${quality}`)
        );
        const hasPrevious = typeof t.revision === 'number' && t.revision >= 2;
        const decisions = (DECISIONS[String(t.status)] ?? []).filter(d => d !== 'restore' || hasPrevious);
        if (canEdit) {
            const buttons = element('div', 'jlSubRowActions');
            buttons.appendChild(button(S.correct, 'raised jlSubCorrect', safe(row, () => this.correct(row, t))));
            for (const decision of decisions) {
                const b = button(DECISION_TEXT[decision], `raised jlSubReview jlSubReview-${decision}`, () => undefined);
                b.addEventListener('click', safe(row, () => this.review(row, b, t, decision)));
                buttons.appendChild(b);
            }
            row.appendChild(buttons);
            if (decisions.includes('approve')) row.appendChild(element('p', 'jlSubHint', S.approveHint));
        }
        if (t.status === 'gepubliceerd') this.renderFeedback(row, t);
        return row;
    }

    private async correct(row: HTMLElement, t: SubTranslationSummary): Promise<void> {
        const open = this.ctx.openEditor ?? (await import('./editor')).openEditor;
        const opener = row.querySelector<HTMLElement>('.jlSubCorrect');
        if (!await open(this.ctx, t, opener) && !this.closed) message(row, 'jlSubError', S.noEditRight, true);
    }

    private renderFeedback(row: HTMLElement, t: SubTranslationSummary): void {
        const box = element('div', 'jlSubFeedback');
        box.setAttribute('role', 'group');
        box.setAttribute('aria-label', S.feedbackQuestion);
        if (this.feedbackSent.has(t.translation_id)) {
            box.appendChild(element('p', 'jlSubFeedbackThanks', S.feedbackThanks));
            row.appendChild(box);
            return;
        }
        box.appendChild(element('span', 'jlSubFeedbackQuestion', `${S.feedbackQuestion} `));
        const keys = { goed: uuid4(), slecht: uuid4() };
        const good = button(S.feedbackGood, 'raised jlSubFeedbackGood', () => undefined);
        const bad = button(S.feedbackBad, 'raised jlSubFeedbackBad', () => undefined);
        const send = (rating: 'goed' | 'slecht') => async () => {
            // Eén keer versturen: beide knoppen direct uit; een tweede klik stuurt niets.
            if (good.disabled || this.feedbackSent.has(t.translation_id)) return;
            good.disabled = true;
            bad.disabled = true;
            try {
                await sendFeedback(this.ctx.apiClient, t.translation_id, rating, keys[rating]);
                this.feedbackSent.add(t.translation_id);
                if (this.closed) return;
                box.textContent = '';
                box.appendChild(element('p', 'jlSubFeedbackThanks', S.feedbackThanks));
            } catch (error) {
                if (this.closed) return;
                message(box, 'jlSubError', errorText(error), true);
                good.disabled = false;
                bad.disabled = false;
                respectRetryAfter(good, error, () => this.closed);
                respectRetryAfter(bad, error, () => this.closed);
            }
        };
        good.addEventListener('click', safe(box, send('goed')));
        bad.addEventListener('click', safe(box, send('slecht')));
        box.append(good, bad);
        row.appendChild(box);
    }

    private async review(row: HTMLElement, btn: HTMLButtonElement, t: SubTranslationSummary, decision: Decision): Promise<void> {
        btn.disabled = true;
        try {
            await review(this.ctx.apiClient, t.translation_id, t.etag, decision, decision === 'restore' ? Number(t.revision) - 1 : undefined);
            if (this.closed) return;
            await this.load();
            if (!this.closed) message(this.main, 'jlSubDone', S.reviewDone);
        } catch (error) {
            if (this.closed) return;
            btn.disabled = false;
            message(row, 'jlSubError', errorText(error), true);
            respectRetryAfter(btn, error, () => this.closed);
        }
    }

    private jobButton(text: string, className: string, mode: 'translate' | 'sync_copy'): HTMLButtonElement {
        const b = button(text, `raised ${className}`, () => undefined);
        let key = uuid4();
        b.addEventListener('click', safe(this.main, async () => {
            if (b.disabled) return;
            b.disabled = true;
            try {
                const job = await requestJob(this.ctx.apiClient, this.ctx.itemId, mode, key);
                key = uuid4();
                if (this.closed) return;
                b.disabled = false;
                this.jobArea.textContent = '';
                message(this.jobArea, 'jlSubJobText', `${S.jobQueued} ${String(job.position ?? 0)}.`);
                this.track(String(job.job_id));
            } catch (error) {
                if (this.closed) return;
                b.disabled = false;
                if (isSubApiError(error) && error.status === 501) {
                    // Vertalen staat uit: de vertaalknop verdwijnt en de vaste tekst verschijnt.
                    this.translationOff = true;
                    this.render();
                    return;
                }
                message(this.jobArea, 'jlSubError', errorText(error), true);
                respectRetryAfter(b, error, () => this.closed);
            }
        }));
        return b;
    }

    /** Volgt een taak met een rustig interval tot `done`/`failed`, een 404, of het sluiten van de dialoog. */
    track(jobId: string, delay = JOB_POLL_MS): void {
        this.stopPolling();
        if (this.closed) return;
        this.pollTimer = setTimeout(() => {
            this.pollTimer = undefined;
            void this.poll(jobId);
        }, delay);
    }

    private async poll(jobId: string): Promise<void> {
        if (this.closed) return;
        let state;
        try {
            state = await getJob(this.ctx.apiClient, jobId);
        } catch (error) {
            this.pollFailed(jobId, error);
            return;
        }
        if (this.closed) return;
        this.jobArea.textContent = '';
        if (state.status === 'done') {
            message(this.jobArea, 'jlSubJobText', S.jobDone);
            await this.load();
        } else if (state.status === 'failed') {
            const code = state.error?.code;
            const suffix = typeof code === 'string' && /^[\w.:-]{1,60}$/.test(code) ? ` ${S.jobCode} ${code}` : '';
            message(this.jobArea, 'jlSubJobText', `${S.jobFailed}${suffix}`, true);
        } else {
            this.showProgress(state.status, state.progress);
            this.track(jobId);
        }
    }

    /** Fout bij het opvragen: melding; bij 404 stoppen, anders later opnieuw (503: na Retry-After). */
    private pollFailed(jobId: string, error: unknown): void {
        if (this.closed) return;
        message(this.jobArea, 'jlSubError', errorText(error), true);
        if (!isSubApiError(error) || error.status === 404) return;
        const retry = error.retryAfterS === undefined ? JOB_POLL_MS * 2 : error.retryAfterS * 1000;
        this.track(jobId, Math.max(JOB_POLL_MS, retry));
    }

    private showProgress(status: unknown, progress: unknown): void {
        const pct = typeof progress === 'number' && Number.isFinite(progress) ? Math.round(Math.min(1, Math.max(0, progress)) * 100) : 0;
        if (status === 'queued' && pct === 0) {
            // De server houdt `queued` met voortgang 0 tot `done`: dan de wachtrijtekst, geen "0%".
            message(this.jobArea, 'jlSubJobText', S.jobWaiting);
            return;
        }
        message(this.jobArea, 'jlSubJobText', `${S.jobRunning} ${pct}%`);
        const bar = element('progress', 'jlSubProgress');
        bar.max = 100;
        bar.value = pct;
        bar.setAttribute('aria-label', `${S.jobRunning} ${pct}%`);
        this.jobArea.appendChild(bar);
    }
}

/** Opent de dialoog en laadt de status. */
export function openSubtitlesDialog(ctx: SubContext): SubtitlesDialog {
    const dialog = new SubtitlesDialog(ctx);
    void dialog.load();
    return dialog;
}
/* eslint-enable @typescript-eslint/naming-convention */
