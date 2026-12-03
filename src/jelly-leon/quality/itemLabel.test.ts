/* eslint-disable @typescript-eslint/naming-convention -- de JSON-velden van de server-API (Q2) zijn snake_case */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import itemQualityLabel, { formatTime, labelText, QUALITY_LABEL_CLASS } from './itemLabel';
import { QUALITY_STRINGS } from './strings';

const ITEM = 'aaaabbbbccccddddeeeeffff00001111';

function finding(extra: Record<string, unknown> = {}) {
    return { finding_id: 'f1', item_id: ITEM, type: 'decode_error', category: 'video', severity: 'hoog', status: 'open',
        ranges: [ { start_s: 1741, end_s: 1745 } ], ...extra };
}

/** Een detailpagina zoals de upstream-sjabloon: naam, twee regels met info, daarna de rest. */
function detailPage(): HTMLElement {
    const page = document.createElement('div');
    page.innerHTML = '<div class="detailPagePrimaryContainer"><div class="nameContainer"></div>'
        + '<div class="itemMiscInfo itemMiscInfo-primary"></div><div class="itemMiscInfo itemMiscInfo-secondary"></div>'
        + '<div class="mainDetailButtons"></div></div>';
    document.body.appendChild(page);
    return page;
}

/** ApiClient-dubbel: `answer` levert het antwoord of de afwijzing (zoals de ApiClient: de Response met `status`). */
function fakeApi(answer: () => Promise<unknown>) {
    const urls: string[] = [];
    return {
        urls,
        getUrl: (name: string) => `https://server/${name}`,
        fetch: vi.fn((req: { url: string }) => {
            urls.push(req.url);
            return answer();
        })
    };
}

async function run(answer: () => Promise<unknown>, id: unknown = ITEM) {
    const page = detailPage();
    const api = fakeApi(answer);
    await itemQualityLabel({ page, item: { Id: id }, apiClient: api as never });
    return { page, api, labels: page.querySelectorAll(`.${QUALITY_LABEL_CLASS}`) };
}

beforeEach(() => {
    document.body.innerHTML = '';
});

