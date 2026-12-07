/**
 * Jelly Leon: haak H-ROUTE (JLW-0010) — eigen gebruikersroutes voor Modern en Legacy (bouwplan B03 §10.11).
 *
 * `src/apps/{modern,legacy}/routes/asyncRoutes/user.ts` krijgen elk één import en één aanroep: `...jlUserRoutes()`
 * aan het eind van `ASYNC_USER_ROUTES`. De aanroep is synchroon (de routelijst wordt bij het laden van de module
 * gebouwd) en gooit nooit: bij een fout komt er geen eigen route bij en blijven de upstream-routes ongewijzigd.
 * Deze module importeert bewust niets dat bij het laden kan falen; het scherm zelf wordt pas bij navigatie geladen.
 *
 * Daarnaast zet de aanroep één keer een luisteraar op `viewshow` (upstream viewManager, bubbelt naar `document`): op
 * de upstream-pagina "Afspelen" laadt die het menupunt "Dit apparaat" (dynamische import), alleen als module Devices
 * op deze server antwoordt; op de zoekpagina doet een tweede tak hetzelfde voor "Zoeken in ondertitels" (B03-008).
 * Module uit of stock-server: geen menupunt, de pagina blijft exact upstream.
 */
import type { AsyncRoute } from 'components/router/AsyncRoute';

import { logJlHookProblem } from './index';

/** Pad van het scherm "Dit apparaat" (W4); `page` wijst naar `src/apps/legacy/routes/jellyLeon/device.tsx`. */
export const DEVICE_ROUTE_PATH = 'jellyleon/apparaat';
/** Pad van de scènezoeker (B03-008); `page` wijst naar `src/apps/legacy/routes/jellyLeon/scenes.tsx`. */
export const SCENES_ROUTE_PATH = 'jellyleon/scenes';

/** De eigen routes; standaardtype Legacy, dus in beide layouts geladen via `src/apps/legacy/routes/<page>`. */
export const JL_USER_ROUTES: readonly AsyncRoute[] = [
    // S-G4-41 (F5 W4): Instellingen → Afspelen → Dit apparaat
    { path: DEVICE_ROUTE_PATH, page: 'jellyLeon/device' },
    // S-G4-50 (B03-008): scènezoeker, bereikbaar via een menupunt op de upstream-zoekpagina
    { path: SCENES_ROUTE_PATH, page: 'jellyLeon/scenes' }
];

let menuInstalled = false;

/**
 * Menupunten laden: "Dit apparaat" op de upstream-pagina "Afspelen" van de eigen gebruiker, "Zoeken in ondertitels"
 * op de upstream-zoekpagina. Gooit nooit; elke andere pagina blijft ongemoeid.
 */
export function onViewShow(event: Event): void {
    try {
        const view = event.target as HTMLElement | null;
        const detail = (event as CustomEvent<{ params?: Record<string, string> }>).detail;
        if (!view?.querySelector) return;
        const hash = window.location.hash;
        if (view.querySelector('.settingsContainer') && hash.includes('mypreferencesplayback')) {
            import('../device/menuLink')
                .then(module => module.default(view, detail?.params?.userId))
                .catch(() => logJlHookProblem('route.menu', 'laden mislukt'));
        } else if (view.id === 'searchPage' && /#\/search(\?|$)/.test(hash)) {
            import('../scenes/menuLink')
                .then(module => module.default(view))
                .catch(() => logJlHookProblem('route.scenes', 'laden mislukt'));
        }
    } catch {
        logJlHookProblem('route.menu', 'handler gaf een fout');
    }
}

/** De eigen gebruikersroutes voor `ASYNC_USER_ROUTES`. Keert altijd terug (bij een fout: geen eigen routes). */
export function jlUserRoutes(): AsyncRoute[] {
    try {
        if (!menuInstalled && typeof document !== 'undefined') {
            document.addEventListener('viewshow', onViewShow);
            menuInstalled = true;
        }
        return JL_USER_ROUTES.map(route => ({ ...route }));
    } catch {
        logJlHookProblem('route', 'routes niet toegevoegd');
        return [];
    }
}

/** Alleen voor de tests. */
export function resetJlRoutesForTests(): void {
    if (menuInstalled) document.removeEventListener('viewshow', onViewShow);
    menuInstalled = false;
}
