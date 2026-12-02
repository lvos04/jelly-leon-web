/**
 * Jelly Leon: startschermsectie "Anime" (B03-002, ADR-0047), aangeroepen vanuit de handler van haak `home.sections`
 * (JLW-0004, `jelly-leon/recommendations/homeRow`). De bron is `GET /media/v1/metadata/sections/anime` van de module
 * Metadata; de kaarten komen van de server zelf (`/Items?Ids=`, dus bibliotheektoegang en leeftijdsgrens gelden zoals
 * in upstream). Externe metadata (de ID's per provider) komt alleen als tekst in de DOM (`textContent`), nooit als HTML.
 *
 * Toestanden: laden (kop en regel), leeg of geen zichtbare titels, 404/501 (module uit of stock-server), 401/403
 * (geen recht): de sectie verdwijnt zonder spoor (DOM gelijk aan stock); 503, time-out, netwerk- en programmafouten:
 * alleen de regel "Anime is nu niet beschikbaar.". Een fout blijft in deze sectie en raakt de upstream-secties niet.
 * Deze module schrijft niets in browseropslag en niets op de server.
 */
import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';
import type { ApiClient } from 'jellyfin-apiclient';

import cardBuilder from 'components/cardbuilder/cardBuilder';
import { getPortraitShape } from 'components/cardbuilder/utils/shape';
import imageLoader from 'components/images/imageLoader';
import toast from 'components/toast/toast';

import { httpStatus, withTimeout } from '../recommendations/api';
import { getSection, type SectionItem } from './api';
import { ANIME_STRINGS } from './strings';

export const ANIME_ROOT_CLASS = 'jlAnime';
/** Statussen waarbij de sectie zonder regel verdwijnt (module uit, geen route, geen sessie, geen recht). */
const SILENT_STATUSES = new Set([ 401, 403, 404, 501 ]);

export interface AnimeContext {
    elem: HTMLElement;
    apiClient: ApiClient;
    user?: { Id?: string };
}

function element(tag: string, className: string, text?: string): HTMLElement {
    const el = document.createElement(tag);
    el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
}

function message(root: HTMLElement, text: string): HTMLElement {
    const p = element('p', 'padded-left padded-right jlAnimeMessage', text);
    root.appendChild(p);
    return p;
}

/** "AniDB 123 · TMDb 456": alleen tekst, begrensd (de waarden komen van de server of van een beheerder). */
function idsText(ids: Record<string, string>): string {
    return Object.keys(ids).slice(0, 4)
        .map(key => `${key.slice(0, 20)} ${String(ids[key]).slice(0, 40)}`)
        .join(' · ');
}

async function loadCards(apiClient: ApiClient, userId: string, page: SectionItem[]): Promise<{ item: BaseItemDto, ids: string }[]> {
    const result = await apiClient.getItems(userId, {
        Ids: page.map(i => i.item_id).join(','),
        Fields: 'PrimaryImageAspectRatio',
        EnableTotalRecordCount: false
    });
    const byId = new Map<string, BaseItemDto>();
    for (const item of result.Items ?? []) {
        if (item.Id) byId.set(item.Id, item);
    }
    // Volgorde van de sectie; wat de server niet teruggeeft (geen toegang), valt weg.
    return page.flatMap(entry => {
        const item = byId.get(entry.item_id);
        return item ? [ { item, ids: idsText(entry.external_ids ?? {}) } ] : [];
    });
}

function appendCards(container: HTMLElement, cards: { item: BaseItemDto, ids: string }[]): void {
    const holder = document.createElement('div');
    holder.innerHTML = cardBuilder.getCardsHtml({
        items: cards.map(c => c.item),
        shape: getPortraitShape(true),
        showTitle: true,
        showYear: true,
        centerText: true,
        overlayText: false,
        overlayPlayButton: true,
        overlayMoreButton: true,
        context: 'home',
        lazy: true,
        allowBottomPadding: false
    });
    const nodes = Array.from(holder.children);
    for (const card of nodes) {
        const found = cards.find(c => String(c.item.Id) === card.getAttribute('data-id'));
        if (found?.ids) card.appendChild(element('div', 'cardText cardText-secondary jlAnimeIds', found.ids));
        container.appendChild(card);
    }
    imageLoader.lazyChildren(container);
}

/** Laadt (of herlaadt) de sectie Anime in het startscherm `ctx.elem`. Wijst nooit af. */
export async function loadAnime(ctx: AnimeContext): Promise<void> {
    const { elem, apiClient } = ctx;
    if (!(elem instanceof HTMLElement) || !apiClient) return;
    for (const old of Array.from(elem.children)) {
        if (old.classList.contains(ANIME_ROOT_CLASS)) old.remove();
    }

    const root = element('div', `verticalSection ${ANIME_ROOT_CLASS}`);
    const title = element('div', 'sectionTitleContainer sectionTitleContainer-cards padded-left');
    title.appendChild(element('h2', 'sectionTitle sectionTitle-cards', ANIME_STRINGS.title));
    root.appendChild(title);
    const loading = message(root, ANIME_STRINGS.loading);
    elem.appendChild(root);

    const scroller = element('div', 'padded-top-focusscale padded-bottom-focusscale');
    scroller.setAttribute('is', 'emby-scroller');
    scroller.setAttribute('data-centerfocus', 'true');
    const container = element('div', 'itemsContainer scrollSlider focuscontainer-x');
    container.setAttribute('is', 'emby-itemscontainer');
    scroller.appendChild(container);

    const userId = ctx.user?.Id || apiClient.getCurrentUserId();
    let shown = 0;

    /** Haalt één pagina op en zet de kaarten erbij; geeft de volgende cursor of `null`. */
    const loadPage = async (cursor: string | null): Promise<string | null> => {
        const section = await withTimeout((async () => {
            const result = await getSection(apiClient, 'anime', cursor);
            if (!result || !Array.isArray(result.items)) throw new Error('ongeldig antwoord');
            return { result, cards: await loadCards(apiClient, userId, result.items) };
        })());
        if (!root.isConnected) return null; // het startscherm is intussen opnieuw opgebouwd
        shown += section.cards.length;
        appendCards(container, section.cards);
        return typeof section.result.next_cursor === 'string' && section.result.next_cursor ? section.result.next_cursor : null;
    };

    const showMore = (cursor: string): void => {
        const button = element('button', 'raised jlAnimeMore', ANIME_STRINGS.more) as HTMLButtonElement;
        button.setAttribute('is', 'emby-button');
        button.type = 'button';
        button.addEventListener('click', () => {
            button.disabled = true;
            loadPage(cursor).then(next => {
                button.remove();
                if (next) showMore(next);
            }).catch(() => {
                button.disabled = false;
                toast(ANIME_STRINGS.moreFailed);
            });
        });
        const wrap = element('div', 'padded-left padded-right jlAnimeMoreWrap');
        wrap.appendChild(button);
        root.appendChild(wrap);
    };

    try {
        const next = await loadPage(null);
        if (!root.isConnected) return;
        if (shown === 0 && !next) { // leeg, of niets dat deze gebruiker mag zien: geen lege sectie op het startscherm
            root.remove();
            return;
        }
        loading.remove();
        root.insertBefore(scroller, null);
        if (next) showMore(next);
    } catch (error) {
        if (SILENT_STATUSES.has(httpStatus(error) ?? 0)) {
            root.remove();
            return;
        }
        loading.textContent = ANIME_STRINGS.unavailable;
        loading.classList.add('jlAnimeUnavailable');
    }
}
