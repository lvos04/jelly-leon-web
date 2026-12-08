/**
 * Jelly Leon: opnamestatus op het opnamescherm van Live TV (B03-012 webdeel), handler van haak `livetv.recordings`
 * (JLW-0015, `livetvrecordings.js`). Bron: `GET /media/v1/livetv/status` + `/recordings` (alleen beheerder). Bij 404,
 * 403, een fout of een ongeldig antwoord komt er niets bij. Alleen `createElement` + `textContent`.
 */
import type { ApiClient } from 'jellyfin-apiclient';

import { getRecordings, getStatus } from './api';
import { LIVETV_STATUS_WORDS, LIVETV_STRINGS } from './strings';

export const STATUS_CLASS = 'jlLiveTvStatus';

const latestCall = new WeakMap<HTMLElement, object>();

export interface RecordingsContext {
    tabContent?: unknown;
    apiClient?: ApiClient;
}

function row(text: string, tag = 'div'): HTMLElement {
    const el = document.createElement(tag);
    el.textContent = text;
    return el;
}

/** Zet (of herzet) het blok op de opnamen-tab. Wijst nooit af. */
export default async function recordingStatus(ctx: RecordingsContext): Promise<void> {
    const { tabContent, apiClient } = ctx;
    if (!(tabContent instanceof HTMLElement) || !apiClient) return;
    const call = {};
    latestCall.set(tabContent, call);
    for (const old of Array.from(tabContent.querySelectorAll(`.${STATUS_CLASS}`))) old.remove();
    const [ status, items ] = await Promise.all([ getStatus(apiClient), getRecordings(apiClient) ]);
    if (latestCall.get(tabContent) !== call || !tabContent.isConnected || !status) return;

    const box = document.createElement('div');
    box.className = `${STATUS_CLASS} verticalSection padded-left padded-right`;
    box.appendChild(row(LIVETV_STRINGS.statusTitle, 'h2'));
    box.lastElementChild?.classList.add('sectionTitle');
    const counts = Object.entries(status.recordings)
        .filter(([ , n ]) => typeof n === 'number')
        .map(([ k, n ]) => `${LIVETV_STATUS_WORDS[k] ?? k}: ${n}`);
    const summary = [ `${LIVETV_STRINGS.tuners}: ${status.tuners}`, `${LIVETV_STRINGS.gpuSlots}: ${status.gpu_lane_slots}`, ...counts ];
    box.appendChild(row(summary.join(' · ')));
    if (!status.recording_path_configured) box.appendChild(row(LIVETV_STRINGS.pathMissing));
    if (items === null) {
        box.appendChild(row(LIVETV_STRINGS.statusError));
    } else if (!items.length) {
        box.appendChild(row(LIVETV_STRINGS.statusEmpty));
    } else {
        const list = document.createElement('ul');
        for (const o of items) {
            list.appendChild(row(`${String(o.title)} – ${new Date(o.start).toLocaleString()} – ${LIVETV_STATUS_WORDS[o.status] ?? String(o.status)}`, 'li'));
        }
        box.appendChild(list);
    }
    tabContent.insertBefore(box, tabContent.firstChild);
}
