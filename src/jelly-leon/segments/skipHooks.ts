/**
 * Jelly Leon: de drie skip-haken van de webclient (B03-076, bouwplan B03 F6.6.1): H-SKIPTEXT (JLW-0011), H-SEGACTION
 * (JLW-0012) en H-SYNCPLAY-SKIP (JLW-0013). Besluit BG-31: eigen knopteksten per segmenttype, standaardactie overal
 * "Vragen om over te slaan" (nooit automatisch overslaan tenzij de gebruiker dat zelf kiest) en in een SyncPlay-groep
 * vraagt Jelly Leon altijd eerst.
 *
 * Alle aanroepen zijn synchroon (de upstream-plekken zijn dat ook) en gooien nooit: bij een fout geven ze de
 * upstream-waarde terug. Zolang de server module Segments niet beantwoordt (stock-server, module uit, 404/501) doet
 * elke haak niets en geldt exact het upstream-gedrag. De voorkeur per gebruiker (route 17, alleen lezen) staat alleen
 * in het geheugen: deze module schrijft nooit een `segmentTypeAction`-sleutel en gebruikt geen persistente
 * browseropslag.
 */
import { PluginType } from 'constants/pluginType';
import { ServerConnections } from 'lib/jellyfin-apiclient';
import globalize from 'lib/globalize';
import { pluginManager } from 'components/pluginManager';

import { MediaSegmentAction } from 'apps/legacy/features/playback/constants/mediaSegmentAction';

import { SKIP_TEXTS, SKIP_TOOLTIP_GROUP } from './strings';

/** Route 17: de overslaan-voorkeur van de eigen gebruiker. */
export const PREFERENCES_PATH = 'media/v1/segments/preferences/me';
export const PREFERENCES_TIMEOUT_MS = 3000;
/** Hoe lang een antwoord geldt voordat een volgende afspeelstart het opnieuw vraagt. */
export const PREFERENCES_TTL_MS = 5 * 60 * 1000;
/** Na een tijdelijke fout (geen 404/501) wachten voordat opnieuw gevraagd wordt. */
export const PREFERENCES_RETRY_MS = 60 * 1000;

type ModuleState = 'unknown' | 'on' | 'off';

interface ApiClientLike {
    fetch: (options: Record<string, unknown>) => Promise<Response>;
    getUrl: (path: string) => string;
    getCurrentUserId?: () => string;
}

let state: ModuleState = 'unknown';
let actions: Record<string, unknown> = {};
let userId = '';
let nextAskAt = 0;
let inflight = false;
let etag = '';
/** Telt gebruikerswissels: een in-flight antwoord van een eerdere generatie wordt genegeerd (S-G4-23-K1). */
let generation = 0;

/** Upstream-segmenttype → sleutel in `SkipPreferences.actions`. */
const PREFERENCE_KEY: Readonly<Record<string, string>> = {
    Intro: 'intro',
    Recap: 'recap',
    Outro: 'credits',
    Preview: 'preview',
    Commercial: 'commercial'
};

/** De typen waarvoor de standaard "Vragen om over te slaan" is (BG-31). */
const ASK_BY_DEFAULT: readonly string[] = ['Intro', 'Recap', 'Outro'];

function currentApiClient(): ApiClientLike | undefined {
    return ServerConnections.currentApiClient() as unknown as ApiClientLike | undefined;
}

/** Vraagt route 17 hooguit één keer per TTL; antwoordt nooit met een fout (alleen de toestand verandert). */
export function refreshPreferences(): void {
    try {
        const apiClient = currentApiClient();
        if (!apiClient) return;
        const who = apiClient.getCurrentUserId?.() ?? '';
        if (who !== userId) {
            // Gebruikerswissel: de standaard van de vorige gebruiker vervalt en een lopend verzoek telt niet meer.
            state = 'unknown';
            actions = {};
            etag = '';
            nextAskAt = 0;
            userId = who;
            generation++;
            inflight = false;
        }
        if (inflight || Date.now() < nextAskAt) return;
        const mine = generation;
        inflight = true;
        nextAskAt = Date.now() + PREFERENCES_RETRY_MS;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const timeout = new Promise<never>((_resolve, reject) => {
            timer = setTimeout(() => reject(new Error('time-out')), PREFERENCES_TIMEOUT_MS);
        });
        Promise.race([
            apiClient.fetch({ type: 'GET', url: apiClient.getUrl(PREFERENCES_PATH) }).then(response => response.json()),
            timeout
        ]).then(
            (body: unknown) => {
                if (mine !== generation) return;
                const raw = (body as { actions?: unknown } | null)?.actions;
                const valid = raw && typeof raw === 'object' && !Array.isArray(raw);
                // Een antwoord zonder `actions` is geen module Segments: dan blijft upstream gelden.
                state = valid ? 'on' : 'off';
                actions = valid ? { ...(raw as Record<string, unknown>) } : {};
                const tag = (body as { etag?: unknown } | null)?.etag;
                etag = valid && typeof tag === 'string' ? tag : '';
                nextAskAt = Date.now() + PREFERENCES_TTL_MS;
            },
            (error: unknown) => {
                if (mine !== generation) return;
                const status = (error as { status?: unknown } | null)?.status;
                if (status === 404 || status === 501) {
                    state = 'off';
                    actions = {};
                    nextAskAt = Date.now() + PREFERENCES_TTL_MS;
                }
            }
        ).catch(() => undefined).then(() => {
            if (timer) clearTimeout(timer);
            if (mine === generation) inflight = false;
        }, () => {
            if (mine === generation) inflight = false;
        });
    } catch {
        inflight = false;
    }
}

