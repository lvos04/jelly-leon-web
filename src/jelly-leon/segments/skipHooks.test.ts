/* eslint-disable @typescript-eslint/naming-convention -- JSON-contractvelden van module Segments (F6.5.4) */
import { MediaSegmentType } from '@jellyfin/sdk/lib/generated-client/models/media-segment-type';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { error, fakeApiClient, response } from 'jelly-leon/device/testUtils';

const state = vi.hoisted(() => ({
    apiClient: undefined as unknown,
    locale: 'nl',
    localeThrows: false,
    syncPlay: false,
    syncPlayThrows: false,
    seeks: [] as unknown[],
    prompts: [] as unknown[]
}));

vi.mock('lib/jellyfin-apiclient', () => ({ ServerConnections: { currentApiClient: () => state.apiClient, getApi: () => ({}) } }));
vi.mock('lib/globalize', () => ({
    default: {
        getCurrentLocale: () => {
            if (state.localeThrows) throw new Error('kapot');
            return state.locale;
        },
        translate: (key: string, arg?: string) => arg ? `${key}:${arg}` : key
    }
}));
vi.mock('components/pluginManager', () => ({
    pluginManager: {
        firstOfType: () => {
            if (state.syncPlayThrows) throw new Error('kapot');
            return { instance: { Manager: { isSyncPlayEnabled: () => state.syncPlay } } };
        }
    }
}));
vi.mock('components/focusManager', () => ({ default: { isCurrentlyFocusable: () => false, focus: () => undefined } }));
vi.mock('components/layoutManager', () => ({ default: { tv: false } }));
vi.mock('scripts/settings/userSettings', () => ({ enableNextVideoInfoOverlay: () => false, currentSettings: { get: () => false } }));
vi.mock('utils/dom', () => ({ default: { addEventListener: () => undefined, removeEventListener: () => undefined, whichTransitionEvent: () => 'transitionend' } }));
vi.mock('./../../components/../apps/legacy/features/playback/utils/mediaSegments', () => ({ isInSegment: () => true, findCurrentSegment: () => undefined }));

import { MediaSegmentAction } from 'apps/legacy/features/playback/constants/mediaSegmentAction';
import { getMediaSegmentAction } from 'apps/legacy/features/playback/utils/mediaSegmentSettings';
import { bindMediaSegmentManager } from 'apps/legacy/features/playback/utils/mediaSegmentManager';
import { bindSkipSegment } from 'components/playback/skipsegment';

import { applyPreferences, currentPreferences, jlAskInsteadOfSkip, jlDefaultAction, jlSkipText, resetSkipHooksForTests } from './skipHooks';

// eslint-disable-next-line sonarjs/no-clear-text-protocols -- nagebootste ApiClient (testUtils), geen echt verzoek
const PREF_URL = 'http://srv/media/v1/segments/preferences/me';

/** Een ApiClient die route 17 beantwoordt; `actions` is de voorkeur van de gebruiker. */
function serveModule(actions: Record<string, string> = {}) {
    const fake = fakeApiClient(() => response(200, { user: 'me', etag: 'e', actions }));
    state.apiClient = fake.apiClient;
    return fake;
}

/** Wacht tot de achtergrondaanvraag klaar is. */
async function settle() {
    await new Promise(resolve => setTimeout(resolve, 0));
    await new Promise(resolve => setTimeout(resolve, 0));
}

/** Zet de toestand "module aan" in met een eerste aanroep en wacht op het antwoord. */
async function activate(actions: Record<string, string> = {}) {
    const fake = serveModule(actions);
    jlSkipText('Intro');
    await settle();
    return fake;
}

const userSettings = (stored: Record<string, string>) => ({ get: (key: string) => stored[key] ?? false }) as never;

beforeEach(() => {
    resetSkipHooksForTests();
    state.apiClient = undefined;
    state.locale = 'nl';
    state.localeThrows = false;
    state.syncPlay = false;
    state.syncPlayThrows = false;
    state.seeks = [];
    state.prompts = [];
    document.body.innerHTML = '';
    localStorage.clear();
});

describe('voorlaad van de voorkeur', () => {
    it('een getoonde pagina (viewshow) laadt route 17 vóór de eerste afspeelstart, één keer per TTL', async () => {
        const { calls } = serveModule({ recap: 'default' });
        document.dispatchEvent(new CustomEvent('viewshow'));
        document.dispatchEvent(new CustomEvent('viewshow'));
        await settle();
        expect(calls).toHaveLength(1);
        expect(getMediaSegmentAction(userSettings({}), MediaSegmentType.Recap)).toBe(MediaSegmentAction.AskToSkip);
    });
});

