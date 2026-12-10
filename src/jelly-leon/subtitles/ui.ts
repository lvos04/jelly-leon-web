/**
 * Jelly Leon: gedeelde dialoogschil en meldingen voor W2 en W3. Gebruikt de upstream `dialogHelper` (geschiedenis,
 * focus terug bij sluiten) en voegt een focus trap toe: Tab en Shift+Tab blijven in de dialoog, Escape sluit.
 * Alle tekst gaat via `textContent`; nergens `innerHTML`.
 */
import dialogHelper from 'components/dialogHelper/dialogHelper';
import layoutManager from 'components/layoutManager';

import 'components/formdialog.scss';
import 'elements/emby-button/emby-button';
import 'elements/emby-button/paper-icon-button-light';
import 'elements/emby-checkbox/emby-checkbox';
import './subtitles.scss';

import { element } from 'jelly-leon/recommendations/dialog';

import { isSubApiError } from './api';
import { ERROR_TEXT, SUB_STRINGS, type Tone } from './strings';

export { button, element } from 'jelly-leon/recommendations/dialog';

export interface SubDialog {
    dlg: HTMLElement;
    body: HTMLElement;
    footer: HTMLElement;
    /** Sluit direct, zonder de sluitbewaking. */
    close: () => void;
    /**
     * Sluitbewaking voor Escape en de sluitknop: geeft `fn` `false`, dan blijft de dialoog open (de afnemer vraagt zelf
     * bevestiging en roept daarna `close`).
     */
    setCloseGuard: (fn: () => boolean) => void;
    /** Wordt waar zodra de dialoog sluit (ook via terug in de browser). */
    isClosed: () => boolean;
    onClose: (fn: () => void) => void;
}

let idCounter = 0;
/** Een uniek element-ID binnen de pagina (voor aria-labelledby en label-for). */
export function uniqueId(prefix: string): string {
    idCounter += 1;
    return `${prefix}${idCounter}`;
}

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

function focusables(root: HTMLElement): HTMLElement[] {
    return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(el => el.offsetParent !== null || el === document.activeElement);
}

/** Houdt Tab binnen `dlg`; Escape sluit. Exporteerbaar voor de tests. */
export function trapFocus(dlg: HTMLElement, close: () => void): void {
    dlg.addEventListener('keydown', (event: KeyboardEvent) => {
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            close();
            return;
        }
        if (event.key !== 'Tab') return;
        const list = focusables(dlg);
        if (!list.length) return;
        const first = list[0];
        const last = list[list.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (event.shiftKey && (active === first || !dlg.contains(active))) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && (active === last || !dlg.contains(active))) {
            event.preventDefault();
            first.focus();
        }
    });
}

/** Open eigen dialogen, de bovenste achteraan (W2 met de editor erboven). */
const openStack: HTMLElement[] = [];

/**
 * Modale focus voor de bovenste eigen dialoog: komt de focus erbuiten terecht (op de pagina, in de dialoog eronder,
 * of op `body` omdat de knop werd uitgeschakeld of weggehaald), dan gaat ze terug naar het eerste element in de
 * dialoog; Tab en Escape werken dan ook vanaf `body`. Een upstream-dialoog daarboven blijft ongemoeid.
 * Geeft de opruimfunctie terug.
 */
