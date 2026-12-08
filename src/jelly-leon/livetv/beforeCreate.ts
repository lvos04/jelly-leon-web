/**
 * Jelly Leon: overlapwaarschuwing vóór het aanmaken van een enkele opname (B03-012 webdeel, EX38), handler van haak
 * `livetv.create` (JLW-0016, `recordinghelper.js`, createRecording). Meldt de server (`POST /media/v1/livetv/overlap-check`,
 * alleen beheerder, inclusief upstream-timers) voor elke tuner overlap, dan vraagt een bevestigingsdialoog met de
 * conflicten en beperkingen: "Toch opnemen" (doorgaan) of "Annuleren" (geen timer). Geeft `false` alleen bij Annuleren;
 * elke andere uitkomst (404, 403, fout, geen overlap, dialoog niet te laden) laat upstream gewoon opnemen.
 */
import type { ApiClient } from 'jellyfin-apiclient';

import { findOverlap, type Timer } from './overlapWarning';
import { LIVETV_STRINGS } from './strings';

export interface BeforeCreateContext {
    item?: Timer;
    apiClient?: ApiClient;
}

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** `false` = de gebruiker annuleerde; anders `true`. Wijst nooit af. */
export default async function beforeCreate(ctx: BeforeCreateContext): Promise<boolean> {
    try {
        if (!ctx.item || !ctx.apiClient) return true;
        const found = await findOverlap({ item: ctx.item, apiClient: ctx.apiClient });
        if (!found) return true;
        const [ { default: confirm }, { default: loading } ] = await Promise.all([
            import('components/confirm/confirm'),
            import('components/loading/loading')
        ]);
        const text = [ LIVETV_STRINGS.overlapNoTuner, ...found.lines ].map(l => escape(l)).join('<br>');
        loading.hide(); // anders ligt de laadindicator over de dialoog
        try {
            await confirm({ title: LIVETV_STRINGS.overlapTitle, text, confirmText: LIVETV_STRINGS.confirmRecord, cancelText: LIVETV_STRINGS.confirmCancel });
            loading.show();
            return true;
        } catch {
            return false; // confirm wijst af bij Annuleren
        }
    } catch {
        return true;
    }
}
