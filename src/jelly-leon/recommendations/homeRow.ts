/**
 * Jelly Leon: startschermrij "Aanbevolen voor jou" (B03-036, bouwplan B03 §F2.6.1 W-1), handler van haak
 * `home.sections` (JLW-0004 in `src/components/homesections/homesections.js`, gedeeld door Modern en Legacy).
 *
 * De rij is een eigen sectie naast de upstream-secties. Elke fout blijft in deze sectie: 404, 501, 401, 403 of
 * "uitgeschakeld" halen haar zonder spoor weg (de DOM is dan gelijk aan stock); 503, time-out, netwerk- en
 * programmafouten laten alleen de regel "Aanbevelingen zijn nu niet beschikbaar." staan. Deze module schrijft
 * niets in browseropslag.
 */
import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';
import type { ApiClient } from 'jellyfin-apiclient';

import actionsheet from 'components/actionSheet/actionSheet';
import cardBuilder from 'components/cardbuilder/cardBuilder';
import { getPortraitShape } from 'components/cardbuilder/utils/shape';
import imageLoader from 'components/images/imageLoader';
import layoutManager from 'components/layoutManager';
import toast from 'components/toast/toast';
import { DEFAULT_SECTIONS, HomeSectionType } from 'constants/homeSectionType';

import { loadAnime } from '../library/animeRow';

import {
    deleteFeedback,
    type FeedbackKind,
    type FeedbackScope,
    getHome,
    getSettings,
    httpStatus,
    postFeedback,
    type RecHome,
    type RecItem,
    type RecSettings,
    resumeHistory,
    withTimeout
} from './api';
import { REC_STRINGS } from './strings';

export const ROOT_CLASS = 'jlRecommendations';
/** Hooguit drie rijen: "Aanbevolen voor jou" plus twee extra ("Omdat je X keek", "Anime voor jou"). */
export const MAX_ROWS = 3;
const MAX_SECTIONS = 10;
const DEFAULT_POSITION = 'after_nextup';
/** Statussen waarbij de rij zonder regel verdwijnt (module uit, geen route, geen sessie, geen recht). */
const SILENT_STATUSES = new Set([ 401, 403, 404, 501 ]);

interface UserSettingsLike {
    get: (name: string, enableOnServer?: boolean) => unknown;
}

export interface HomeSectionsContext {
    elem: HTMLElement;
    apiClient: ApiClient;
    user?: { Id?: string };
    userSettings: UserSettingsLike;
}

interface RowState {
    apiClient: ApiClient;
    showReasons: boolean;
    reasons: Map<string, RecItem>;
}

/** Het directe kind van `parent` met deze klasse (zonder `:scope`, dat oude tv-browsers niet kennen). */
function childWithClass(parent: Element, className: string): HTMLElement | null {
    for (const child of Array.from(parent.children)) {
        if (child.classList.contains(className)) return child as HTMLElement;
    }
    return null;
}

/** Het dichtstbijzijnde element vanaf `start` (zelf meegeteld) dat aan `test` voldoet (Element.closest ontbreekt op oude tv's). */
function ancestor(start: EventTarget | null, test: (el: Element) => boolean): HTMLElement | null {
    let el = start instanceof Element ? start : null;
    while (el && !test(el)) el = el.parentElement;
    return el as HTMLElement | null;
}

function clear(el: HTMLElement): void {
    el.innerHTML = '';
}

/** De sectietypes in schermvolgorde, zoals `getAllSectionsToShow` in homesections.js ze kiest. */
export function sectionTypes(userSettings: UserSettingsLike): string[] {
    const types: string[] = [];
    for (let i = 0; i < MAX_SECTIONS; i++) {
        let type = String(userSettings.get('homesection' + i) || DEFAULT_SECTIONS[i] || '');
        if (type === 'folders') type = DEFAULT_SECTIONS[0];
        types.push(type);
    }
    if (layoutManager.tv
        && !types.includes(HomeSectionType.SmallLibraryTiles)
        && !types.includes(HomeSectionType.LibraryButtons)) {
        types.unshift(HomeSectionType.SmallLibraryTiles);
    }
    return types;
}

