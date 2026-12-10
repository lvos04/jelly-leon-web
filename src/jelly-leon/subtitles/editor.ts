/**
 * Jelly Leon: correctie-editor (W3, S-P5-121; B03-048 webdeel, JLT-29 webdeel). Dialoog over de volle breedte,
 * alleen voor wie de server `permissions.can_edit` geeft: `openEditor` vraagt dat recht vers op (route 1) en opent
 * anders niets. Er is geen eigen adres of route; zonder recht bestaat de editor dus ook niet via een rechtstreeks adres.
 *
 * - Cues per pagina via route 6 (`cursor` + `limit`), nooit alles in één verzoek. Filters "alleen bevindingen" en
 *   "uit geheugen" gelden voor de getoonde pagina (de route kent geen filterparameters).
 * - Wijzigingen blijven in het geheugen over pagina's heen; opslaan stuurt alleen de gewijzigde cues (route 7, `If-Match`
 *   met de ETag van het laden, `Idempotency-Key`) plus een eventuele globale verschuiving.
 * - 412: vaste melding, en alle lokale wijzigingen blijven staan tot de gebruiker ze weggooit of herlaadt.
 * - Woordenlijst (route 10): voorstellen pas na uitdrukkelijke bevestiging versturen.
 * - Tekst van server en gebruiker gaat via `textContent`/`value`; nooit `innerHTML`. Een `<script>` blijft platte tekst.
 */
/* eslint-disable @typescript-eslint/naming-convention -- JSON-velden van de server (snake_case) */
import { uuid4 } from 'jelly-leon/recommendations/api';

import {
    CUE_PAGE_LIMIT, getCues, getGlossary, getItemStatus, isSubApiError, patchCues, putGlossary,
    type SubCue, type SubCuePage, type SubGlossary, type SubTranslation, type SubTranslationSummary
} from './api';
import type { SubContext } from './dialog';
import { CONFLICT_412_TEXT, FLAG_WORDS, SUB_STRINGS as S } from './strings';
import { button, element, errorText, message, openSubDialog, respectRetryAfter, safe, type SubDialog, uniqueId } from './ui';

export const MAX_LINE_CHARS = 42;
export const MAX_LINES = 2;
export const MAX_CPS = 17;
/** De server staat hooguit 500 tekens per cue toe. */
export const MAX_CUE_CHARS = 500;
export const OFFSET_STEP_MS = 100;
export const MAX_OFFSET_MS = 600000;
const TICKS_PER_MS = 10000;

/** `0:01:02,345`. */
export function formatMs(ms: number): string {
    const safeMs = Number.isFinite(ms) && ms > 0 ? Math.floor(ms) : 0;
    const total = Math.floor(safeMs / 1000);
    const pad = (n: number, w = 2) => String(n).padStart(w, '0');
    return `${Math.floor(total / 3600)}:${pad(Math.floor(total / 60) % 60)}:${pad(total % 60)},${pad(safeMs % 1000, 3)}`;
}

export function lineCount(text: string): number {
    return text.split('\n').length;
}

export function cps(text: string, startMs: number, endMs: number): number | null {
    const seconds = (endMs - startMs) / 1000;
    if (!Number.isFinite(seconds) || seconds <= 0) return null;
    return text.replace(/\n/g, '').length / seconds;
}

/** De waarschuwingen die vóór het opslaan zichtbaar zijn (regel > 42 tekens, meer dan 2 regels, te snel). */
export function localWarnings(text: string, startMs: number, endMs: number): string[] {
    const warnings: string[] = [];
    if (text.split('\n').some(line => line.length > MAX_LINE_CHARS)) warnings.push(S.tooLongLine);
    if (lineCount(text) > MAX_LINES) warnings.push(S.tooManyLines);
    const value = cps(text, startMs, endMs);
    if (value !== null && value > MAX_CPS) warnings.push(S.tooFast);
    return warnings;
}

function glossaryScope(item: SubContext['item']): [string, string] {
    const series = typeof item?.SeriesId === 'string' ? item.SeriesId.replace(/-/g, '').toLowerCase() : '';
    return item?.Type === 'Episode' && /^[0-9a-f]{32}$/.test(series) ? [ 'series', series ] : [ 'server', 'default' ];
}