/** De voorkeur zoals het geheugen die nu kent (voor het voorkeurmenu van de segmentenplugin). */
export function currentPreferences(): { active: boolean, actions: Readonly<Record<string, unknown>>, etag: string } {
    return { active: moduleActive(), actions: { ...actions }, etag };
}

/** Na een geslaagde PUT: de nieuwe voorkeur geldt direct in de speler, zonder op de TTL te wachten. */
export function applyPreferences(next: Record<string, unknown>, nextEtag: string): void {
    state = 'on';
    actions = { ...next };
    etag = nextEtag;
    nextAskAt = Date.now() + PREFERENCES_TTL_MS;
}

/** True als module Segments op deze server antwoordde. Vraagt zo nodig opnieuw (op de achtergrond). */
export function moduleActive(): boolean {
    refreshPreferences();
    return state === 'on';
}

/** True als dit apparaat nu in een SyncPlay-groep zit. */
export function inSyncPlayGroup(): boolean {
    try {
        const instance = pluginManager.firstOfType(PluginType.SyncPlay)?.instance as
            { Manager?: { isSyncPlayEnabled?: () => boolean } } | undefined;
        return !!instance?.Manager?.isSyncPlayEnabled?.();
    } catch {
        return false;
    }
}

/**
 * H-SEGACTION (JLW-0012): de standaardactie voor een segmenttype als de gebruiker op dit apparaat niets koos.
 * Een eigen keuze in de upstream-instellingen wordt hier nooit bekeken: de aanroeper komt alleen hier als die ontbreekt.
 */
export function jlDefaultAction(type: string, upstreamDefault: MediaSegmentAction): MediaSegmentAction {
    try {
        if (!moduleActive()) return upstreamDefault;
        const preference = actions[PREFERENCE_KEY[type]];
        if (preference === 'skip') return MediaSegmentAction.Skip;
        if (preference === 'none') return MediaSegmentAction.None;
        if (preference === 'ask') return MediaSegmentAction.AskToSkip;
        return ASK_BY_DEFAULT.includes(type) ? MediaSegmentAction.AskToSkip : upstreamDefault;
    } catch {
        return upstreamDefault;
    }
}

/**
 * H-SKIPTEXT (JLW-0011): de knoptekst per segmenttype, of `null` voor de upstream-tekst (andere talen, andere typen,
 * module uit). In een SyncPlay-groep krijgt de knop ook de tooltip "In een groep vraagt Jelly Leon eerst".
 */
export function jlSkipText(type: string | undefined, button?: HTMLElement | null): string | null {
    try {
        if (!type || !moduleActive()) return null;
        if (button) {
            if (inSyncPlayGroup()) button.title = SKIP_TOOLTIP_GROUP;
            else button.removeAttribute('title');
        }
        const language = String(globalize.getCurrentLocale() || '').toLowerCase().split(/[-_]/)[0];
        const texts = SKIP_TEXTS[language];
        return texts?.[type] ?? null;
    } catch {
        return null;
    }
}

/**
 * H-SYNCPLAY-SKIP (JLW-0013): True als "Overslaan" nu als "Vragen" moet werken (SyncPlay-groep, module actief). De
 * aanroeper toont dan de knop in plaats van te springen; de klik op de knop wordt één groeps-seek naar `EndTicks`.
 */
export function jlAskInsteadOfSkip(): boolean {
    try {
        return moduleActive() && inSyncPlayGroup();
    } catch {
        return false;
    }
}

// De voorkeur moet er zijn vóór de eerste afspeelstart (de upstream-aanroepen zijn synchroon): laad hem bij elke getoonde pagina.
try {
    if (typeof document !== 'undefined') document.addEventListener('viewshow', () => refreshPreferences());
} catch {
    // geen document: niets te doen
}

/** Alleen voor de tests. */
export function resetSkipHooksForTests(): void {
    state = 'unknown';
    actions = {};
    userId = '';
    nextAskAt = 0;
    inflight = false;
    etag = '';
    generation++;
}
