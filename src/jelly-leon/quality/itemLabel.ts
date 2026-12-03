/**
 * Jelly Leon: kwaliteitslabel op de detailpagina (B03-057 W4, webdeel), handler van haak `itemdetails.reload`
 * (JLW-0007, H-ITEMDETAILS in `reloadFromItem`; Modern en Legacy laden dezelfde controller).
 *
 * Bron: `GET /media/v1/quality/items/{itemId}` (Q2) van de serverplugin. De server beslist wie een label krijgt:
 * een beheerder krijgt de bevindingen, een gebruiker alleen `{label: "bekend_probleem" | null}` als
 * `Quality.ShowLabelToUsers` aan staat (standaard uit, BG-24). Het verzoek bevat alleen het item-ID, nooit een titel of
 * pad. Elk ander antwoord (404 module uit, stock-server of onzichtbaar item; 401/403; 501; 5xx; netwerkfout; een
 * ongeldig antwoord) geeft geen label en geen melding: de pagina blijft gelijk aan upstream. Geen "Meld een probleem"
 * (BG-24: melden uit). Schrijft niets in browseropslag en niets op de server; de tekst gaat alleen via `textContent`.
 */
/* eslint-disable @typescript-eslint/naming-convention -- de JSON-velden van de server-API (Q2) zijn snake_case */
import type { ApiClient } from 'jellyfin-apiclient';

import { QUALITY_CATEGORY_WORDS, QUALITY_STRINGS } from './strings';

export const QUALITY_LABEL_CLASS = 'jlQualityLabel';
/** Statussen van een bevinding die geen open probleem meer zijn. */
const CLOSED_STATUSES = new Set([ 'onterecht', 'opgelost', 'vervallen' ]);

/** De laatste aanroep per pagina: een trager antwoord van een eerdere aanroep zet geen label meer. */
const latestCall = new WeakMap<HTMLElement, object>();

function normalizeId(id: unknown): string {
    return typeof id === 'string' ? id.replace(/-/g, '').toLowerCase() : '';
}

/** "29:01" of "1:02:03"; leeg bij een ongeldige waarde. */
export function formatTime(seconds: unknown): string {
    if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) return '';
    const total = Math.floor(seconds);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = String(total % 60).padStart(2, '0');
    return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** De tekst van het label voor een Q2-antwoord, of `null` (geen label). */
export function labelText(body: unknown): string | null {
    if (!body || typeof body !== 'object') return null;
    const { findings, label } = body as { findings?: unknown, label?: unknown };
    if (Array.isArray(findings)) {
        const open = findings.filter((f): f is Record<string, unknown> => !!f && typeof f === 'object'
            && !CLOSED_STATUSES.has(String((f as { status?: unknown }).status))
            && (f as { suppressed?: unknown }).suppressed !== true);
        if (!open.length) return null; // niet gecontroleerd of geen open probleem: geen label en geen vinkje
        const first = open[0];
        const word = QUALITY_CATEGORY_WORDS[String(first.category)] ?? '';
        const ranges = first.ranges;
        const time = Array.isArray(ranges) && ranges.length ? formatTime((ranges[0] as { start_s?: unknown })?.start_s) : '';
        const count = `${open.length} ${open.length === 1 ? QUALITY_STRINGS.problemOne : QUALITY_STRINGS.problemMany}`;
        const detail = [ word, time && `${QUALITY_STRINGS.around} ${time}` ].filter(Boolean).join(' ');
        const suffix = detail ? ` – ${detail}` : '';
        return `${QUALITY_STRINGS.adminPrefix} ${count}${suffix}`;
    }
    return label === 'bekend_probleem' ? QUALITY_STRINGS.userKnownProblem : null;
}

export interface ItemDetailsContext {
    page?: unknown;
    item?: { Id?: unknown };
    apiClient?: ApiClient;
}

/** Zet (of herzet) het label op de detailpagina `ctx.page`. Wijst nooit af. */
export default async function itemQualityLabel(ctx: ItemDetailsContext): Promise<void> {
    const { page, item, apiClient } = ctx;
    if (!(page instanceof HTMLElement) || !apiClient) return;
    // Eerst de nieuwe aanroep vastleggen: een lopende oudere aanvraag zet daarna nooit meer een label.
    const call = {};
    latestCall.set(page, call);
    for (const old of Array.from(page.querySelectorAll(`.${QUALITY_LABEL_CLASS}`))) old.remove();
    const itemId = normalizeId(item?.Id);
    const anchor = page.querySelector('.itemMiscInfo-secondary');
    if (!itemId || !anchor?.parentElement) return;

    let body: unknown;
    try {
        body = await apiClient.fetch({
            type: 'GET',
            url: apiClient.getUrl(`media/v1/quality/items/${encodeURIComponent(itemId)}`),
            dataType: 'json'
        });
    } catch {
        return; // 404/501/403/5xx/netwerk: geen label, geen melding
    }
    if (latestCall.get(page) !== call || !anchor.isConnected) return;
    if (normalizeId((body as { item_id?: unknown } | null)?.item_id) !== itemId) return;
    const text = labelText(body);
    if (!text || !anchor.parentElement) return;

    const el = document.createElement('div');
    el.className = `itemMiscInfo ${QUALITY_LABEL_CLASS}`;
    el.setAttribute('role', 'status');
    el.textContent = text;
    anchor.parentElement.insertBefore(el, anchor.nextSibling);
}
/* eslint-enable @typescript-eslint/naming-convention */
