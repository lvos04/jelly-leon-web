/**
 * Jelly Leon: scherm "Instellingen → Afspelen → Dit apparaat" (W4) en de bevestigingsproef (W5), bouwplan B03 §F5.6.1.
 *
 * Toestanden: laden, leeg, fout, onbekend (probe niet ondersteund), geen rechten (kind) en module uit. Een kind
 * (E6 zonder `stats`, fail-closed) ziet alleen de mogelijkhedentabel: geen knoppen en geen schakelaar; de server
 * weigert E7, E8 en E8b voor een kind ook zelf (403 `kid_profile`). Beslissen kan de gebruiker zelf (E7) of de
 * beheerder (E11, niet hier) — BG-26.
 *
 * Alle afhankelijkheden komen via {@link DevicePageDeps}, zodat de tests het scherm zonder server kunnen tekenen.
 */
import type { ApiClient } from 'jellyfin-apiclient';

import type { AdviceRule, ClientRole, ProbeReport } from 'jelly-leon/deviceProfile/types';
import type { Dialog } from 'jelly-leon/recommendations/dialog';

import { asDeviceApiError, type DeviceDetail, decideRule, forgetDevice, loadDevice, setClientAdvice } from './api';
import { capabilityRows, lastProbeReport, rememberProbeReport } from './capabilities';
import { DEVICE_STRINGS as S } from './strings';
import { findTrialTitles, playTrial, reportTrial, type EventsLike, type ManagerLike, type TrialItem } from './trial';

export const PAGE_CLASS = 'jlDevicePage';

export interface DevicePageDeps {
    apiClient: ApiClient;
    userId: string;
    /** Rol van deze client volgens de haak H-DEVICEPROFILE (bepaalt of de opt-in-schakelaar er staat). */
    role: ClientRole;
    deviceId: string;
    /** Kan deze browser zijn mogelijkheden melden (MediaCapabilities)? */
    probeSupported: boolean;
    collectProbe: () => Promise<ProbeReport>;
    sendProbe: (report: ProbeReport) => Promise<boolean>;
    confirm: (text: string) => Promise<boolean>;
    openDialog: (title: string, className: string) => Dialog;
    manager: ManagerLike;
    events: EventsLike;
    /** Na een wijziging: het advies opnieuw ophalen bij de volgende start. */
    invalidateAdvice: () => void;
    /** Zet de lokale opt-in-stand (contract S-G4-21: sleutel `jl_device_client_advice:<deviceId>`). */
    setLocalOptIn: (enabled: boolean, deviceId: string) => void;
    /** Wacht tot de speler weer weg is, voordat de vragen verschijnen. */
    waitForReturn?: () => Promise<void>;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
}

function btn(text: string, className: string, onClick: () => void): HTMLButtonElement {
    const b = el('button', `raised button-alt ${className}`, text);
    b.setAttribute('is', 'emby-button');
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
}

/** Start een belofte zonder erop te wachten; elke fout is al in de methode zelf afgehandeld. */
function fire(promise: Promise<unknown>): void {
    promise.catch(() => undefined);
}

function formatDate(iso: string | null | undefined): string {
    if (!iso) return '';
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('nl-NL', { dateStyle: 'medium', timeStyle: 'short' });
}

/** Is dit een kinderprofiel? E6 laat `stats` weg voor een kind; ontbreekt het, dan geen knoppen (fail-closed). */
export function isKidView(detail: DeviceDetail): boolean {
    return !detail.stats || typeof detail.stats !== 'object';
}

/** "Beperking: geen Direct Play voor mkv + ac3" */
export function describeRule(rule: AdviceRule): string {
    const effect = rule.effect ?? {};
    const parts: string[] = [];
    if (effect.direct_play) parts.push(S.effects[effect.direct_play] ?? effect.direct_play);
    if (effect.prefer) parts.push(S.effects[effect.prefer] ?? effect.prefer);
    for (const [ key, value ] of Object.entries(effect.options ?? {})) {
        if (key === 'maxAudioChannels') parts.push(S.effects.maxAudioChannels.replace('{0}', String(value)));
        else parts.push(`${(S.options as Record<string, string>)[key] ?? key} ${value ? S.effects.on : S.effects.off}`);
    }
    if (effect.codec_conditions?.length) parts.push(S.effects.conditions);
    const scope = Object.values(rule.scope ?? {}).filter(v => v !== null && v !== undefined && v !== '').map(String);
    const kind = S.kinds[rule.kind] ?? rule.kind;
    return `${kind}: ${parts.join(', ') || '—'} voor ${scope.join(' + ') || S.scopeAll}`;
}

