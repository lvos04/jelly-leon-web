import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { jlHook } from 'jelly-leon/hooks';

import itemQualityLabel from './itemLabel';

// Haak JLW-0007 (H-ITEMDETAILS). De controller zelf is te groot om met dubbels te laden; daarom: (1) de plaatsing in
// het upstream-bestand (precies één import en één aanroep, in reloadFromItem, niet ge-awaited) en (2) de echte
// haakmodule met de echte tabelregel 'itemdetails.reload', met een handler die een fout forceert. De browserproef
// (tools/jelly-leon-web/e2e/web_smoke.py --kwaliteit) bewijst de werking in Modern en Legacy.
vi.mock('./itemLabel', () => ({ default: vi.fn() }));

const CONTROLLER = resolve(__dirname, '../../apps/legacy/controllers/itemDetails/index.js');
const CALL = 'void jlHook(\'itemdetails.reload\', { page, item, user, apiClient });';

beforeEach(() => {
    vi.mocked(itemQualityLabel).mockReset();
    vi.spyOn(console, 'warn').mockImplementation(() => { /* stil in de test */ });
});

describe('Jelly Leon: haak itemdetails.reload in reloadFromItem (JLW-0007)', () => {
    it('should place exactly one import and one fire-and-forget call inside reloadFromItem', () => {
        const source = readFileSync(CONTROLLER, 'utf8');
        expect(source.split('\n').filter(l => l.includes('jlHook'))).toEqual([
            'import { jlHook } from \'jelly-leon/hooks\';',
            `    ${CALL}`
        ]);
        const body = source.slice(source.indexOf('function reloadFromItem('), source.indexOf('function logoImageUrl('));
        expect(body).toContain(CALL);
    });

    it('should hand the context to the quality label handler', async () => {
        const ctx = { page: document.createElement('div'), item: { Id: 'x' }, user: {}, apiClient: {} };
        await jlHook('itemdetails.reload', ctx);
        expect(itemQualityLabel).toHaveBeenCalledWith(ctx);
    });

    it.each([
        [ 'gooit', () => {
            throw new Error('kapot');
        } ],
        [ 'wijst af', () => Promise.reject(new Error('kapot')) ]
    ])('should resolve when the fork handler %s (foutgrens: de detailpagina werkt als upstream)', async (_naam, handler) => {
        vi.mocked(itemQualityLabel).mockImplementation(handler);
        await expect(jlHook('itemdetails.reload', {})).resolves.toBeUndefined();
    });
});
