/* eslint-disable @typescript-eslint/naming-convention -- de JSON-velden van E19 zijn snake_case */
/**
 * Jelly Leon: capaciteitsadvies bij de start van een groep (B03-025 webdeel, W10). Zonder extra upstream-haak: de
 * plugin omwikkelt `play` van de SyncPlay-controller van dit apparaat (dat is "Groep starten" en "Afspelen in groep":
 * beide eindigen in `SetNewQueue`). Faal-open: elke fout, 404/501, time-out of onbekend antwoord start de groep gewoon.
 * Een stock-client die via upstream `Join` binnenkomt raakt dit pad niet. Alleen `textContent`; niets in browseropslag.
 */
import type { ApiClient } from 'jellyfin-apiclient';

import { getAdmission, type Admission } from './api';
import { WT_STRINGS } from './strings';

export type AdmissionAdvice =
    | { kind: 'none' }
    | { kind: 'dialog', text: string, blocked: boolean };

/** Bepaalt of er een dialoog nodig is. Alleen `status: ok` zonder `blocked` is stil; alles anders waarschuwt. */
export function classifyAdmission(a: Admission | null | undefined): AdmissionAdvice {
    if (!a || typeof a !== 'object') return { kind: 'none' };
    const status = a.capacity?.status;
    const blocked = a.blocked === true;
    if (status === 'ok' && !blocked) return { kind: 'none' };
    if (status !== 'ok' && status !== 'krap' && status !== 'vol' && status !== 'onbekend' && !blocked) return { kind: 'none' };
    const free = a.capacity?.free_live_slots;
    const p = a.prediction;
    if (typeof free !== 'number') return { kind: 'dialog', text: WT_STRINGS.admissionUnknown, blocked };
    const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
    const total = n(a.participants);
    const direct = n(p?.direct_play);
    const transcode = n(p?.transcode);
    if (total !== undefined && direct !== undefined && transcode !== undefined) {
        return { kind: 'dialog', text: WT_STRINGS.admissionSummary(direct, total, transcode, free), blocked };
    }
    return { kind: 'dialog', text: typeof a.advice_nl === 'string' ? a.advice_nl : WT_STRINGS.admissionUnknown, blocked };
}

/** Eenvoudige dialoog in eigen DOM; levert `true` bij "Toch starten" en `false` bij "Annuleren" (of Escape). */
export function showAdmissionDialog(text: string, blocked: boolean, reason?: string): Promise<boolean> {
    return new Promise<boolean>(resolve => {
        const overlay = document.createElement('div');
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-label', WT_STRINGS.admissionTitle);
        overlay.setAttribute('data-jl-admission', blocked ? 'blocked' : 'warn');
        overlay.style.cssText = 'position:fixed;inset:0;z-index:100000;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.6)';
        const box = document.createElement('div');
        box.style.cssText = 'background:#202020;color:#fff;padding:1.5em;border-radius:4px;max-width:30em';
        const title = document.createElement('h2');
        title.textContent = WT_STRINGS.admissionTitle;
        const body = document.createElement('p');
        body.setAttribute('data-jl-admission-text', '');
        body.textContent = text;
        box.append(title, body);
        if (blocked || reason) {
            const why = document.createElement('p');
            why.setAttribute('data-jl-admission-reason', '');
            why.textContent = reason ?? WT_STRINGS.admissionBlockedReason;
            box.append(why);
        }
        const go = document.createElement('button');
        go.type = 'button';
        go.textContent = WT_STRINGS.startAnyway;
        go.disabled = blocked;
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.textContent = WT_STRINGS.cancel;
        const done = (value: boolean) => {
            document.removeEventListener('keydown', onKey, true);
            overlay.remove();
            resolve(value);
        };
        function onKey(e: KeyboardEvent) {
            if (e.key === 'Escape') done(false);
        }
        go.addEventListener('click', () => done(true));
        cancel.addEventListener('click', () => done(false));
        document.addEventListener('keydown', onKey, true);
        box.append(go, cancel);
        overlay.append(box);
        document.body.append(overlay);
        (blocked ? cancel : go).focus();
    });
}

interface PlayOptions { items?: { Id?: string }[], ids?: string[] }
interface ControllerLike { play?: (options: PlayOptions) => unknown, __jlAdmission?: boolean }

export interface AdmissionDeps {
    getApiClient: () => ApiClient | null | undefined;
    getGroupId: () => string | null | undefined;
}

/** Omwikkelt `play` één keer; elke fout in de fork-code valt terug op het upstream-gedrag. */
export function installAdmissionGuard(controller: ControllerLike | null | undefined, deps: AdmissionDeps): void {
    if (!controller || typeof controller.play !== 'function' || controller.__jlAdmission) return;
    const original = controller.play;
    controller.__jlAdmission = true;
    // De terugkeer is bewust die van upstream (belofte of waarde), of de belofte van de bewaking.
    // eslint-disable-next-line sonarjs/function-return-type
    controller.play = function (this: unknown, options: PlayOptions): unknown {
        const upstream = () => original.call(this, options);
        let advice: Promise<boolean>;
        try {
            const apiClient = deps.getApiClient();
            const groupId = deps.getGroupId();
            if (!apiClient || !groupId) return upstream();
            const itemId = options?.items?.[0]?.Id ?? options?.ids?.[0];
            advice = getAdmission(apiClient, groupId, itemId).then(async a => {
                const c = classifyAdmission(a);
                if (c.kind === 'none') return true;
                const start = await showAdmissionDialog(c.text, c.blocked);
                return start;
            }).catch(() => true);
        } catch {
            return upstream();
        }
        return advice.then(start => (start ? upstream() : undefined));
    };
}
/* eslint-enable @typescript-eslint/naming-convention */