function stateText(rule: AdviceRule): string {
    const state = S.states[rule.state] ?? rule.state;
    const by = rule.decided_role ? ` ${S.decidedBy[rule.decided_role]}` : '';
    const since = formatDate(rule.decided_at);
    const sinceText = since ? ` ${S.since} ${since}` : '';
    return `${state}${by}${sinceText}`;
}

/** Kan over deze regel nog beslist worden (bevestigingsproef)? */
export function canTrial(rule: AdviceRule): boolean {
    return rule.state === 'voorgesteld' || rule.state === 'te_herbevestigen' || rule.state === 'waargenomen';
}

function errorText(error: unknown): string {
    const e = asDeviceApiError(error);
    if (e?.status === 412) return S.errors.stale;
    return (e && (S.errors as Record<string, string>)[e.code]) ?? S.errors.generic;
}

function defaultWaitForReturn(): Promise<void> {
    return new Promise(resolve => {
        const started = Date.now();
        const tick = () => {
            if (!window.location.hash.includes('/video') || Date.now() - started > 10_000) {
                setTimeout(resolve, 300);
            } else {
                setTimeout(tick, 200);
            }
        };
        tick();
    });
}

export class DevicePage {
    private readonly root: HTMLElement;
    private readonly deps: DevicePageDeps;
    private status: HTMLElement;
    private detail: DeviceDetail | undefined;
    private etag: string | null = null;

    constructor(root: HTMLElement, deps: DevicePageDeps) {
        this.root = root;
        this.deps = deps;
        this.status = el('p', 'jlDeviceStatus');
        this.status.setAttribute('role', 'status');
        this.status.setAttribute('aria-live', 'polite');
    }

    private say(text: string): void {
        this.status.textContent = text;
    }

    private frame(): HTMLElement {
        while (this.root.firstChild) this.root.firstChild.remove();
        this.root.classList.add(PAGE_CLASS);
        this.root.appendChild(el('h2', 'sectionTitle', S.title));
        const body = el('div', 'jlDeviceBody');
        this.root.append(body, this.status);
        return body;
    }

    /** Haalt E6 op en tekent het scherm. */
    async load(): Promise<void> {
        const body = this.frame();
        body.appendChild(el('p', 'jlDeviceLoading', S.loading));
        const result = await loadDevice(this.deps.apiClient);
        const view = this.frame();
        if (result.kind === 'absent') {
            view.appendChild(el('p', 'jlDeviceModuleOff', S.moduleOff));
            return;
        }
        if (result.kind === 'error') {
            view.appendChild(el('p', 'jlDeviceError', S.error));
            if (result.traceId) view.appendChild(el('p', 'jlDeviceTrace fieldDescription', `${S.errorTrace}: ${result.traceId}`));
            view.appendChild(btn(S.retry, 'jlDeviceRetry', () => fire(this.load())));
            return;
        }
        this.detail = result.detail;
        this.etag = result.etag;
        this.render(view, result.detail);
    }

    private render(view: HTMLElement, detail: DeviceDetail): void {
        const kid = isKidView(detail);
        const rules = Array.isArray(detail.rules) ? detail.rules : [];
        const report = lastProbeReport();

        const role = el('p', 'jlDeviceRole');
        role.append(el('strong', '', `${S.role}: `), document.createTextNode(S.roles[detail.role ?? this.deps.role] ?? S.roles.unknown));
        view.appendChild(role);

        if (kid) view.appendChild(el('p', 'jlDeviceKid fieldDescription', S.kidNoRights));
        if (!this.deps.probeSupported) view.appendChild(el('p', 'jlDeviceUnsupported', S.probeUnsupported));
        if (!rules.length && !report && !detail.first_seen) view.appendChild(el('p', 'jlDeviceEmpty', S.empty));

        this.renderCapabilities(view, report, kid);
        if (!kid) this.renderOptIn(view, detail);
        this.renderRules(view, rules, kid);

        if (!kid) {
            const actions = el('div', 'jlDeviceActions');
            actions.appendChild(btn(S.retest, 'jlDeviceRetest', () => fire(this.retest())));
            actions.appendChild(btn(S.forget, 'jlDeviceForget', () => fire(this.forget())));
            view.appendChild(actions);
        }
    }

