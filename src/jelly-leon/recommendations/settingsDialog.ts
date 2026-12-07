/**
 * Dialoog "Aanbevelingen aanpassen" (W-4): de schakelaars uit `settings/me`, de lijst "Niet interessant" en
 * "Wis mijn aanbevelingsgegevens". Een veld dat de server (nog) niet levert, wordt niet getoond. Er wordt alleen
 * naar de eigen aanbevelings-API geschreven: nooit naar een route voor kijkgegevens, favorieten of voortgang.
 */
import toast from 'components/toast/toast';

import {
    deleteFeedback,
    forgetMyData,
    getFeedbackList,
    getSettings,
    httpStatus,
    idKey,
    loadItems,
    putSettings,
    type RecFeedbackEntry,
    type RecSettings
} from './api';
import { button, type DialogContext, element, note, openDialog } from './dialog';
import { REC_STRINGS } from './strings';

const L = REC_STRINGS.settingLabels;
type Patch = Record<string, unknown>;

const BOOLEANS = [ 'enabled', 'history_paused', 'show_reasons', 'household_share_mine', 'household_use_others', 'evaluation_opt_out' ] as const;
const EXPLORATION: [ string, number | null ][] = [
    [ REC_STRINGS.exploration.default, null ], [ REC_STRINGS.exploration.low, 0.1 ],
    [ REC_STRINGS.exploration.mid, 0.25 ], [ REC_STRINGS.exploration.high, 0.4 ]
];

function field(parent: HTMLElement, key: string, locked: Set<string>): HTMLElement {
    const wrap = element('div', `jlSetting jlSetting-${key}`);
    if (locked.has(key)) {
        wrap.classList.add('jlLocked');
        note(wrap, REC_STRINGS.lockedByAdmin, 'jlLockedNote');
    }
    parent.appendChild(wrap);
    return wrap;
}

function checkbox(label: string, checked: boolean, disabled: boolean, onChange: (value: boolean) => void): HTMLElement {
    const wrap = element('label', 'emby-checkbox-label');
    const input = element('input');
    input.type = 'checkbox';
    input.setAttribute('is', 'emby-checkbox');
    input.checked = checked;
    input.disabled = disabled;
    input.addEventListener('change', () => onChange(input.checked));
    wrap.append(input, element('span', 'checkboxLabel', label));
    return wrap;
}

function select(label: string, options: [ string, string ][], current: string, disabled: boolean, onChange: (value: string) => void): HTMLElement {
    const wrap = element('div', 'selectContainer');
    const sel = element('select');
    sel.setAttribute('is', 'emby-select');
    sel.setAttribute('label', label);
    for (const [ text, value ] of options) {
        const opt = element('option', '', text);
        opt.value = value;
        sel.appendChild(opt);
    }
    sel.value = current;
    sel.disabled = disabled;
    sel.addEventListener('change', () => onChange(sel.value));
    wrap.appendChild(sel);
    return wrap;
}

/** Bouwt de schakelaars; `patch` verzamelt alleen wat de gebruiker wijzigt. */
function renderSettings(parent: HTMLElement, settings: RecSettings, patch: Patch): void {
    const locked = new Set(settings.locked_fields ?? []);
    const has = (key: string) => key in settings;
    const set = (key: string, value: unknown) => {
        patch[key] = value;
    };

    for (const key of BOOLEANS) {
        if (!has(key)) continue;
        const wrap = field(parent, key, locked);
        wrap.appendChild(checkbox(L[key], Boolean(settings[key]), locked.has(key), v => set(key, v)));
        if (key === 'household_share_mine') note(wrap, REC_STRINGS.householdInfo);
    }
    if (has('home_row_position')) {
        const wrap = field(parent, 'home_row_position', locked);
        const options = Object.entries(REC_STRINGS.positions).map(([ value, text ]) => [ text, value ] as [ string, string ]);
        wrap.appendChild(select(L.home_row_position, options, String(settings.home_row_position), locked.has('home_row_position'), v => set('home_row_position', v)));
    }
    if (has('include_types')) {
        const wrap = field(parent, 'include_types', locked);
        const chosen = new Set(settings.include_types ?? []);
        for (const [ value, text ] of Object.entries(REC_STRINGS.types)) {
            wrap.appendChild(checkbox(text, chosen.has(value), locked.has('include_types'), on => {
                if (on) {
                    chosen.add(value);
                } else {
                    chosen.delete(value);
                }
                set('include_types', [ ...chosen ]);
            }));
        }
    }
    if (has('anime_mode')) {
        const wrap = field(parent, 'anime_mode', locked);
        const options = Object.entries(REC_STRINGS.animeModes).map(([ value, text ]) => [ text, value ] as [ string, string ]);
        wrap.appendChild(select(L.anime_mode, options, String(settings.anime_mode), locked.has('anime_mode'), v => set('anime_mode', v)));
    }
    if (has('exploration_level')) {
        const wrap = field(parent, 'exploration_level', locked);
        const current = settings.exploration_level ?? null;
        const options = EXPLORATION.map(([ text, value ]) => [ text, String(value) ] as [ string, string ]);
        if (!EXPLORATION.some(([ , value ]) => value === current)) options.push([ String(current), String(current) ]);
        wrap.appendChild(select(L.exploration_level, options, String(current), locked.has('exploration_level'),
            v => set('exploration_level', v === 'null' ? null : Number(v))));
    }
}