export function recoverFocus(dlg: HTMLElement, close: () => void): () => void {
    openStack.push(dlg);
    const isTop = () => openStack[openStack.length - 1] === dlg;
    const onKey = (event: KeyboardEvent) => {
        const active = document.activeElement;
        if ((active && active !== document.body) || !isTop()) return;
        if (event.key === 'Escape') {
            event.preventDefault();
            close();
        } else if (event.key === 'Tab') {
            const list = focusables(dlg);
            if (!list.length) return;
            event.preventDefault();
            (event.shiftKey ? list[list.length - 1] : list[0]).focus();
        }
    };
    const onFocusIn = (event: FocusEvent) => {
        const target = event.target as HTMLElement | null;
        if (!isTop() || !target || typeof target.closest !== 'function' || dlg.contains(target)) return;
        if (target.closest('.dialogContainer') && !target.closest('.jlSubDialog')) return;
        focusables(dlg)[0]?.focus();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('focusin', onFocusIn);
    return () => {
        document.removeEventListener('keydown', onKey);
        document.removeEventListener('focusin', onFocusIn);
        const index = openStack.indexOf(dlg);
        if (index >= 0) openStack.splice(index, 1);
    };
}

/**
 * Opent een dialoog met kop en sluitknop. `wide`: over de volle breedte (editor W3). `returnFocus`: krijgt de focus
 * terug bij sluiten (standaard het element dat bij het openen de focus had).
 */
export function openSubDialog(title: string, className: string, wide = false, returnFocus?: HTMLElement | null): SubDialog {
    const dlg = dialogHelper.createDialog({
        removeOnClose: true,
        scrollY: true,
        size: wide || layoutManager.tv ? 'fullscreen' : 'small'
    }) as HTMLElement;
    dlg.classList.add('formDialog', 'jlSubDialog', className);
    dlg.setAttribute('role', 'dialog');
    dlg.setAttribute('aria-modal', 'true');

    const head = element('div', 'formDialogHeader');
    const close = element('button', 'btnCancel autoSize jlSubClose');
    close.setAttribute('is', 'paper-icon-button-light');
    close.type = 'button';
    close.title = SUB_STRINGS.close;
    close.setAttribute('aria-label', SUB_STRINGS.close);
    const icon = element('span', 'material-icons arrow_back');
    icon.setAttribute('aria-hidden', 'true');
    close.appendChild(icon);
    const heading = element('h3', 'formDialogHeaderTitle', title);
    heading.id = uniqueId('jlSubTitle');
    dlg.setAttribute('aria-labelledby', heading.id);
    head.append(close, heading);

    const content = element('div', 'formDialogContent smoothScrollY');
    const body = element('div', 'dialogContentInner jlSubBody');
    content.appendChild(body);
    const footer = element('div', 'formDialogFooter jlSubFooter');
    dlg.append(head, content, footer);

    // Upstream geeft de focus alleen op tv terug; hier altijd (toetsenbord en schermlezer).
    const opener = returnFocus ?? document.activeElement as HTMLElement | null;
    let closed = false;
    const listeners: (() => void)[] = [];
    const markClosed = () => {
        if (closed) return;
        closed = true;
        for (const fn of listeners) {
            try {
                fn();
            } catch {
                // Opruimen mag het sluiten niet breken.
            }
        }
    };
    dlg.addEventListener('closing', markClosed);
    dlg.addEventListener('close', markClosed);
    dlg.addEventListener('close', () => {
        if (opener && opener !== document.body && opener.isConnected) opener.focus();
    });
    const closeDialog = () => {
        markClosed();
        if (dlg.isConnected) dialogHelper.close(dlg);
    };
    let guard: (() => boolean) | null = null;
    const requestClose = () => {
        if (!closed && guard && !guard()) return;
        closeDialog();
    };
    close.addEventListener('click', requestClose);
    trapFocus(dlg, requestClose);
    listeners.push(recoverFocus(dlg, requestClose));
    dialogHelper.open(dlg).catch(() => undefined);
    // Begin bij de sluitknop: een schermlezer leest daarna de titel (aria-labelledby).
    setTimeout(() => close.focus(), 0);
    return {
        dlg,
        body,
        footer,
        close: closeDialog,
        setCloseGuard: fn => {
            guard = fn;
        },
        isClosed: () => closed,
        onClose: fn => listeners.push(fn)
    };
}

/** Een melding in `parent` (vervangt de vorige met dezelfde klasse). `role=status` of `alert` voor de schermlezer. */
export function message(parent: HTMLElement, className: string, text: string, alert = false): HTMLElement {
    let el = Array.from(parent.children).find(c => c.classList.contains(className)) as HTMLElement | undefined;
    if (!el) {
        el = element('p', `jlSubMessage ${className}`);
        parent.appendChild(el);
    }
    el.setAttribute('role', alert ? 'alert' : 'status');
    el.textContent = text;
    return el;
}

export function toneClass(tone: Tone): string {
    return `jlSubTone-${tone}`;
}

/** Meldingen per status; bij 409 en 422 eerst per reden of code uit {@link REASON_TEXT}. */
const STATUS_TEXT: Readonly<Record<number, string>> = {
    403: ERROR_TEXT.e403,
    404: ERROR_TEXT.e404,
    409: ERROR_TEXT.e409,
    412: ERROR_TEXT.e412,
    422: ERROR_TEXT.e422,
    428: ERROR_TEXT.e428,
    501: ERROR_TEXT.e501
};
/* eslint-disable @typescript-eslint/naming-convention -- sleutels zijn <status>:<reden of code> van de server */
const REASON_TEXT: Readonly<Record<string, string>> = {
    '409:idempotency_in_progress': ERROR_TEXT.e409InProgress,
    '409:job_already_queued': ERROR_TEXT.e409Queued,
    '409:revision_conflict': ERROR_TEXT.e409Revision,
    '409:depublish_failed': ERROR_TEXT.e409Depublish,
    '409:not_published': ERROR_TEXT.e409NotPublished,
    '409:queue_unavailable': ERROR_TEXT.e409Queue,
    '422:quality_blocked': ERROR_TEXT.e422Quality,
    '422:no_text_source': ERROR_TEXT.e422NoSource,
    '422:source_is_image_subtitle': ERROR_TEXT.e422Image,
    '422:language_pair_unsupported': ERROR_TEXT.e422Language,
    '422:unsupported': SUB_STRINGS.syncUnsupported
};
/* eslint-enable @typescript-eslint/naming-convention */

/** De leesbare Nederlandse melding bij een fout van de server (409, 412, 422, 428, 501, 503 …). */
export function errorText(error: unknown): string {
    if (!isSubApiError(error)) return ERROR_TEXT.other;
    const { status, code, reason } = error;
    if (status === 503) {
        const retry = error.retryAfterS === undefined ? ERROR_TEXT.e503RetrySoon : ERROR_TEXT.e503Retry.replace('{s}', String(error.retryAfterS));
        return `${ERROR_TEXT.e503} ${retry}`;
    }
    return REASON_TEXT[`${status}:${reason}`] ?? REASON_TEXT[`${status}:${code}`] ?? STATUS_TEXT[status] ?? ERROR_TEXT.other;
}

/** Zet `btn` uit tot Retry-After verstreken is (503); daarna weer aan, zolang de dialoog open is. */
export function respectRetryAfter(btn: HTMLButtonElement | null, error: unknown, isClosed: () => boolean): void {
    if (!btn || !isSubApiError(error) || error.status !== 503) return;
    const seconds = error.retryAfterS ?? 5;
    btn.disabled = true;
    setTimeout(() => {
        if (!isClosed()) btn.disabled = false;
    }, seconds * 1000);
}

/**
 * Omhult een klikhandler: een fout (ook een afgewezen belofte) in de fork-code komt nooit bij upstream; de dialoog
 * toont dan een algemene melding.
 */
export function safe(parent: HTMLElement, fn: () => unknown): () => void {
    return () => {
        try {
            Promise.resolve(fn()).catch(() => message(parent, 'jlSubError', ERROR_TEXT.other, true));
        } catch {
            message(parent, 'jlSubError', ERROR_TEXT.other, true);
        }
    };
}