    private renderCapabilities(view: HTMLElement, report: ProbeReport | undefined, kid: boolean): void {
        view.appendChild(el('h3', 'sectionTitle', S.capabilities));
        const rows = capabilityRows(report);
        if (!rows.length) {
            view.appendChild(el('p', 'jlDeviceNoCaps fieldDescription', kid ? S.capabilitiesNoneKid : S.capabilitiesNone));
            return;
        }
        const table = el('table', 'jlDeviceCaps');
        const head = el('tr');
        for (const title of [ S.colFormat, S.colSupported, S.colSource, S.colDate ]) head.appendChild(el('th', '', title));
        table.appendChild(el('thead')).appendChild(head);
        const tbody = el('tbody');
        for (const row of rows) {
            const tr = el('tr');
            let answer: string = S.unknown;
            if (row.supported === true) answer = S.yes;
            else if (row.supported === false) answer = S.no;
            for (const text of [ row.format, answer, row.source, formatDate(row.measuredAt) ]) tr.appendChild(el('td', '', text));
            tbody.appendChild(tr);
        }
        table.appendChild(tbody);
        view.appendChild(table);
        const extra: string[] = [];
        if (report?.display) {
            const hdr = report.display.video_dynamic_range_high ?? report.display.dynamic_range_high;
            let hdrText: string = S.unknown;
            if (hdr === true) hdrText = S.yes;
            else if (hdr === false) hdrText = S.no;
            extra.push(`${S.screenHdr}: ${hdrText}`);
        }
        extra.push(`${S.audioChannels}: ${report?.audio?.max_channel_count ?? S.unknown}`);
        view.appendChild(el('p', 'jlDeviceScreen fieldDescription', extra.join(' · ')));
    }

    private renderOptIn(view: HTMLElement, detail: DeviceDetail): void {
        if (this.deps.role !== 'official_app_serverweb') return;
        const label = el('label', 'checkboxContainer jlDeviceOptIn');
        const box = el('input');
        box.type = 'checkbox';
        box.setAttribute('is', 'emby-checkbox');
        box.checked = detail.client_advice === true;
        label.append(box, el('span', '', S.optInLabel));
        view.append(label, el('div', 'fieldDescription checkboxFieldDescription', S.optInHelp));
        box.addEventListener('change', () => fire(this.toggleOptIn(box)));
    }

    private renderRules(view: HTMLElement, rules: AdviceRule[], kid: boolean): void {
        view.appendChild(el('h3', 'sectionTitle', S.rules));
        if (!rules.length) {
            view.appendChild(el('p', 'jlDeviceNoRules fieldDescription', S.rulesNone));
            return;
        }
        const list = el('ul', 'jlDeviceRules');
        for (const rule of rules) {
            const item = el('li', 'jlDeviceRule');
            item.dataset.ruleId = rule.rule_id;
            item.dataset.state = rule.state;
            item.append(el('span', 'jlDeviceRuleText', describeRule(rule)), el('span', 'jlDeviceRuleState', ` — ${stateText(rule)}`));
            if (!kid) {
                if (canTrial(rule)) item.appendChild(btn(S.trial, 'jlDeviceTrial', () => fire(this.trial(rule))));
                if (rule.state !== 'ingetrokken') item.appendChild(btn(S.reject, 'jlDeviceReject', () => fire(this.reject(rule))));
            }
            list.appendChild(item);
        }
        view.appendChild(list);
    }

    private async afterChange(message: string): Promise<void> {
        this.deps.invalidateAdvice();
        await this.load();
        this.say(message);
    }

    private async failed(error: unknown): Promise<void> {
        const text = errorText(error);
        if (asDeviceApiError(error)?.status === 412) await this.load();
        this.say(text);
    }

    /** "Opnieuw testen": probe opnieuw (E2). */
    async retest(): Promise<void> {
        if (!this.detail || isKidView(this.detail)) return;
        this.say(S.retestBusy);
        try {
            const report = await this.deps.collectProbe();
            rememberProbeReport(report);
            const sent = await this.deps.sendProbe(report);
            await this.afterChange(sent ? S.retestDone : S.retestFailed);
        } catch {
            this.say(S.retestFailed);
        }
    }

    /** "Regel afwijzen" (E7 reject). */
    async reject(rule: AdviceRule): Promise<void> {
        if (!this.detail || isKidView(this.detail)) return;
        try {
            await decideRule(this.deps.apiClient, rule, 'reject');
            await this.afterChange(S.rejected);
        } catch (error) {
            await this.failed(error);
        }
    }

    /** "Vergeet dit apparaat" (E8), alleen na de bevestigingsvraag. */
    async forget(): Promise<void> {
        if (!this.detail || isKidView(this.detail)) return;
        if (!await this.deps.confirm(S.forgetConfirm)) return;
        try {
            await forgetDevice(this.deps.apiClient);
            rememberProbeReport(undefined);
            this.deps.setLocalOptIn(false, this.deps.deviceId);
            await this.afterChange(S.forgetDone);
        } catch {
            this.say(S.forgetFailed);
        }
    }

