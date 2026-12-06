/**
 * Jelly Leon: menupunt "Dit apparaat" op de upstream-pagina "Instellingen → Afspelen" (W4), geladen door H-ROUTE.
 * Alleen als E6 op deze server antwoordt (module Devices aan); bij 404/501 (module uit, stock-server), een fout of een
 * andere gebruiker dan de aangemelde komt er niets bij en blijft de pagina exact upstream.
 */
import type { ApiClient } from 'jellyfin-apiclient';

import { ServerConnections } from 'lib/jellyfin-apiclient';

import { DEVICE_ROUTE_PATH } from '../hooks/routes';
import { loadDevice } from './api';
import { DEVICE_STRINGS as S } from './strings';

export const MENU_LINK_CLASS = 'jlDeviceMenuLink';

function div(className: string, text = ''): HTMLElement {
    const node = document.createElement('div');
    node.className = className;
    if (text) node.textContent = text;
    return node;
}

/** Bouwt het menupunt in de upstream-stijl (`listItem` zoals de instellingenlijst). */
export function buildMenuLink(): HTMLAnchorElement {
    const link = document.createElement('a');
    link.setAttribute('is', 'emby-linkbutton');
    link.className = `listItem-border ${MENU_LINK_CLASS}`;
    link.href = `#/${DEVICE_ROUTE_PATH}`;
    link.style.display = 'block';
    link.style.margin = '0 0 1em';
    link.style.padding = '0';
    const item = div('listItem');
    const icon = document.createElement('span');
    icon.className = 'material-icons listItemIcon listItemIcon-transparent devices';
    icon.setAttribute('aria-hidden', 'true');
    const body = div('listItemBody');
    body.append(div('listItemBodyText', S.menuLink), div('listItemBodyText secondary', S.menuLinkHint));
    item.append(icon, body);
    link.appendChild(item);
    return link;
}

export default async function addMenuLink(view: HTMLElement, userId?: string, apiClient?: ApiClient): Promise<void> {
    const client = apiClient ?? ServerConnections.currentApiClient();
    if (!client || view.querySelector(`.${MENU_LINK_CLASS}`)) return;
    if (userId && userId !== client.getCurrentUserId()) return;
    const result = await loadDevice(client);
    const container = view.querySelector('.settingsContainer');
    if (result.kind !== 'ok' || !container?.parentElement || view.querySelector(`.${MENU_LINK_CLASS}`)) return;
    container.parentElement.insertBefore(buildMenuLink(), container);
}