describe('H-SKIPTEXT: knoptekst per segmenttype', () => {
    it.each([
        [ 'Intro', 'Sla intro over' ],
        [ 'Recap', 'Sla samenvatting over' ],
        [ 'Outro', 'Sla aftiteling over' ],
        [ 'Preview', 'Sla vooruitblik over' ],
        [ 'Commercial', 'Sla reclame over' ]
    ])('Nederlands: %s → "%s"', async (type, text) => {
        await activate();
        expect(jlSkipText(type)).toBe(text);
    });

    it.each([
        [ 'Intro', 'Skip intro' ],
        [ 'Recap', 'Skip recap' ],
        [ 'Outro', 'Skip credits' ]
    ])('Engels: %s → "%s"; Preview en Commercial houden de upstream-tekst', async (type, text) => {
        state.locale = 'en-US';
        await activate();
        expect(jlSkipText(type)).toBe(text);
        expect(jlSkipText('Preview')).toBeNull();
        expect(jlSkipText('Commercial')).toBeNull();
    });

    it('andere talen houden de upstream-tekst', async () => {
        state.locale = 'de';
        await activate();
        expect(jlSkipText('Intro')).toBeNull();
    });

    it('de echte knop toont de tekst met het pijlsymbool; een andere taal toont MediaSegmentSkipPrompt', async () => {
        await activate();
        const skip = bindSkipSegment({ getCurrentPlayer: () => undefined, currentTime: () => 0, seek: () => undefined } as never);
        const segment = { Type: 'Outro', StartTicks: 0, EndTicks: 9e9 };
        (skip as unknown as { currentSegment: unknown }).currentSegment = segment;
        skip.createSkipElement();
        skip.setButtonText();
        const button = document.querySelector('.skip-button') as HTMLElement;
        expect(button.textContent).toBe('Sla aftiteling over');
        expect(button.querySelector('.skip_next')).not.toBeNull();
        state.locale = 'fr';
        skip.setButtonText();
        expect(button.textContent).toBe('MediaSegmentSkipPrompt:MediaSegmentType.Outro');
    });

    it('module uit (404) of stock-server (501): tekst gelijk aan upstream', async () => {
        for (const status of [ 404, 501 ]) {
            resetSkipHooksForTests();
            state.apiClient = fakeApiClient(() => error(status, 'x')).apiClient;
            jlSkipText('Intro');
            await settle();
            expect(jlSkipText('Intro')).toBeNull();
        }
    });

    it('(d) een fout in de forkcode (taalbepaling gooit) laat de upstream-tekst staan', async () => {
        await activate();
        state.localeThrows = true;
        expect(jlSkipText('Intro')).toBeNull();
        const skip = bindSkipSegment({ getCurrentPlayer: () => undefined } as never);
        (skip as unknown as { currentSegment: unknown }).currentSegment = { Type: 'Intro' };
        skip.createSkipElement();
        skip.setButtonText();
        expect(document.querySelector('.skip-button')?.textContent).toBe('MediaSegmentSkipPrompt:MediaSegmentType.Intro');
    });

    it('in een SyncPlay-groep krijgt de knop de tooltip, daarbuiten niet', async () => {
        await activate();
        const button = document.createElement('button');
        state.syncPlay = true;
        jlSkipText('Intro', button);
        expect(button.title).toBe('In een groep vraagt Jelly Leon eerst');
        state.syncPlay = false;
        jlSkipText('Intro', button);
        expect(button.hasAttribute('title')).toBe(false);
    });
});

