/**
 * Jelly Leon: overlapwaarschuwing in de opname-editor (B03-012 webdeel, EX38), handler van haak `livetv.recording`
 * (JLW-0014, `recordingeditor.js`). De server beslist (`POST /media/v1/livetv/overlap-check`, alleen beheerder):
 * de waarschuwing verschijnt alleen als álle tuners overlap melden. Bij 404/403/fout of zonder overlap blijft de
 * dialoog gelijk aan upstream. Alleen `createElement` + `textContent`; geen browseropslag.
 */
/* eslint-disable @typescript-eslint/naming-convention -- JSON-velden van de server (snake_case) */
import type { ApiClient } from 'jellyfin-apiclient';

import { checkOverlap, getTunerIds, type Opname, type Overlap } from './api';
import { LIVETV_STATUS_WORDS, LIVETV_STRINGS } from './strings';

export const OVERLAP_CLASS = 'jlLiveTvOverlap';
const DEBOUNCE_MS = 400;
const MAX_TUNERS = 8;

const latestCall = new WeakMap<HTMLElement, object>();

interface Timer {
    Name?: unknown;
    ChannelId?: unknown;
    StartDate?: unknown;
    EndDate?: unknown;
}

export interface RecordingEditorContext {
    context?: unknown;
    item?: Timer;
    apiClient?: ApiClient;
}

function paddingSeconds(context: HTMLElement, id: string): number {
    const value = Number((context.querySelector(`#${id}`) as HTMLInputElement | null)?.value);
    return Number.isFinite(value) && value >= 0 ? value * 60 : 0;
}

function shift(date: unknown, seconds: number): string | null {
    const ms = typeof date === 'string' ? Date.parse(date) : NaN;
    return Number.isFinite(ms) ? new Date(ms + seconds * 1000).toISOString() : null;
}

function describe(o: Overlap, conflicts: Opname[]): string[] {
    const lines = o.constraints.map(c => `${c.code === 'gpu_lane_capacity' ? LIVETV_STRINGS.gpuCapacity : LIVETV_STRINGS.tunerCapacity} ${String(c.max)})`);
    if (conflicts.length) lines.push(LIVETV_STRINGS.conflictsHeading);
    for (const c of conflicts) {
        lines.push(`${String(c.title)} – ${new Date(c.start).toLocaleString()} (${LIVETV_STATUS_WORDS[c.status] ?? String(c.status)})`);
    }
    return lines;
}

function render(context: HTMLElement, lines: string[]): void {
    for (const old of Array.from(context.querySelectorAll(`.${OVERLAP_CLASS}`))) old.remove();
    const form = context.querySelector('form');
    if (!lines.length || !form) return;
    const box = document.createElement('div');
    box.className = `${OVERLAP_CLASS} fieldDescription`;
    box.setAttribute('role', 'alert');
    const title = document.createElement('strong');
    title.textContent = LIVETV_STRINGS.overlapTitle;
    box.appendChild(title);
    for (const line of [ LIVETV_STRINGS.overlapNoTuner, ...lines ]) {
        const p = document.createElement('div');
        p.textContent = line;
        box.appendChild(p);
    }
    form.insertBefore(box, form.firstChild);
}

async function check(context: HTMLElement, item: Timer, apiClient: ApiClient): Promise<void> {
    const call = {};
    latestCall.set(context, call);
    const start = shift(item.StartDate, -paddingSeconds(context, 'txtPrePaddingMinutes'));
    const end = shift(item.EndDate, paddingSeconds(context, 'txtPostPaddingMinutes'));
    const channel = typeof item.ChannelId === 'string' ? item.ChannelId : '';
    if (!start || !end || !channel) return render(context, []);
    const tuners = (await getTunerIds(apiClient))?.slice(0, MAX_TUNERS);
    if (!tuners?.length || latestCall.get(context) !== call) return render(context, []);
    const title = typeof item.Name === 'string' && item.Name ? item.Name.slice(0, 200) : '-';
    const results = await Promise.all(tuners.map(t => checkOverlap(apiClient, { title, channel_id: channel, tuner_id: t, start, end })));
    if (latestCall.get(context) !== call || !context.isConnected) return;
    // Alleen waarschuwen als elke tuner overlap meldt en alle antwoorden geldig zijn: dan is er geen vrije tuner.
    if (results.some(r => !r || !r.overlap)) return render(context, []);
    const all = results as Overlap[];
    const seen = new Set<string>();
    const conflicts = all.flatMap(r => r.conflicts).filter(c => c && !seen.has(c.id) && seen.add(c.id));
    render(context, describe({ overlap: true, conflicts, constraints: all.flatMap(r => r.constraints) }, conflicts));
}

/** Zet (of herzet) de waarschuwing in de dialoog `ctx.context`; luistert op de opvulvelden. Wijst nooit af. */
export default async function recordingOverlapWarning(ctx: RecordingEditorContext): Promise<void> {
    const { context, item, apiClient } = ctx;
    if (!(context instanceof HTMLElement) || !item || !apiClient) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const again = () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
            void check(context, item, apiClient).catch(() => render(context, []));
        }, DEBOUNCE_MS);
    };
    for (const id of [ 'txtPrePaddingMinutes', 'txtPostPaddingMinutes' ]) {
        context.querySelector(`#${id}`)?.addEventListener('change', again);
    }
    await check(context, item, apiClient);
}
/* eslint-enable @typescript-eslint/naming-convention */
