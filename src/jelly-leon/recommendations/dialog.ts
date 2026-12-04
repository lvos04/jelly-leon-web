/**
 * Jelly Leon: gedeelde dialoogschil voor de aanbevelingsdialogen W-2, W-3 en W-4 (S-G4-45, bouwplan B03 §F2.6.1).
 * Ze gebruiken de upstream `dialogHelper` en de upstream formdialog-opmaak; er komt geen nieuwe haak of route bij.
 */
import type { ApiClient } from 'jellyfin-apiclient';

import dialogHelper from 'components/dialogHelper/dialogHelper';
import layoutManager from 'components/layoutManager';

import 'components/formdialog.scss';
import './dialogs.scss';
import 'elements/emby-button/emby-button';
import 'elements/emby-button/paper-icon-button-light';
import 'elements/emby-checkbox/emby-checkbox';
import 'elements/emby-input/emby-input';
import 'elements/emby-select/emby-select';

import { REC_STRINGS } from './strings';

export interface DialogContext {
    apiClient: ApiClient;
    userId: string;
    /** Na een wijziging die de rij kan veranderen (instellingen, koude start, wissen). */
    onChanged: () => void;
}

export interface Dialog {
    body: HTMLElement;
    footer: HTMLElement;
    close: () => void;
}

export function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text) el.textContent = text;
    return el;
}

export function button(text: string, className: string, onClick: () => void): HTMLButtonElement {
    const el = element('button', className, text);
    el.setAttribute('is', 'emby-button');
    el.type = 'button';
    el.addEventListener('click', onClick);
    return el;
}

/** Een tekstregel in de body; `className` voor de tests en de opmaak. */
export function note(parent: HTMLElement, text: string, className = ''): HTMLElement {
    const p = element('p', `jlDialogNote ${className}`.trim(), text);
    parent.appendChild(p);
    return p;
}

/** Opent een lege dialoog met kop en sluitknop; de inhoud komt in `body`, de knoppen in `footer`. */
export function openDialog(title: string, className: string): Dialog {
    const dlg = dialogHelper.createDialog({
        removeOnClose: true,
        scrollY: true,
        size: layoutManager.tv ? 'fullscreen' : 'small'
    }) as HTMLElement;
    dlg.classList.add('formDialog', 'jlRecommendationsDialog', className);

    const head = element('div', 'formDialogHeader');
    const close = element('button', 'btnCancel autoSize');
    close.setAttribute('is', 'paper-icon-button-light');
    close.type = 'button';
    close.title = REC_STRINGS.close;
    close.setAttribute('aria-label', REC_STRINGS.close);
    close.innerHTML = '<span class="material-icons arrow_back" aria-hidden="true"></span>';
    head.appendChild(close);
    head.appendChild(element('h3', 'formDialogHeaderTitle', title));

    const content = element('div', 'formDialogContent smoothScrollY');
    const body = element('div', 'dialogContentInner dialog-content-centered');
    content.appendChild(body);
    const footer = element('div', 'formDialogFooter');

    dlg.append(head, content, footer);
    const closeDialog = () => dialogHelper.close(dlg);
    close.addEventListener('click', closeDialog);
    dialogHelper.open(dlg).catch(() => undefined);
    return { body, footer, close: closeDialog };
}