export class CueEditor {
    readonly dialog: SubDialog;
    private etag: string | null = null;
    private revision = 0;
    private readonly cursors: (string | null)[] = [ null ];
    private pageIndex = 0;
    private page: SubCuePage | null = null;
    /** Lokale wijzigingen per cue (over pagina's heen): de nieuwe tekst en de servertekst ervoor. */
    readonly edits = new Map<string, { text: string, original: string }>();
    private offsetMs = 0;
    private saveKey: { payload: string, key: string } | null = null;
    private glossary: SubGlossary | null = null;
    /** Volgnummer van het laatste paginaverzoek: een later binnenkomend ouder antwoord wordt genegeerd. */
    private pageSeq = 0;
    private closeConfirm: HTMLElement | null = null;

    private readonly status: HTMLElement;
    private readonly tbody: HTMLTableSectionElement;
    private readonly pageInfo: HTMLElement;
    private readonly prev: HTMLButtonElement;
    private readonly next: HTMLButtonElement;
    private readonly onlyFlags: HTMLInputElement;
    private readonly onlyMemory: HTMLInputElement;
    private readonly offsetInput: HTMLInputElement;
    private readonly saveBtn: HTMLButtonElement;
    private readonly discardBtn: HTMLButtonElement;
    private readonly reloadBtn: HTMLButtonElement;
    private readonly glossaryBox: HTMLElement;

    constructor(private readonly ctx: SubContext, private readonly translationId: string, returnFocus?: HTMLElement | null) {
        this.dialog = openSubDialog(S.editorTitle, 'jlSubEditor', true, returnFocus);
        try {
            const body = this.dialog.body;
            this.status = element('div', 'jlSubEditorStatus');
            this.status.setAttribute('aria-live', 'polite');

            const tools = element('div', 'jlSubEditorTools');
            this.onlyFlags = this.checkbox(tools, S.filterFlags, 'jlSubFilterFlags');
            this.onlyMemory = this.checkbox(tools, S.filterMemory, 'jlSubFilterMemory');
            tools.appendChild(element('span', 'jlSubFilterNote', S.filterNote));

            const offset = element('div', 'jlSubOffset');
            offset.setAttribute('role', 'group');
            offset.setAttribute('aria-label', S.offsetLabel);
            const minus = button(S.offsetMinus, 'raised jlSubOffsetMinus', () => this.setOffset(this.offsetMs - OFFSET_STEP_MS));
            minus.setAttribute('aria-label', S.offsetMinusLabel);
            const label = element('label', 'jlSubOffsetLabel', S.offsetLabel);
            this.offsetInput = element('input', 'jlSubOffsetInput');
            this.offsetInput.type = 'number';
            this.offsetInput.step = String(OFFSET_STEP_MS);
            this.offsetInput.min = String(-MAX_OFFSET_MS);
            this.offsetInput.max = String(MAX_OFFSET_MS);
            this.offsetInput.value = '0';
            this.offsetInput.id = uniqueId('jlSubOffset');
            label.htmlFor = this.offsetInput.id;
            this.offsetInput.addEventListener('change', () => this.setOffset(Number(this.offsetInput.value)));
            const plus = button(S.offsetPlus, 'raised jlSubOffsetPlus', () => this.setOffset(this.offsetMs + OFFSET_STEP_MS));
            plus.setAttribute('aria-label', S.offsetPlusLabel);
            offset.append(label, minus, this.offsetInput, plus);

            const table = element('table', 'jlSubEditorTable');
            table.appendChild(element('caption', 'jlSubCaption', S.editorTitle));
            const head = element('thead');
            const headRow = element('tr');
            for (const text of [ S.colTime, S.colSource, S.colDutch, S.colCps, S.colLines, S.colActions ]) {
                const th = element('th', '', text);
                th.scope = 'col';
                headRow.appendChild(th);
            }
            head.appendChild(headRow);
            this.tbody = element('tbody');
            table.append(head, this.tbody);
            const tableWrap = element('div', 'jlSubTableWrap');
            tableWrap.appendChild(table);

            const pager = element('nav', 'jlSubPager');
            pager.setAttribute('aria-label', S.pageInfo);
            this.prev = button(S.previous, 'raised jlSubPrev', safe(this.status, () => this.goTo(this.pageIndex - 1)));
            this.pageInfo = element('span', 'jlSubPageInfo');
            this.next = button(S.next, 'raised jlSubNext', safe(this.status, () => this.goTo(this.pageIndex + 1)));
            pager.append(this.prev, this.pageInfo, this.next);

            this.glossaryBox = element('section', 'jlSubGlossary');
            this.glossaryBox.setAttribute('aria-label', S.glossaryHeading);

            body.append(this.status, tools, offset, tableWrap, pager, this.glossaryBox);

            this.saveBtn = button(S.save, 'raised button-submit jlSubSave', safe(this.status, () => this.save()));
            this.discardBtn = button(S.discard, 'raised jlSubDiscard', safe(this.status, () => this.reload()));
            this.reloadBtn = button(S.reload, 'raised jlSubReload', safe(this.status, () => this.reload()));
            this.reloadBtn.hidden = true;
            this.dialog.footer.append(this.saveBtn, this.discardBtn, this.reloadBtn);
            this.updateSaveState();
            this.dialog.setCloseGuard(() => this.guardClose());
        } catch (error) {
            // Foutgrens: een half opgebouwde editor gaat dicht; de aanroeper (W2) toont een melding.
            this.dialog.close();
            throw error;
        }
    }