describe('Jelly Leon: kwaliteitslabel op de detailpagina (B03-057 W4)', () => {
    it('should show the admin label with count, category and time after the second info line', async () => {
        const { page, api, labels } = await run(() => Promise.resolve({ item_id: ITEM, coverage: {}, findings: [ finding() ] }));

        expect(api.urls).toEqual([ `https://server/media/v1/quality/items/${ITEM}` ]);
        expect(labels).toHaveLength(1);
        expect(labels[0].textContent).toBe('Kwaliteit: 1 probleem – beeld rond 29:01');
        expect(page.querySelector('.itemMiscInfo-secondary')?.nextElementSibling).toBe(labels[0]);
    });

    it('should only send the item id (no title or path) and accept a dashed id', async () => {
        const dashed = 'aaaabbbb-cccc-dddd-eeee-ffff00001111';
        const { api, labels } = await run(() => Promise.resolve({ item_id: ITEM, findings: [ finding() ] }), dashed);
        expect(api.urls).toEqual([ `https://server/media/v1/quality/items/${ITEM}` ]);
        expect(labels).toHaveLength(1);
    });

    it('should show the neutral user label only when the server returns it', async () => {
        const { labels } = await run(() => Promise.resolve({ item_id: ITEM, label: 'bekend_probleem' }));
        expect(labels).toHaveLength(1);
        expect(labels[0].textContent).toBe(QUALITY_STRINGS.userKnownProblem);
    });

    it.each([
        [ 'instelling uit: label null', () => Promise.resolve({ item_id: ITEM, label: null }) ],
        [ 'niet gecontroleerd: geen bevindingen', () => Promise.resolve({ item_id: ITEM, coverage: { level0: false }, findings: [] }) ],
        [ 'alleen gesloten of onderdrukte bevindingen', () => Promise.resolve({ item_id: ITEM, findings: [
            finding({ status: 'opgelost' }), finding({ status: 'onterecht' }), finding({ status: 'vervallen' }), finding({ suppressed: true }) ] }) ],
        [ 'antwoord voor een ander item', () => Promise.resolve({ item_id: 'ffff', findings: [ finding() ] }) ],
        [ 'ongeldig antwoord', () => Promise.resolve('kapot') ],
        [ 'onbekend label', () => Promise.resolve({ item_id: ITEM, label: '<b>x</b>' }) ],
        [ '404 (onzichtbaar item, module uit, stock-server; EX36)', () => Promise.reject(Object.assign(new Error('404'), { status: 404 })) ],
        [ '403 (geen recht)', () => Promise.reject(Object.assign(new Error('403'), { status: 403 })) ],
        [ '501', () => Promise.reject(Object.assign(new Error('501'), { status: 501 })) ],
        [ '500', () => Promise.reject(Object.assign(new Error('500'), { status: 500 })) ],
        [ 'netwerkfout', () => Promise.reject(new TypeError('netwerk')) ]
    ])('should show no label and no message: %s', async (_naam, answer) => {
        const errors = vi.spyOn(console, 'error');
        const { page, labels } = await run(answer);
        expect(labels).toHaveLength(0);
        expect(page.querySelectorAll('.detailPagePrimaryContainer > *')).toHaveLength(4);
        expect(errors).not.toHaveBeenCalled();
    });

    it('should do nothing without a page, item id, api client or anchor', async () => {
        const api = fakeApi(() => Promise.resolve({}));
        await itemQualityLabel({ page: null, item: { Id: ITEM }, apiClient: api as never });
        await itemQualityLabel({ page: detailPage(), item: {}, apiClient: api as never });
        await itemQualityLabel({ page: detailPage(), item: { Id: ITEM } });
        await itemQualityLabel({ page: document.createElement('div'), item: { Id: ITEM }, apiClient: api as never });
        expect(api.fetch).not.toHaveBeenCalled();
    });

    it('should replace the label on reload and ignore a slower earlier answer', async () => {
        const page = detailPage();
        const resolvers: ((v: unknown) => void)[] = [];
        const slow = fakeApi(() => new Promise(r => {
            resolvers.push(r);
        }));
        const first = itemQualityLabel({ page, item: { Id: ITEM }, apiClient: slow as never });
        await itemQualityLabel({ page, item: { Id: ITEM }, apiClient: fakeApi(() => Promise.resolve({ item_id: ITEM, label: 'bekend_probleem' })) as never });
        resolvers[0]({ item_id: ITEM, findings: [ finding() ] });
        await first;
        const labels = page.querySelectorAll(`.${QUALITY_LABEL_CLASS}`);
        expect(labels).toHaveLength(1);
        expect(labels[0].textContent).toBe(QUALITY_STRINGS.userKnownProblem);

        await itemQualityLabel({ page, item: { Id: ITEM }, apiClient: fakeApi(() => Promise.reject(new Error('x'))) as never });
        expect(page.querySelectorAll(`.${QUALITY_LABEL_CLASS}`)).toHaveLength(0);
    });

    it('should not let an earlier answer set a label after a reload without item id', async () => {
        const page = detailPage();
        const resolvers: ((v: unknown) => void)[] = [];
        const slow = fakeApi(() => new Promise(r => {
            resolvers.push(r);
        }));
        const first = itemQualityLabel({ page, item: { Id: ITEM }, apiClient: slow as never });
        await itemQualityLabel({ page, item: {}, apiClient: slow as never });
        resolvers[0]({ item_id: ITEM, findings: [ finding() ] });
        await first;
        expect(slow.fetch).toHaveBeenCalledTimes(1);
        expect(page.querySelectorAll(`.${QUALITY_LABEL_CLASS}`)).toHaveLength(0);
    });

    it('should put server text only as text, never as HTML', async () => {
        const { labels } = await run(() => Promise.resolve({ item_id: ITEM, findings: [ finding({ category: '<img src=x onerror=alert(1)>' }) ] }));
        expect(labels[0].textContent).toBe('Kwaliteit: 1 probleem – rond 29:01');
        expect(labels[0].querySelector('img')).toBeNull();
    });
});

describe('labelText en formatTime', () => {
    it('should count open findings and use plural', () => {
        expect(labelText({ findings: [ finding({ category: 'audio', ranges: [ { start_s: 3723.9 } ] }), finding() ] }))
            .toBe('Kwaliteit: 2 problemen – geluid rond 1:02:03');
    });

    it('should leave out an unknown category or missing time', () => {
        expect(labelText({ findings: [ finding({ category: 'x', ranges: [] }) ] })).toBe('Kwaliteit: 1 probleem');
    });

    it.each([ [ -1, '' ], [ Number.NaN, '' ], [ '5', '' ], [ 0, '0:00' ], [ 59.9, '0:59' ], [ 3600, '1:00:00' ] ])('formatTime(%s) = %j', (s, out) => {
        expect(formatTime(s)).toBe(out);
    });
});
/* eslint-enable @typescript-eslint/naming-convention */