describe('H-SEGACTION: standaardactie per type', () => {
    it('zonder antwoord van de server (stock/module uit) blijft de upstream-standaard: Recap doet niets', async () => {
        state.apiClient = fakeApiClient(() => error(404, 'x')).apiClient;
        for (const type of Object.values(MediaSegmentType)) getMediaSegmentAction(userSettings({}), type);
        await settle();
        expect(getMediaSegmentAction(userSettings({}), MediaSegmentType.Recap)).toBe(MediaSegmentAction.None);
        expect(getMediaSegmentAction(userSettings({}), MediaSegmentType.Intro)).toBe(MediaSegmentAction.AskToSkip);
        expect(getMediaSegmentAction(userSettings({}), MediaSegmentType.Outro)).toBe(MediaSegmentAction.AskToSkip);
    });

    it.each([
        [ MediaSegmentType.Intro, MediaSegmentAction.AskToSkip ],
        [ MediaSegmentType.Recap, MediaSegmentAction.AskToSkip ],
        [ MediaSegmentType.Outro, MediaSegmentAction.AskToSkip ],
        [ MediaSegmentType.Preview, MediaSegmentAction.None ],
        [ MediaSegmentType.Commercial, MediaSegmentAction.None ],
        [ MediaSegmentType.Unknown, MediaSegmentAction.None ]
    ])('module aan, geen eigen keuze: %s → %s (nooit automatisch overslaan)', async (type, expected) => {
        await activate({ intro: 'default', recap: 'default', credits: 'default' });
        expect(getMediaSegmentAction(userSettings({}), type)).toBe(expected);
    });

    it('de voorkeur per gebruiker (route 17) telt als standaard: ask, skip, none', async () => {
        await activate({ intro: 'skip', recap: 'none', credits: 'ask', preview: 'ask' });
        expect(getMediaSegmentAction(userSettings({}), MediaSegmentType.Intro)).toBe(MediaSegmentAction.Skip);
        expect(getMediaSegmentAction(userSettings({}), MediaSegmentType.Recap)).toBe(MediaSegmentAction.None);
        expect(getMediaSegmentAction(userSettings({}), MediaSegmentType.Outro)).toBe(MediaSegmentAction.AskToSkip);
        expect(getMediaSegmentAction(userSettings({}), MediaSegmentType.Preview)).toBe(MediaSegmentAction.AskToSkip);
    });

    it('(b) een eigen keuze in de upstream-instellingen wint altijd, ook van de voorkeur', async () => {
        await activate({ intro: 'skip', recap: 'skip', credits: 'ask' });
        const own = userSettings({
            segmentTypeAction__Intro: 'None',
            segmentTypeAction__Recap: 'AskToSkip',
            segmentTypeAction__Outro: 'Skip'
        });
        expect(getMediaSegmentAction(own, MediaSegmentType.Intro)).toBe(MediaSegmentAction.None);
        expect(getMediaSegmentAction(own, MediaSegmentType.Recap)).toBe(MediaSegmentAction.AskToSkip);
        expect(getMediaSegmentAction(own, MediaSegmentType.Outro)).toBe(MediaSegmentAction.Skip);
    });

    it('(a) schrijft nooit in de browseropslag en vraagt alleen route 17 (alleen lezen)', async () => {
        const setItem = vi.spyOn(Storage.prototype, 'setItem');
        const removeItem = vi.spyOn(Storage.prototype, 'removeItem');
        const { calls } = await activate({ intro: 'skip' });
        for (const type of Object.values(MediaSegmentType)) getMediaSegmentAction(userSettings({}), type);
        expect(setItem).not.toHaveBeenCalled();
        expect(removeItem).not.toHaveBeenCalled();
        expect(Object.keys(localStorage).filter(key => key.startsWith('segmentTypeAction'))).toEqual([]);
        expect(calls.every(call => call.type === 'GET' && call.url === PREF_URL)).toBe(true);
        expect(calls).toHaveLength(1);
    });

    it('(d) een fout in de forkcode (voorkeur onleesbaar) geeft de upstream-standaard', () => {
        const broken = (): never => {
            throw new Error('kapot');
        };
        state.apiClient = { getUrl: broken, fetch: broken };
        expect(jlDefaultAction('Recap', MediaSegmentAction.None)).toBe(MediaSegmentAction.None);
        expect(getMediaSegmentAction(userSettings({}), MediaSegmentType.Intro)).toBe(MediaSegmentAction.AskToSkip);
    });

    it('een antwoord zonder `actions` is geen module Segments: upstream blijft gelden', async () => {
        state.apiClient = fakeApiClient(() => response(200, { iets: 'anders' })).apiClient;
        jlDefaultAction('Recap', MediaSegmentAction.None);
        await settle();
        expect(jlDefaultAction('Recap', MediaSegmentAction.None)).toBe(MediaSegmentAction.None);
    });

    it('een andere gebruiker op hetzelfde apparaat erft de voorkeur niet', async () => {
        const first = await activate({ intro: 'skip' });
        expect(jlDefaultAction('Intro', MediaSegmentAction.AskToSkip)).toBe(MediaSegmentAction.Skip);
        (first.apiClient as unknown as { getCurrentUserId: () => string }).getCurrentUserId = () => 'user-2';
        expect(jlDefaultAction('Intro', MediaSegmentAction.AskToSkip)).toBe(MediaSegmentAction.AskToSkip);
    });
});

