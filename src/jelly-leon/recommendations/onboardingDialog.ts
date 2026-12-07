/* eslint-disable @typescript-eslint/naming-convention -- de JSON-velden van de server-API (B03-035) zijn snake_case */
/**
 * Dialoog "Wat kijk je graag?" (W-3, koude start): genrechips en een raster titels uit `/onboarding/candidates`.
 * De client vult zelf niets aan: wat de server niet teruggeeft (bijvoorbeeld voor een kinderprofiel) bestaat niet.
 */
import toast from 'components/toast/toast';

import { getCandidates, idKey, loadItems, putOnboarding } from './api';
import { button, type DialogContext, element, note, openDialog } from './dialog';
import { REC_STRINGS } from './strings';

const MAX_GENRES = 10;
const MAX_LIKED = 20;
const MAX_TITLES = 24;

function toggle(el: HTMLElement, selected: Set<string>, key: string, max: number): void {
    if (selected.has(key)) {
        selected.delete(key);
    } else if (selected.size < max) {
        selected.add(key);
    }
    el.setAttribute('aria-pressed', String(selected.has(key)));
    el.classList.toggle('jlSelected', selected.has(key));
}

function choice(className: string, label: string, selected: Set<string>, key: string, max: number): HTMLButtonElement {
    const el = button(label, className, () => toggle(el, selected, key, max));
    el.setAttribute('aria-pressed', 'false');
    return el;
}

export function openOnboardingDialog(ctx: DialogContext): void {
    const { apiClient, userId } = ctx;
    const dialog = openDialog(REC_STRINGS.onboardingTitle, 'jlOnboardingDialog');
    note(dialog.body, REC_STRINGS.dialogLoading, 'jlDialogLoading');
    const genres = new Set<string>();
    const liked = new Set<string>();

    const save = (body: Parameters<typeof putOnboarding>[1]) => putOnboarding(apiClient, body)
        .then(() => {
            dialog.close();
            ctx.onChanged();
        })
        .catch(() => toast(REC_STRINGS.saveFailed));

    getCandidates(apiClient).then(async candidates => {
        const ids = (Array.isArray(candidates.items) ? candidates.items : []).slice(0, MAX_TITLES).map(i => i.item_id);
        const items = await loadItems(apiClient, userId, ids);
        dialog.body.innerHTML = '';

        const chips = element('div', 'jlOnboardingGenres');
        for (const genre of Array.isArray(candidates.genres) ? candidates.genres : []) {
            chips.appendChild(choice('raised jlGenreChip', genre.name_nl, genres, genre.name_nl, MAX_GENRES));
        }
        dialog.body.appendChild(chips);

        // Alleen titels die de server gaf én die Jellyfin de gebruiker laat zien (dubbel slot).
        const shown = ids.filter(id => items.has(idKey(id)));
        if (!shown.length) note(dialog.body, REC_STRINGS.onboardingNone);
        const grid = element('div', 'jlOnboardingGrid');
        for (const id of shown) {
            const item = items.get(idKey(id));
            const tile = choice('jlTitleTile', '', liked, id, MAX_LIKED);
            tile.setAttribute('data-id', id);
            const tag = item?.ImageTags?.Primary;
            if (tag) {
                const img = element('img');
                img.alt = '';
                img.src = apiClient.getScaledImageUrl(id, { type: 'Primary', maxHeight: 240, tag });
                tile.appendChild(img);
            }
            tile.appendChild(element('span', 'jlTitleName', item?.Name ?? ''));
            grid.appendChild(tile);
        }
        dialog.body.appendChild(grid);
    }).catch(() => {
        dialog.body.innerHTML = '';
        note(dialog.body, REC_STRINGS.dialogUnavailable, 'jlDialogUnavailable');
    });

    dialog.footer.append(
        button(REC_STRINGS.onboardingSave, 'raised button-submit jlOnboardingSave', () => {
            save({ genres: [ ...genres ], liked_item_ids: [ ...liked ], skipped: false }).catch(() => undefined);
        }),
        button(REC_STRINGS.onboardingSkip, 'raised jlOnboardingSkip', () => {
            save({ skipped: true }).catch(() => undefined);
        })
    );
}
/* eslint-enable @typescript-eslint/naming-convention */