    private get closed(): boolean {
        return this.dialog.isClosed();
    }

    /**
     * Escape of de sluitknop met onopgeslagen wijzigingen: eerst een bevestiging in de dialoog (geen `window.confirm`).
     * Geeft `true` als sluiten nu mag.
     */
    private guardClose(): boolean {
        if (!this.dirty) return true;
        const back = document.activeElement as HTMLElement | null;
        this.closeConfirm?.remove();
        const box = element('div', 'jlSubCloseConfirm');
        box.setAttribute('role', 'group');
        box.setAttribute('aria-label', S.closeConfirm);
        const keep = button(S.closeKeepEditing, 'raised button-submit jlSubCloseKeep', () => {
            box.remove();
            this.closeConfirm = null;
            (back && back !== document.body && this.dialog.dlg.contains(back) ? back : this.saveBtn).focus();
        });
        const discard = button(S.closeDiscard, 'raised jlSubCloseDiscard', () => this.dialog.close());
        const text = element('p', 'jlSubConfirmText', S.closeConfirm);
        text.setAttribute('role', 'alert');
        box.append(text, keep, discard);
        this.dialog.body.insertBefore(box, this.dialog.body.firstChild);
        this.closeConfirm = box;
        keep.focus();
        return false;
    }

    private checkbox(parent: HTMLElement, text: string, className: string): HTMLInputElement {
        const label = element('label', `jlSubCheck ${className}`);
        const input = element('input');
        input.type = 'checkbox';
        input.addEventListener('change', () => this.renderRows());
        label.append(input, element('span', '', ` ${text}`));
        parent.appendChild(label);
        return input;
    }

    get dirty(): boolean {
        return this.edits.size > 0 || this.offsetMs !== 0;
    }

    private setOffset(value: number): void {
        const clean = Number.isFinite(value) ? Math.max(-MAX_OFFSET_MS, Math.min(MAX_OFFSET_MS, Math.round(value))) : 0;
        this.offsetMs = clean;
        this.offsetInput.value = String(clean);
        this.updateSaveState();
    }

    private updateSaveState(): void {
        this.discardBtn.hidden = !this.dirty;
        const count = this.edits.size;
        this.saveBtn.textContent = count ? `${S.save} (${count})` : S.save;
        const offset = this.offsetMs ? `, ${this.offsetMs} ms` : '';
        this.saveBtn.setAttribute('aria-label', `${S.save}: ${S.changesCount} ${count}${offset}`);
    }

    /** Laadt de eerste pagina en de woordenlijst. */
    async start(): Promise<void> {
        await Promise.all([ this.loadPage(), this.loadGlossary() ]);
    }

    private async loadPage(): Promise<void> {
        const seq = ++this.pageSeq;
        message(this.status, 'jlSubLoading', S.loading);
        try {
            const page = await getCues(this.ctx.apiClient, this.translationId, this.cursors[this.pageIndex] ?? null, CUE_PAGE_LIMIT);
            if (this.closed || seq !== this.pageSeq) return;
            this.page = page;
            if (this.etag === null) {
                this.etag = page.etag;
                this.revision = page.revision;
            } else if (page.etag !== this.etag) {
                // Iemand anders schreef tussendoor: de wijzigingen blijven staan; opslaan zou 412 geven.
                this.showConflict();
            }
            if (page.next_cursor && this.cursors.length === this.pageIndex + 1) this.cursors.push(page.next_cursor);
            message(this.status, 'jlSubLoading', '');
            this.renderRows();
        } catch (error) {
            if (this.closed || seq !== this.pageSeq) return;
            message(this.status, 'jlSubLoading', '');
            message(this.status, 'jlSubError', errorText(error), true);
        }
    }