/** Zet `root` op de plaats uit `home_row_position`; `false` bij "off". Ontbreekt het anker, dan onderaan. */
export function placeRow(elem: HTMLElement, root: HTMLElement, position: string, userSettings: UserSettingsLike): boolean {
    if (position === 'off') return false;
    if (position === 'top') {
        elem.insertBefore(root, elem.firstChild);
        return true;
    }
    const anchorType = position === 'after_resume' ? HomeSectionType.Resume : HomeSectionType.NextUp;
    const index = position === 'bottom' ? -1 : sectionTypes(userSettings).indexOf(anchorType);
    const anchor = index >= 0 ? childWithClass(elem, `section${index}`) : null;
    elem.insertBefore(root, anchor ? anchor.nextSibling : null);
    return true;
}

function message(root: HTMLElement, text: string): HTMLElement {
    const p = document.createElement('p');
    p.className = 'padded-left padded-right jlRecommendationsMessage';
    p.textContent = text;
    root.appendChild(p);
    return p;
}

function header(text: string): HTMLElement {
    const container = document.createElement('div');
    container.className = 'sectionTitleContainer sectionTitleContainer-cards padded-left';
    const h2 = document.createElement('h2');
    h2.className = 'sectionTitle sectionTitle-cards';
    h2.textContent = text;
    container.appendChild(h2);
    return container;
}