    /** Schakelaar "Jelly Leon-advies gebruiken op dit apparaat" (E8b). */
    async toggleOptIn(box: HTMLInputElement): Promise<void> {
        if (!this.detail || isKidView(this.detail)) return;
        const wanted = box.checked;
        try {
            const now = await setClientAdvice(this.deps.apiClient, wanted, this.etag);
            this.deps.setLocalOptIn(now, this.deps.deviceId);
            await this.afterChange('');
        } catch (error) {
            box.checked = !wanted;
            if (asDeviceApiError(error)?.code === 'device_excluded') {
                this.say(S.optInExcluded);
            } else {
                await this.failed(error);
            }
        }
    }

    /** Bevestigingsproef (W5). */
    async trial(rule: AdviceRule): Promise<void> {
        if (!this.detail || isKidView(this.detail)) return;
        const dialog = this.deps.openDialog(S.trialTitle, 'jlDeviceTrialDialog');
        dialog.body.append(el('p', 'jlTrialIntro', S.trialIntro), el('p', 'jlTrialCandidate', `${S.trialCandidate}: ${describeRule(rule)}`));
        const searching = el('p', 'jlTrialSearching', S.trialSearching);
        dialog.body.appendChild(searching);
        const titles = await findTrialTitles(this.deps.apiClient, this.deps.userId, rule);
        searching.remove();
        if (!titles.length) {
            dialog.body.appendChild(el('p', 'jlTrialNoTitle', S.trialNoTitle));
            dialog.footer.appendChild(btn(S.close, 'jlTrialClose', dialog.close));
            return;
        }
        const label = el('label', 'selectLabel', S.trialChoose);
        const select = el('select', 'jlTrialTitle');
        select.setAttribute('is', 'emby-select');
        for (const item of titles) {
            const option = el('option', '', item.Name ?? item.Id ?? '');
            option.value = item.Id ?? '';
            select.appendChild(option);
        }
        label.appendChild(select);
        dialog.body.appendChild(label);
        dialog.footer.append(
            btn(S.trialStart, 'jlTrialStart', () => {
                const item = titles.find(t => t.Id === select.value) ?? titles[0];
                dialog.close();
                fire(this.runTrial(rule, item));
            }),
            btn(S.cancel, 'jlTrialCancel', dialog.close)
        );
    }

    async runTrial(rule: AdviceRule, item: TrialItem): Promise<void> {
        this.say(S.trialPlaying);
        const playback = await playTrial(item, rule, this.deps.manager, this.deps.events);
        if (playback.kind === 'aborted') {
            this.say('');
            return;
        }
        await (this.deps.waitForReturn ?? defaultWaitForReturn)();
        if (playback.kind === 'error') {
            // Fout bij het afspelen: automatisch "afgewezen (technisch)".
            try {
                await decideRule(this.deps.apiClient, rule, 'reject');
                await this.afterChange(S.trialRejectedTechnical);
            } catch (error) {
                await this.failed(error);
            }
            return;
        }
        const sessionId = await reportTrial(this.deps.apiClient, item, playback);
        this.askQuestions(rule, sessionId);
    }

    private askQuestions(rule: AdviceRule, sessionId: string | undefined): void {
        const dialog = this.deps.openDialog(S.trialTitle, 'jlDeviceTrialDialog');
        if (!sessionId) dialog.body.appendChild(el('p', 'jlTrialNotDirect', S.trialNotDirect));
        const boxes = S.trialQuestions.map(question => {
            const label = el('label', 'checkboxContainer jlTrialQuestion');
            const box = el('input');
            box.type = 'checkbox';
            box.setAttribute('is', 'emby-checkbox');
            label.append(box, el('span', '', question));
            dialog.body.appendChild(label);
            return box;
        });
        const confirmButton = btn(S.trialConfirm, 'jlTrialConfirm', () => {
            dialog.close();
            fire(this.decideAfterTrial(rule, 'confirm', sessionId));
        });
        const update = () => {
            confirmButton.disabled = !boxes.every(b => b.checked);
        };
        for (const b of boxes) b.addEventListener('change', update);
        update();
        dialog.footer.append(confirmButton, btn(S.trialReject, 'jlTrialReject', () => {
            dialog.close();
            fire(this.decideAfterTrial(rule, 'reject'));
        }));
    }

    async decideAfterTrial(rule: AdviceRule, decision: 'confirm' | 'reject', sessionId?: string): Promise<void> {
        if (!this.detail || isKidView(this.detail)) return;
        try {
            await decideRule(this.deps.apiClient, rule, decision, decision === 'confirm' ? sessionId : undefined);
            await this.afterChange(decision === 'confirm' ? S.trialConfirmed : S.trialRejected);
        } catch (error) {
            await this.failed(error);
            // test_session_required: de regel blijft "voorgesteld"; het scherm toont de actuele stand.
            if (asDeviceApiError(error)?.code === 'test_session_required') {
                await this.load();
                this.say(S.errors.test_session_required);
            }
        }
    }
}
