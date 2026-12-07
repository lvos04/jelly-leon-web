/**
 * Jelly Leon: menupunt "Zoeken in ondertitels" op de upstream-zoekpagina (B03-008), geladen door H-ROUTE.
 * Alleen als `GET /media/v1/search` antwoordt (module aan, aangemeld, toegestaan); bij 404/501 (module uit,
 * stock-server), 401, 403 of een fout komt er niets bij en blijft de zoekpagina exact upstream.
 */
import type { ApiClient } from 'jellyfin-apiclient';

import { ServerConnections } from 'lib/jellyfin-apiclient';

import { SCENES_ROUTE_PATH } from '../hooks/routes';
import { searchScenes } from './api';
import { SCENE_STRINGS as S } from './strings';

export const SCENES_MENU_CLASS = 'jlScenesMenuLink';

export function buildMenuLink(): HTMLAnchorElement {
    const link = document.createElement('a');
    link.setAttribute('is', 'emby-linkbutton');
    link.className = `listItem-border ${SCENES_MENU_CLASS}`;
    link.href = `#/${SCENES_ROUTE_PATH}`;
    link.style.display = 'block';
    link.textContent = `${S.menuLink} — ${S.menuLinkHint}`;
    return link;
}

export default async function addMenuLink(view: HTMLElement, apiClient?: ApiClient): Promise<void> {
    const client = apiClient ?? ServerConnections.currentApiClient();
    if (!client || view.querySelector(`.${SCENES_MENU_CLASS}`)) return;
    const result = await searchScenes(client, 'ab', null, 1);
    if (result.kind !== 'ok' || view.querySelector(`.${SCENES_MENU_CLASS}`)) return;
    view.prepend(buildMenuLink());
}