/** Een rij met kaarten in de upstream-opmaak (emby-scroller + emby-itemscontainer; tv: focuscontainer-x). */
function cardRow(title: string, items: BaseItemDto[]): HTMLElement {
    const section = document.createElement('div');
    section.className = 'verticalSection jlRecommendationsRow';
    section.appendChild(header(title));
    const scroller = document.createElement('div');
    scroller.setAttribute('is', 'emby-scroller');
    scroller.className = 'padded-top-focusscale padded-bottom-focusscale';
    scroller.setAttribute('data-centerfocus', 'true');
    scroller.innerHTML = '<div is="emby-itemscontainer" class="itemsContainer scrollSlider focuscontainer-x"></div>';
    const container = scroller.firstElementChild as HTMLElement;
    container.innerHTML = cardBuilder.getCardsHtml({
        items,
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
    section.appendChild(scroller);
    imageLoader.lazyChildren(container);
    return section;
}

function rowTitle(kind: string, title: string): string {
    return kind === 'for_you' || !title ? REC_STRINGS.rowTitle : title;
}

async function loadItems(apiClient: ApiClient, userId: string, ids: string[]): Promise<Map<string, BaseItemDto>> {
    const byId = new Map<string, BaseItemDto>();
    if (!ids.length) return byId;
    // Jellyfin past op /Items opnieuw de toegang toe (dubbel slot, §F2.5.3); wat ontbreekt, valt weg.
    const result = await apiClient.getItems(userId, {
        Ids: ids.join(','),
        Fields: 'PrimaryImageAspectRatio',
        EnableTotalRecordCount: false
    });
    for (const item of result.Items ?? []) {
        if (item.Id) byId.set(item.Id, item);
    }
    return byId;
}

function render(root: HTMLElement, home: RecHome, items: Map<string, BaseItemDto>): void {
    clear(root);
    if (home.user_state === 'not_computed') {
        root.appendChild(header(REC_STRINGS.rowTitle));
        message(root, REC_STRINGS.notComputed);
        return;
    }
    const rows = (Array.isArray(home.rows) ? home.rows : []).slice(0, MAX_ROWS)
        .map(row => ({
            row,
            cards: (Array.isArray(row.items) ? row.items : [])
                .map(rec => items.get(rec.item_id))
                .filter((item): item is BaseItemDto => item !== undefined)
        }))
        .filter(({ cards }) => cards.length > 0);
    if (!rows.length) {
        root.appendChild(header(REC_STRINGS.rowTitle));
        if (home.user_state === 'cold') {
            // De kaart opent W-3 zodra die dialoog er is (S-G4-45); tot dan alleen de tekst.
            const card = message(root, REC_STRINGS.coldStart);
            card.classList.add('jlRecommendationsColdStart');
        } else {
            message(root, REC_STRINGS.emptyFiltered);
        }
        return;
    }
    // De knop "Aanbevelingen aanpassen" (W-4) komt met S-G4-45; tot dan staat hij er niet.
    for (const { row, cards } of rows) {
        root.appendChild(cardRow(rowTitle(row.kind, row.title_nl), cards));
    }
}

function renderPaused(root: HTMLElement, ctx: HomeSectionsContext): void {
    clear(root);
    root.appendChild(header(REC_STRINGS.rowTitle));
    message(root, REC_STRINGS.paused);
    const button = document.createElement('button');
    button.setAttribute('is', 'emby-button');
    button.type = 'button';
    button.className = 'raised button-submit jlRecommendationsResume';
    button.textContent = REC_STRINGS.resume;
    button.addEventListener('click', () => {
        button.disabled = true;
        resumeHistory(ctx.apiClient)
            .then(() => loadRecommendations(ctx))
            .catch(() => {
                button.disabled = false;
                toast(REC_STRINGS.resumeFailed);
            });
    });
    const wrap = document.createElement('div');
    wrap.className = 'padded-left padded-right';
    wrap.appendChild(button);
    root.appendChild(wrap);
}

function showUnavailable(root: HTMLElement, error: unknown): void {
    if (SILENT_STATUSES.has(httpStatus(error) ?? 0)) {
        root.remove();
        return;
    }
    clear(root);
    message(root, REC_STRINGS.unavailable).classList.add('jlRecommendationsUnavailable');
}

/** Zoekt de kaart (met `data-id`) bij een element binnen de rij. */
function cardOf(target: EventTarget | null): HTMLElement | null {
    return ancestor(target, el => el.hasAttribute('data-id'));
}

interface CardSlot {
    card: HTMLElement;
    container: HTMLElement;
    next: Node | null;
    row: HTMLElement;
}

function putBack({ card, container, next }: CardSlot): void {
    container.insertBefore(card, next?.parentNode === container ? next : null);
}

function undoBar(slot: CardSlot, feedbackId: string, state: RowState): void {
    slot.row.querySelector('.jlRecommendationsUndo')?.remove();
    const bar = message(slot.row, REC_STRINGS.hidden);
    bar.classList.add('jlRecommendationsUndo');
    const button = document.createElement('button');
    button.setAttribute('is', 'emby-button');
    button.type = 'button';
    button.className = 'button-link jlRecommendationsUndoButton';
    button.textContent = REC_STRINGS.undo;
    button.addEventListener('click', () => {
        button.disabled = true;
        deleteFeedback(state.apiClient, feedbackId)
            .then(() => {
                putBack(slot);
                bar.remove();
            })
            .catch(() => {
                button.disabled = false;
                toast(REC_STRINGS.undoFailed);
            });
    });
    bar.appendChild(document.createTextNode(' '));
    bar.appendChild(button);
}

/** "Niet interessant" en "Niets meer uit deze serie/collectie": de kaart gaat meteen weg, met "Ongedaan maken". */
function hide(card: HTMLElement, itemId: string, scope: FeedbackScope, state: RowState): void {
    const container = card.parentElement;
    const row = ancestor(card, el => el.classList.contains('jlRecommendationsRow'));
    if (!container || !row) return;
    const slot: CardSlot = { card, container, next: card.nextSibling, row };
    card.remove();
    postFeedback(state.apiClient, itemId, 'not_interested', scope)
        .then(feedback => undoBar(slot, feedback.feedback_id, state))
        .catch(() => {
            putBack(slot);
            toast(REC_STRINGS.saveFailed);
        });
}

function rate(itemId: string, kind: FeedbackKind, state: RowState): void {
    postFeedback(state.apiClient, itemId, kind)
        .then(() => toast(REC_STRINGS.saved))
        .catch(() => toast(REC_STRINGS.saveFailed));
}

async function showMenu(card: HTMLElement, state: RowState): Promise<void> {
    const itemId = card.getAttribute('data-id') ?? '';
    const isSeries = card.getAttribute('data-type') === 'Series';
    const items = [
        ...(state.showReasons ? [ { id: 'why', name: REC_STRINGS.menuWhy } ] : []),
        { id: 'not_interested', name: REC_STRINGS.menuNotInterested },
        { id: 'more_like_this', name: REC_STRINGS.menuMoreLikeThis },
        { id: 'less_like_this', name: REC_STRINGS.menuLessLikeThis },
        { id: 'nothing_more', name: REC_STRINGS.menuNothingFromSeries }
    ];
    let choice: string;
    try {
        choice = await actionsheet.show({ items, positionTo: card, resolveOnClick: true }) as string;
    } catch {
        return; // geannuleerd
    }
    switch (choice) {
        case 'why': {
            // De volledige dialoog W-2 komt met S-G4-45; tot dan de redenen uit het antwoord van /home.
            const reasons = state.reasons.get(itemId)?.reasons ?? [];
            toast(reasons.map(r => r.text_nl).filter(Boolean).slice(0, 3).join(' · ') || REC_STRINGS.whyNone);
            break;
        }
        case 'not_interested':
            hide(card, itemId, 'item', state);
            break;
        case 'nothing_more':
            hide(card, itemId, isSeries ? 'series' : 'collection', state);
            break;
        case 'more_like_this':
        case 'less_like_this':
            rate(itemId, choice, state);
            break;
        default:
    }
}

/**
 * Vangt het kaartmenu in de eigen rij af vóór de upstream-afhandeling van emby-itemscontainer (fase capture):
 * de knop ⋮, het contextmenu (rechtsklik, lang indrukken) en de menutoets op tv (inputManager-commando "menu").
 */
function bindMenu(root: HTMLElement, state: RowState): void {
    const open = (event: Event, card: HTMLElement | null) => {
        if (!card || !root.contains(card)) return;
        event.preventDefault();
        event.stopPropagation();
        showMenu(card, state).catch(() => toast(REC_STRINGS.saveFailed));
    };
    root.addEventListener('click', event => {
        const target = ancestor(event.target, el => el.getAttribute('data-action') === 'menu');
        if (target) open(event, cardOf(target));
    }, true);
    root.addEventListener('contextmenu', event => open(event, cardOf(event.target)), true);
    root.addEventListener('command', event => {
        if ((event as CustomEvent<{ command?: string }>).detail?.command === 'menu') open(event, cardOf(event.target));
    }, true);
}

/** Laadt (of herlaadt) de eigen rij in het startscherm `ctx.elem`. Wijst nooit af. */
export async function loadRecommendations(ctx: HomeSectionsContext): Promise<void> {
    const { elem, apiClient, userSettings } = ctx;
    if (!(elem instanceof HTMLElement) || !apiClient || !userSettings) return;
    childWithClass(elem, ROOT_CLASS)?.remove();

    // Laden: de kop met een lege itemsContainer, zoals de upstream-secties tijdens het laden.
    const root = document.createElement('div');
    root.className = `verticalSection ${ROOT_CLASS}`;
    root.appendChild(header(REC_STRINGS.rowTitle));
    if (!placeRow(elem, root, DEFAULT_POSITION, userSettings)) return;

    try {
        const userId = ctx.user?.Id || apiClient.getCurrentUserId();
        const loaded = await withTimeout((async () => {
            const [ home, settings ] = await Promise.all([
                getHome(apiClient),
                getSettings(apiClient).then(s => s.settings, () => ({} as RecSettings))
            ]);
            if (!home || !Array.isArray(home.rows)) throw new Error('ongeldig antwoord');
            const ids = home.rows.slice(0, MAX_ROWS).flatMap(row => (row.items ?? []).map(rec => rec.item_id));
            return { home, settings, items: await loadItems(apiClient, userId, [ ...new Set(ids) ]) };
        })());
        if (!root.isConnected) return; // het startscherm is intussen opnieuw opgebouwd

        const { home, settings, items } = loaded;
        if (settings.enabled === false || home.user_state === 'disabled'
            || !placeRow(elem, root, settings.home_row_position ?? DEFAULT_POSITION, userSettings)) {
            root.remove();
            return;
        }
        if (home.user_state === 'paused') {
            renderPaused(root, ctx);
            return;
        }
        render(root, home, items);
        const reasons = new Map(home.rows.flatMap(row => (row.items ?? []).map(rec => [ rec.item_id, rec ] as const)));
        bindMenu(root, { apiClient, showReasons: settings.show_reasons !== false, reasons });
    } catch (error) {
        showUnavailable(root, error);
    }
}

/**
 * Handler van haak `home.sections`: de rij "Aanbevolen voor jou" en de sectie "Anime" (B03-002, `library/animeRow`).
 * Beide wijzen nooit af en blijven elk in hun eigen sectie, dus een fout in de ene raakt de andere niet.
 */
export default async function homeSections(ctx: Readonly<Record<string, unknown>>): Promise<void> {
    await Promise.all([
        loadRecommendations(ctx as unknown as HomeSectionsContext),
        loadAnime(ctx as unknown as Parameters<typeof loadAnime>[0]).catch(() => undefined)
    ]);
}