    private async goTo(index: number): Promise<void> {
        if (index < 0 || index >= this.cursors.length || index === this.pageIndex) return;
        this.pageIndex = index;
        await this.loadPage();
    }

    private visibleCues(): SubCue[] {
        const items = Array.isArray(this.page?.items) ? this.page.items : [];
        return items.filter(c => (!this.onlyFlags.checked || (Array.isArray(c.flags) && c.flags.length > 0))
            && (!this.onlyMemory.checked || c.from_memory === true));
    }

    renderRows(): void {
        this.tbody.textContent = '';
        const cues = this.visibleCues();
        if (!cues.length) {
            const tr = element('tr');
            const td = element('td', 'jlSubNoCues', S.noCues);
            td.colSpan = 6;
            tr.appendChild(td);
            this.tbody.appendChild(tr);
        }
        for (const cue of cues) this.tbody.appendChild(this.row(cue));
        const start = this.pageIndex * CUE_PAGE_LIMIT + 1;
        const count = Array.isArray(this.page?.items) ? this.page.items.length : 0;
        this.pageInfo.textContent = `${S.pageInfo} ${this.pageIndex + 1} (cues ${count ? start : 0}–${start + count - 1})`;
        this.prev.disabled = this.pageIndex === 0;
        this.next.disabled = this.pageIndex + 1 >= this.cursors.length;
    }

    private row(cue: SubCue): HTMLTableRowElement {
        const tr = element('tr', 'jlSubCue');
        tr.setAttribute('data-cue', String(cue.cue_id));
        const time = formatMs(cue.start_ms);
        const cell = (label: string, className: string, text = '') => {
            const td = element('td', className, text);
            td.setAttribute('data-label', label);
            tr.appendChild(td);
            return td;
        };
        cell(S.colTime, 'jlSubTime', `${time} – ${formatMs(cue.end_ms)}`);
        cell(S.colSource, 'jlSubSource', typeof cue.source_text === 'string' ? cue.source_text : '—');
        const dutch = cell(S.colDutch, 'jlSubDutch');
        const area = element('textarea', 'jlSubText');
        area.rows = 2;
        area.maxLength = MAX_CUE_CHARS;
        const edit = this.edits.get(cue.cue_id);
        area.value = edit ? edit.text : String(cue.text ?? '');
        area.setAttribute('aria-label', `${S.dutchLabel} ${String(cue.cue_id)} (${time})`);
        const warnId = `jlSubWarn-${String(cue.cue_id)}`;
        area.setAttribute('aria-describedby', warnId);
        const warn = element('p', 'jlSubWarnText');
        warn.id = warnId;
        dutch.append(area, warn);
        const cpsCell = cell(S.colCps, 'jlSubCps');
        const linesCell = cell(S.colLines, 'jlSubLines');
        const actions = cell(S.colActions, 'jlSubCueActions');
        const play = button(S.playFromHere, 'raised jlSubPlay', safe(this.status, () => this.play(cue)));
        play.setAttribute('aria-label', `${S.playFromHere}: ${time}`);
        actions.appendChild(play);

        const update = () => {
            const text = area.value;
            const changed = text !== String(cue.text ?? '');
            if (changed) this.edits.set(cue.cue_id, { text, original: String(cue.text ?? '') });
            else this.edits.delete(cue.cue_id);
            const value = changed || typeof cue.cps !== 'number' ? cps(text, cue.start_ms, cue.end_ms) : cue.cps;
            cpsCell.textContent = value === null ? '—' : value.toFixed(1);
            linesCell.textContent = String(lineCount(text));
            const warnings = localWarnings(text, cue.start_ms, cue.end_ms);
            const flags = !changed && Array.isArray(cue.flags) ? cue.flags.map(f => FLAG_WORDS[f] ?? f) : [];
            const parts = [ ...warnings ];
            if (flags.length) parts.push(`${S.findings} ${flags.join(', ')}`);
            if (cue.from_memory === true && !changed) parts.push(S.fromMemory);
            warn.textContent = parts.join(' · ');
            tr.classList.toggle('jlSubCueWarn', warnings.length > 0);
            tr.classList.toggle('jlSubCueChanged', changed);
            cpsCell.classList.toggle('jlSubOver', value !== null && value > MAX_CPS);
            linesCell.classList.toggle('jlSubOver', lineCount(text) > MAX_LINES);
            this.updateSaveState();
        };
        area.addEventListener('input', update);
        update();
        return tr;
    }

