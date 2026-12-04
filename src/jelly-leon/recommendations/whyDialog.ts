/** Dialoog "Waarom aanbevolen?" (W-2): één tot drie redenen uit `/why`, met "Niet interessant" en "Meer zoals dit". */
import { getWhy } from './api';
import { button, type DialogContext, element, note, openDialog } from './dialog';
import { REC_STRINGS } from './strings';

export interface WhyOptions extends Pick<DialogContext, 'apiClient'> {
    itemId: string;
    /** `show_reasons=false`: de dialoog bestaat dan niet. */
    showReasons: boolean;
    onNotInterested: () => void;
    onMoreLikeThis: () => void;
}

export function openWhyDialog(options: WhyOptions): void {
    if (!options.showReasons) return;
    const dialog = openDialog(REC_STRINGS.whyTitle, 'jlWhyDialog');
    note(dialog.body, REC_STRINGS.dialogLoading, 'jlDialogLoading');

    getWhy(options.apiClient, options.itemId).then(why => {
        dialog.body.innerHTML = '';
        // Alleen de teksten van de server: de client voegt niets toe en toont nooit een ander profiel.
        const texts = (Array.isArray(why.reasons) ? why.reasons : []).map(r => r.text_nl).filter(Boolean).slice(0, 3);
        if (!texts.length) note(dialog.body, REC_STRINGS.whyNone);
        const list = element('ul', 'jlWhyReasons');
        for (const text of texts) list.appendChild(element('li', '', text));
        if (texts.length) dialog.body.appendChild(list);
        if (why.excluded) note(dialog.body, REC_STRINGS.whyExcluded);

        dialog.footer.append(
            button(REC_STRINGS.menuNotInterested, 'raised jlWhyNotInterested', () => {
                dialog.close();
                options.onNotInterested();
            }),
            button(REC_STRINGS.menuMoreLikeThis, 'raised jlWhyMore', () => {
                dialog.close();
                options.onMoreLikeThis();
            })
        );
    }).catch(() => {
        dialog.body.innerHTML = '';
        note(dialog.body, REC_STRINGS.dialogUnavailable, 'jlDialogUnavailable');
    });
}
