/**
 * Jelly Leon: scherm "Zoeken in ondertitels" (B03-008). Per treffer: titel (`name`), tijdcode en de cue als reden;
 * "Afspelen vanaf hier" start de upstream-speler op de tijdcode. Toestanden: laden, leeg, fout, module uit.
 */
import type { ApiClient } from 'jellyfin-apiclient';

import { MAX_QUERY, MIN_QUERY, type SceneHit, type SceneItem, searchScenes } from './api';
import { SCENE_STRINGS as S } from './strings';
import { formatTimecode, msToTicks } from './time';

export const SCENES_PAGE_CLASS = 'jlScenesPage';

export interface ScenesDeps {
    apiClient: ApiClient;
    /** Start de upstream-speler op `startPositionTicks`. */
    play: (itemId: string, startPositionTicks: number) => Promise<unknown>;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
}

export class ScenesPage {
    private readonly results = el('div', 'jlScenesResults');
    private readonly status = el('div', 'jlScenesStatus');
    private readonly input = el('input', 'emby-input jlScenesInput');
    private seq = 0;

    constructor(private readonly root: HTMLElement, private readonly deps: ScenesDeps) {}

    render(): void {
        const form = el('form', 'jlScenesForm');
        this.input.type = 'search';
        this.input.maxLength = MAX_QUERY;
        this.input.setAttribute('aria-label', S.inputLabel);
        this.input.placeholder = S.inputLabel;
        const submit = el('button', 'raised button-submit jlScenesSubmit', S.submit);
        submit.type = 'submit';
        form.append(this.input, submit);
        form.addEventListener('submit', event => {
            event.preventDefault();
            void this.search(this.input.value.trim());
        });
        this.status.setAttribute('role', 'status');
        this.root.classList.add(SCENES_PAGE_CLASS);
        this.root.textContent = '';
        this.root.append(form, this.status, this.results);
        this.setStatus(S.hint);
    }

    private setStatus(text: string): void {
        this.status.textContent = text;
    }

    /** Eén zoekopdracht; een nieuwere opdracht maakt een oudere antwoord waardeloos. */
    async search(query: string): Promise<void> {
        const seq = ++this.seq;
        this.results.textContent = '';
        if (query.length < MIN_QUERY) return this.setStatus(S.hint);
        this.setStatus(S.loading);
        await this.load(query, null, seq);
    }

    private async load(query: string, cursor: string | null, seq: number): Promise<void> {
        const result = await searchScenes(this.deps.apiClient, query, cursor);
        if (seq !== this.seq) return;
        if (result.kind !== 'ok') return this.setStatus(result.kind === 'absent' ? S.moduleOff : S.error);
        this.results.querySelector('.jlScenesMore')?.remove();
        for (const item of result.page.items) this.results.appendChild(this.renderItem(item));
        if (!this.results.children.length) return this.setStatus(S.empty);
        this.setStatus('');
        if (result.page.next_cursor) {
            const more = el('button', 'raised jlScenesMore', S.more);
            more.type = 'button';
            more.addEventListener('click', () => {
                more.disabled = true;
                void this.load(query, result.page.next_cursor, seq);
            });
            this.results.appendChild(more);
        }
    }

    private renderItem(item: SceneItem): HTMLElement {
        const block = el('section', 'jlScenesItem');
        block.appendChild(el('h2', 'jlScenesTitle', item.name));
        for (const hit of item.hits) block.appendChild(this.renderHit(item, hit));
        return block;
    }

    private renderHit(item: SceneItem, hit: SceneHit): HTMLElement {
        const row = el('div', 'jlScenesHit');
        row.appendChild(el('span', 'jlScenesTime', formatTimecode(hit.start_ms)));
        const reason = el('span', 'jlScenesReason');
        reason.append(el('span', 'jlScenesReasonLabel secondary', `${S.reason}: `), el('span', 'jlScenesCue', hit.text));
        row.appendChild(reason);
        const play = el('button', 'raised button-alt jlScenesPlay', S.play);
        play.type = 'button';
        play.setAttribute('is', 'emby-button');
        play.addEventListener('click', () => {
            this.deps.play(item.item_id, msToTicks(hit.start_ms)).catch(() => undefined);
        });
        row.appendChild(play);
        return row;
    }
}