    private async play(cue: SubCue): Promise<void> {
        if (this.dirty) {
            message(this.status, 'jlSubError', S.playBlocked, true);
            return;
        }
        try {
            await this.ctx.play(this.ctx.itemId, Math.max(0, Math.floor(cue.start_ms)) * TICKS_PER_MS);
        } catch {
            if (!this.closed) message(this.status, 'jlSubError', S.playFailed, true);
        }
    }

    private showConflict(): void {
        message(this.status, 'jlSubError', CONFLICT_412_TEXT, true);
        this.reloadBtn.hidden = false;
    }

    async save(): Promise<void> {
        if (!this.dirty) {
            message(this.status, 'jlSubError', S.nothingToSave);
            return;
        }
        if (this.saveBtn.disabled || this.etag === null) return;
        const changes = Array.from(this.edits, ([ cue_id, e ]) => ({ cue_id, text: e.text }));
        const payload = JSON.stringify([ this.etag, changes, this.offsetMs ]);
        // Dezelfde inhoud opnieuw versturen (na een netwerkfout) hergebruikt de sleutel; andere inhoud krijgt een nieuwe.
        if (!this.saveKey || this.saveKey.payload !== payload) this.saveKey = { payload, key: uuid4() };
        this.saveBtn.disabled = true;
        this.saveBtn.textContent = S.saving;
        try {
            const result = await patchCues(this.ctx.apiClient, this.translationId, this.etag, this.revision, changes, this.offsetMs, this.saveKey.key);
            if (this.closed) return;
            this.saveKey = null;
            this.edits.clear();
            this.setOffset(0);
            this.etag = typeof result.etag === 'string' ? result.etag : null;
            this.revision = typeof result.revision === 'number' ? result.revision : this.revision;
            this.reloadBtn.hidden = true;
            this.saveBtn.disabled = false;
            this.updateSaveState();
            if (this.etag === null) {
                await this.reload();
            } else {
                await this.loadPage();
            }
            message(this.status, 'jlSubError', '');
            message(this.status, 'jlSubSaved', this.savedText(result));
        } catch (error) {
            if (this.closed) return;
            this.saveBtn.disabled = false;
            this.updateSaveState();
            if (isSubApiError(error) && error.status === 412) {
                this.showConflict(); // de lokale wijzigingen blijven staan
                return;
            }
            message(this.status, 'jlSubError', errorText(error), true);
            respectRetryAfter(this.saveBtn, error, () => this.closed);
        }
    }

    private savedText(result: SubTranslation): string {
        const score = typeof result.qc?.score === 'number' ? result.qc.score : result.quality_score;
        const blockers = Array.isArray(result.qc?.blockers) && result.qc.blockers.length ? result.qc.blockers.join(', ') : S.qcNone;
        const pct = typeof score === 'number' ? `${Math.round(score * 100)}%` : '—';
        return `${S.savedRevision} ${String(result.revision)}. ${S.qcScore} ${pct}, ${S.qcBlockers} ${blockers}.`;
    }

    /** Gooit de lokale wijzigingen weg en laadt de huidige stand van de server (cues en woordenlijst). */
    async reload(): Promise<void> {
        this.edits.clear();
        this.setOffset(0);
        this.etag = null;
        this.cursors.length = 1;
        this.pageIndex = 0;
        this.saveKey = null;
        this.reloadBtn.hidden = true;
        message(this.status, 'jlSubError', '');
        message(this.status, 'jlSubSaved', '');
        this.closeConfirm?.remove();
        this.closeConfirm = null;
        this.updateSaveState();
        await Promise.all([ this.loadPage(), this.loadGlossary() ]);
    }

    private async loadGlossary(): Promise<void> {
        const [ scope, scopeId ] = glossaryScope(this.ctx.item);
        try {
            this.glossary = await getGlossary(this.ctx.apiClient, scope, scopeId);
        } catch (error) {
            if (this.closed) return;
            if (isSubApiError(error) && (error.status === 404 || error.status === 403)) {
                this.glossaryBox.hidden = true;
                return;
            }
            this.glossaryBox.textContent = '';
            message(this.glossaryBox, 'jlSubError', errorText(error), true);
            return;
        }
        if (!this.closed) this.renderGlossary();
    }