async function renderFeedback(parent: HTMLElement, ctx: DialogContext): Promise<void> {
    const { apiClient, userId } = ctx;
    const list = element('ul', 'jlFeedbackList');
    parent.appendChild(list);
    let cursor: string | undefined;
    const more = button(REC_STRINGS.more, 'jlFeedbackMore', () => {
        load().catch(() => toast(REC_STRINGS.dialogUnavailable));
    });
    more.hidden = true;
    parent.appendChild(more);

    async function load(): Promise<void> {
        const page = await getFeedbackList(apiClient, cursor);
        const entries = (Array.isArray(page.items) ? page.items : []).filter((e: RecFeedbackEntry) => e.kind === 'not_interested');
        const items = await loadItems(apiClient, userId, entries.map(e => e.item_id));
        for (const entry of entries) {
            const li = element('li', 'jlFeedbackRow');
            li.setAttribute('data-feedback-id', entry.feedback_id);
            li.appendChild(element('span', 'jlFeedbackName', items.get(idKey(entry.item_id))?.Name ?? ''));
            const undo = button(REC_STRINGS.undo, 'button-link jlFeedbackUndo', () => {
                undo.disabled = true;
                deleteFeedback(apiClient, entry.feedback_id)
                    .then(() => {
                        li.remove();
                        ctx.onChanged();
                    })
                    .catch(() => {
                        undo.disabled = false;
                        toast(REC_STRINGS.undoFailed);
                    });
            });
            li.appendChild(undo);
            list.appendChild(li);
        }
        cursor = page.next_cursor ?? undefined;
        more.hidden = !cursor;
        if (!list.children.length) note(parent, REC_STRINGS.feedbackEmpty, 'jlFeedbackEmpty');
    }
    await load();
}

function renderForget(parent: HTMLElement, ctx: DialogContext): void {
    const box = element('div', 'jlForget');
    box.appendChild(element('h4', '', REC_STRINGS.forgetTitle));
    note(box, REC_STRINGS.forgetInfo);
    const input = element('input', 'jlForgetInput');
    input.type = 'text';
    input.autocomplete = 'off';
    input.setAttribute('aria-label', REC_STRINGS.forgetTitle);
    const run = button(REC_STRINGS.forgetTitle, 'raised jlForgetButton', () => {
        if (input.value !== 'WIS') return; // zonder exact "WIS" gaat er geen verzoek de deur uit
        run.disabled = true;
        forgetMyData(ctx.apiClient, input.value)
            .then(() => {
                input.value = '';
                toast(REC_STRINGS.forgetDone);
                ctx.onChanged();
            })
            .catch(() => toast(REC_STRINGS.forgetFailed))
            .finally(() => {
                run.disabled = input.value !== 'WIS';
            });
    });
    run.disabled = true;
    input.addEventListener('input', () => {
        run.disabled = input.value !== 'WIS';
    });
    box.append(input, run);
    parent.appendChild(box);
}

export function openSettingsDialog(ctx: DialogContext): void {
    const { apiClient } = ctx;
    const dialog = openDialog(REC_STRINGS.settingsTitle, 'jlSettingsDialog');
    const save = button(REC_STRINGS.onboardingSave, 'raised button-submit jlSettingsSave', () => undefined);
    dialog.footer.appendChild(save);
    save.hidden = true;

    async function show(): Promise<void> {
        dialog.body.innerHTML = '';
        note(dialog.body, REC_STRINGS.dialogLoading, 'jlDialogLoading');
        let loaded: Awaited<ReturnType<typeof getSettings>>;
        try {
            loaded = await getSettings(apiClient);
        } catch {
            dialog.body.innerHTML = '';
            note(dialog.body, REC_STRINGS.dialogUnavailable, 'jlDialogUnavailable');
            return;
        }
        const { etag, settings } = loaded;
        const patch: Patch = {};
        dialog.body.innerHTML = '';
        const form = element('div', 'jlSettingsForm');
        dialog.body.appendChild(form);
        renderSettings(form, settings, patch);
        const message = element('div', 'jlSettingsMessage');
        dialog.body.appendChild(message);

        save.hidden = false;
        save.onclick = () => {
            if (!Object.keys(patch).length) {
                dialog.close();
                return;
            }
            save.disabled = true;
            putSettings(apiClient, patch as RecSettings, etag)
                .then(() => {
                    dialog.close();
                    ctx.onChanged();
                })
                .catch((error: unknown) => {
                    save.disabled = false;
                    message.innerHTML = '';
                    if (httpStatus(error) === 412) {
                        // Nooit stil overschrijven: de gebruiker laadt de nieuwste instellingen opnieuw.
                        note(message, REC_STRINGS.conflict, 'jlSettingsConflict');
                        message.appendChild(button(REC_STRINGS.reload, 'raised jlSettingsReload', () => {
                            show().catch(() => undefined);
                        }));
                    } else {
                        note(message, REC_STRINGS.saveFailed, 'jlSettingsError');
                    }
                });
        };
        save.disabled = false;

        const feedback = element('div', 'jlFeedback');
        feedback.appendChild(element('h4', '', REC_STRINGS.feedbackTitle));
        dialog.body.appendChild(feedback);
        renderFeedback(feedback, ctx).catch(() => note(feedback, REC_STRINGS.dialogUnavailable, 'jlDialogUnavailable'));
        renderForget(dialog.body, ctx);
    }
    show().catch(() => undefined);
}