describe('H-SYNCPLAY-SKIP: groepsregel', () => {
    const segment = { Type: 'Outro', StartTicks: 0, EndTicks: 60_000_000_000 } as never;

    function manager() {
        const playbackManager = {
            seek: (ticks: number) => state.seeks.push(ticks),
            nextTrack: () => undefined,
            promptToSkip: (s: unknown) => state.prompts.push(s),
            getCurrentPlayer: () => undefined
        };
        return bindMediaSegmentManager(playbackManager as never);
    }

    it('buiten een groep springt "Overslaan" zoals upstream naar EndTicks', async () => {
        await activate();
        manager().skipSegment(segment);
        expect(state.seeks).toEqual([ 60_000_000_000 ]);
        expect(state.prompts).toHaveLength(0);
    });

    it('in een groep wordt "Overslaan" "Vragen": geen sprong, wel de knop (ook voor kinderen: geen profielcontrole)', async () => {
        await activate();
        state.syncPlay = true;
        manager().skipSegment(segment);
        expect(state.seeks).toEqual([]);
        expect(state.prompts).toEqual([ segment ]);
        expect(jlAskInsteadOfSkip()).toBe(true);
    });

    it('module uit of stock-server: in een groep geldt het upstream-gedrag', async () => {
        state.apiClient = fakeApiClient(() => error(404, 'x')).apiClient;
        jlAskInsteadOfSkip();
        await settle();
        state.syncPlay = true;
        manager().skipSegment(segment);
        expect(state.seeks).toEqual([ 60_000_000_000 ]);
    });

    it('(d) een fout in de forkcode (SyncPlay-plugin gooit) laat de upstream-sprong gebeuren', async () => {
        await activate();
        state.syncPlay = true;
        state.syncPlayThrows = true;
        manager().skipSegment(segment);
        expect(state.seeks).toEqual([ 60_000_000_000 ]);
        expect(state.prompts).toHaveLength(0);
    });

    it('een geseekte-terug segment blijft genegeerd, ook in een groep', async () => {
        await activate();
        state.syncPlay = true;
        const m = manager() as unknown as { lastTime: number, skipSegment: (s: unknown) => void };
        m.lastTime = 5;
        m.skipSegment({ Type: 'Outro', StartTicks: 1, EndTicks: 60_000_000_000 });
        expect(state.prompts).toHaveLength(0);
        expect(state.seeks).toEqual([]);
    });
});
/* eslint-enable @typescript-eslint/naming-convention */

describe('S-G4-23-K1 en voorkeur verversen', () => {
    it('een in-flight antwoord voor een vorige gebruiker wordt genegeerd', async () => {
        const gate: { resolve?: (r: Response) => void } = {};
        let who = 'user-a';
        const apiClient = {
            getUrl: (p: string) => `http://srv/${p}`,
            getCurrentUserId: () => who,
            fetch: vi.fn()
                .mockImplementationOnce(() => new Promise<Response>(resolve => {
                    gate.resolve = resolve;
                }))
                .mockImplementation(() => Promise.resolve(response(200, { actions: { recap: 'none' }, etag: 'b' })))
        };
        state.apiClient = apiClient;
        jlSkipText('Intro');
        who = 'user-b';
        jlSkipText('Intro');
        await settle();
        gate.resolve?.(response(200, { actions: { intro: 'skip' }, etag: 'a' }));
        await settle();
        expect(jlDefaultAction('Intro', MediaSegmentAction.None)).toBe(MediaSegmentAction.AskToSkip);
        expect(jlDefaultAction('Recap', MediaSegmentAction.AskToSkip)).toBe(MediaSegmentAction.None);
        expect(currentPreferences().etag).toBe('b');
    });

    it('applyPreferences geldt direct in de speler', async () => {
        await activate({});
        applyPreferences({ intro: 'skip' }, 'x');
        expect(jlDefaultAction('Intro', MediaSegmentAction.None)).toBe(MediaSegmentAction.Skip);
        expect(localStorage.length).toBe(0);
    });
});