    private renderGlossary(): void {
        const box = this.glossaryBox;
        box.textContent = '';
        box.appendChild(element('h4', 'jlSubHeading', S.glossaryHeading));
        const suggestions = Array.isArray(this.glossary?.suggestions) ? this.glossary.suggestions : [];
        if (!suggestions.length) {
            message(box, 'jlSubGlossaryNone', S.glossaryNone);
            return;
        }
        const list = element('ul', 'jlSubSuggestions');
        const boxes: [HTMLInputElement, typeof suggestions[number]][] = [];
        for (const s of suggestions) {
            const li = element('li');
            const label = element('label', 'jlSubCheck');
            const input = element('input', 'jlSubSuggestion');
            input.type = 'checkbox';
            label.append(input, element('span', '', ` ${String(s.source)} → ${S.glossaryNoTranslate} (${String(s.count)} ${S.glossaryCount})`));
            li.appendChild(label);
            list.appendChild(li);
            boxes.push([ input, s ]);
        }
        const confirmArea = element('div', 'jlSubGlossaryConfirm');
        const apply = button(S.glossaryApply, 'raised jlSubGlossaryApply', () => {
            const chosen = boxes.filter(([ input ]) => input.checked).map(([ , s ]) => s);
            confirmArea.textContent = '';
            if (!chosen.length) {
                message(confirmArea, 'jlSubError', S.glossaryNothingChosen, true);
                return;
            }
            // Eerst bevestigen: zonder "Ja, toepassen" gaat er niets naar de server.
            confirmArea.setAttribute('role', 'group');
            confirmArea.setAttribute('aria-label', S.glossaryConfirm);
            confirmArea.appendChild(element('p', 'jlSubConfirmText', `${S.glossaryConfirm} ${chosen.map(s => String(s.source)).join(', ')}`));
            const yes = button(S.glossaryConfirmYes, 'raised button-submit jlSubGlossaryYes', safe(confirmArea, () => this.applyGlossary(chosen, yes, confirmArea)));
            const no = button(S.glossaryConfirmNo, 'raised jlSubGlossaryNo', () => {
                confirmArea.textContent = '';
                apply.focus();
            });
            confirmArea.append(yes, no);
            yes.focus();
        });
        box.append(list, apply, confirmArea);
    }

    private async applyGlossary(chosen: SubGlossary['suggestions'], yes: HTMLButtonElement, area: HTMLElement): Promise<void> {
        const glossary = this.glossary;
        if (!glossary || yes.disabled) return;
        yes.disabled = true;
        const existing = Array.isArray(glossary.terms) ? glossary.terms : [];
        const known = new Set(existing.map(t => t.source));
        const terms = existing.concat(chosen.filter(s => !known.has(s.source))
            .map(s => ({ source: s.source, target: null, mode: 'niet_vertalen', case_sensitive: true })));
        try {
            this.glossary = await putGlossary(this.ctx.apiClient, glossary, terms, uuid4());
            if (this.closed) return;
            this.renderGlossary();
            message(this.glossaryBox, 'jlSubSaved', S.glossaryApplied);
        } catch (error) {
            if (this.closed) return;
            yes.disabled = false;
            message(area, 'jlSubError', errorText(error), true);
            respectRetryAfter(yes, error, () => this.closed);
        }
    }
}

/**
 * Opent de editor alleen als de server nu `permissions.can_edit` meldt; anders gebeurt er niets (geen dialoog).
 * Geeft de editor terug, of `null` zonder recht.
 */
export async function openEditor(ctx: SubContext, translation: SubTranslationSummary, returnFocus?: HTMLElement | null): Promise<CueEditor | null> {
    const id = String(translation?.translation_id ?? '');
    if (!/^[0-9a-f]{32}$/.test(id)) return null;
    let canEdit = false;
    try {
        const status = await getItemStatus(ctx.apiClient, ctx.itemId);
        canEdit = status?.permissions?.can_edit === true;
    } catch {
        canEdit = false;
    }
    if (!canEdit) return null;
    const editor = new CueEditor(ctx, id, returnFocus);
    await editor.start();
    return editor;
}
/* eslint-enable @typescript-eslint/naming-convention */
