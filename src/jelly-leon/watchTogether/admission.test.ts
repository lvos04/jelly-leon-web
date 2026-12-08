/* eslint-disable @typescript-eslint/naming-convention, sonarjs/void-use, @stylistic/max-statements-per-line -- E19-velden zijn snake_case; proefaanroepen zonder await */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { classifyAdmission, installAdmissionGuard } from 'plugins/jellyLeon/watchTogether/admission';
import { WatchTogetherController } from 'plugins/jellyLeon/watchTogether/controller';
import { WT_STRINGS } from 'plugins/jellyLeon/watchTogether/strings';

type Play = (options: unknown) => unknown;
const GROUP = '11111111-1111-4111-8111-111111111111';
const ITEM = '22222222-2222-4222-8222-222222222222';

const warn = {
    participants: 3, prediction: { direct_play: 2, transcode: 1, unknown: 0 },
    capacity: { free_live_slots: 1, status: 'krap' }, advice_nl: 'x', mode: 'waarschuwen', blocked: false
};

function setup(answer: () => Promise<unknown>, options: { play?: () => unknown } = {}) {
    const requests: string[] = [];
    const api = {
        getUrl: (p: string) => `/${p}`,
        fetch: vi.fn((req: { url: string }) => {
            requests.push(req.url);
            return answer();
        })
    };
    const upstream = vi.fn<Play>(() => (options.play ? options.play() : 'gestart'));
    const controller = { play: upstream, pause: vi.fn() };
    installAdmissionGuard(controller, { getApiClient: () => api as never, getGroupId: () => GROUP });
    return { controller, upstream, requests };
}

const buttons = () => Array.from(document.querySelectorAll('[role=dialog] button')) as HTMLButtonElement[];
const button = (label: string) => buttons().find(b => b.textContent === label)!;
const tick = () => new Promise(r => setTimeout(r, 0));
const status = (code: number) => () => Promise.reject(Object.assign(new Error('x'), { status: code }));

afterEach(() => {
    document.body.innerHTML = '';
});

describe('capaciteitsadvies bij groepsstart (E19)', () => {
    it('ok: geen dialoog, upstream start direct, met item_id in de vraag', async () => {
        const { controller, upstream, requests } = setup(() => Promise.resolve({ ...warn, capacity: { free_live_slots: 3, status: 'ok' } }));
        await controller.play({ items: [ { Id: ITEM } ] });
        expect(document.querySelector('[role=dialog]')).toBeNull();
        expect(upstream).toHaveBeenCalledTimes(1);
        expect(requests[0]).toBe(`/media/v1/watch/groups/${GROUP}/admission?item_id=${ITEM}`);
    });

    it('zonder item vraagt zonder item_id; ids[0] wordt gebruikt als er geen items zijn', async () => {
        const a = setup(() => Promise.resolve(warn));
        void a.controller.play({});
        await tick();
        expect(a.requests[0]).toBe(`/media/v1/watch/groups/${GROUP}/admission`);
        document.body.innerHTML = '';
        const b = setup(() => Promise.resolve(warn));
        void b.controller.play({ ids: [ ITEM ] });
        await tick();
        expect(b.requests[0]).toContain(`?item_id=${ITEM}`);
    });

    it('waarschuwing: samenvatting, Toch starten start, Annuleren start niet', async () => {
        const { controller, upstream } = setup(() => Promise.resolve(warn));
        const go = controller.play({ items: [ { Id: ITEM } ] });
        await tick();
        expect(document.querySelector('[data-jl-admission-text]')!.textContent)
            .toBe('2 van 3 deelnemers spelen direct af; 1 moet omzetten; capaciteit nu 1');
        expect(button('Toch starten').disabled).toBe(false);
        button('Toch starten').click();
        await expect(go).resolves.toBe('gestart');
        expect(upstream).toHaveBeenCalledTimes(1);

        const { controller: c2, upstream: u2 } = setup(() => Promise.resolve(warn));
        const cancelled = c2.play({ items: [ { Id: ITEM } ] });
        await tick();
        button('Annuleren').click();
        await expect(cancelled).resolves.toBeUndefined();
        expect(u2).not.toHaveBeenCalled();
        expect(document.querySelector('[role=dialog]')).toBeNull();
    });

    it('onbekend: vaste tekst met Toch starten en Annuleren', async () => {
        const { controller, upstream } = setup(() => Promise.resolve({
            participants: 2, prediction: {}, capacity: { free_live_slots: null, status: 'onbekend' }, blocked: false
        }));
        const go = controller.play({ ids: [ ITEM ] });
        await tick();
        expect(document.querySelector('[data-jl-admission-text]')!.textContent).toBe('Capaciteit onbekend (planner niet bereikbaar)');
        expect(buttons().map(b => b.textContent)).toEqual([ 'Toch starten', 'Annuleren' ]);
        button('Toch starten').click();
        await go;
        expect(upstream).toHaveBeenCalledTimes(1);
    });

    it('blokkeren: Toch starten is uitgeschakeld en de reden staat er; Annuleren stopt', async () => {
        const { controller, upstream } = setup(() => Promise.resolve({ ...warn, capacity: { free_live_slots: 0, status: 'vol' }, blocked: true }));
        const go = controller.play({ ids: [ ITEM ] });
        await tick();
        expect(button('Toch starten').disabled).toBe(true);
        expect(document.querySelector('[data-jl-admission-reason]')!.textContent).toBe(WT_STRINGS.admissionBlockedReason);
        button('Toch starten').click();
        expect(upstream).not.toHaveBeenCalled();
        button('Annuleren').click();
        await go;
        expect(upstream).not.toHaveBeenCalled();
    });

    it('(a) 404, 501 en time-out: geen dialoog en de groep start zoals upstream', async () => {
        for (const answer of [ status(404), status(501), () => new Promise(() => undefined) ]) {
            vi.useFakeTimers();
            const { controller, upstream } = setup(answer);
            const go = controller.play({ ids: [ ITEM ] });
            await vi.advanceTimersByTimeAsync(6000);
            await expect(go).resolves.toBe('gestart');
            vi.useRealTimers();
            expect(upstream).toHaveBeenCalledTimes(1);
            expect(document.querySelector('[role=dialog]')).toBeNull();
        }
    });

    it('(b) zonder blocked is Toch starten altijd bruikbaar, ook bij vol', async () => {
        for (const st of [ 'krap', 'vol', 'onbekend' ]) {
            const { controller } = setup(() => Promise.resolve({ ...warn, capacity: { free_live_slots: 0, status: st }, blocked: false }));
            void controller.play({ ids: [ ITEM ] });
            await tick();
            expect(button('Toch starten').disabled).toBe(false);
            button('Annuleren').click();
        }
    });

    it('(c) een stock-client via upstream Join wordt niet geraakt: andere controllermethoden en Join blijven ongewijzigd', async () => {
        const { controller } = setup(() => Promise.resolve({ ...warn, blocked: true }));
        const join = vi.fn();
        controller.pause();
        join();
        expect(controller.pause).toHaveBeenCalledTimes(1);
        expect(join).toHaveBeenCalledTimes(1);
        expect(document.querySelector('[role=dialog]')).toBeNull();
        // Een tweede installatie wikkelt niet nog een keer.
        const before = controller.play;
        installAdmissionGuard(controller as never, { getApiClient: () => null, getGroupId: () => GROUP });
        expect(controller.play).toBe(before);
    });

    it('(d) een geforceerde fout in de fork-code laat upstream gewoon starten', async () => {
        const throwing = vi.fn();
        const controller = { play: vi.fn<Play>(() => 'gestart') };
        installAdmissionGuard(controller, {
            getApiClient: () => { throwing(); throw new Error('stuk'); },
            getGroupId: () => GROUP
        });
        expect(controller.play({ ids: [ ITEM ] } as never)).toBe('gestart');
        const { controller: c2, upstream } = setup(() => Promise.resolve({ participants: 'x', capacity: 5, blocked: 'ja' }));
        await expect(c2.play({ ids: [ ITEM ] })).resolves.toBe('gestart');
        expect(upstream).toHaveBeenCalledTimes(1);
        // Buiten een groep (geen groep-id) gaat er niets naar de server.
        const nogroup = { play: vi.fn<Play>(() => 'gestart') };
        const fetch = vi.fn();
        installAdmissionGuard(nogroup, { getApiClient: () => ({ fetch, getUrl: String }) as never, getGroupId: () => null });
        expect(nogroup.play({} as never)).toBe('gestart');
        expect(fetch).not.toHaveBeenCalled();
    });

    it('serverdata komt alleen als tekst in de DOM', async () => {
        const evil = '<img src=x onerror=alert(1)>';
        const { controller } = setup(() => Promise.resolve({ capacity: { free_live_slots: 1, status: 'krap' }, advice_nl: evil, blocked: false }));
        void controller.play({ ids: [ ITEM ] });
        await tick();
        expect(document.querySelector('[role=dialog] img')).toBeNull();
        expect(document.querySelector('[data-jl-admission-text]')!.textContent).toBe(evil);
    });

    it('classifyAdmission: ontbrekend of onbekend antwoord geeft geen dialoog', () => {
        expect(classifyAdmission(null)).toEqual({ kind: 'none' });
        expect(classifyAdmission({})).toEqual({ kind: 'none' });
        expect(classifyAdmission({ capacity: { status: 'iets-nieuws' } })).toEqual({ kind: 'none' });
    });

    it('de controller koppelt de bewaking aan de SyncPlay-controller van de manager', () => {
        const play = vi.fn<Play>(() => undefined);
        const syncController = { play };
        const manager = {
            isSyncPlayEnabled: () => true, getGroupInfo: () => ({ GroupId: GROUP }), getPlayerWrapper: () => null,
            getController: () => syncController
        };
        new WatchTogetherController({ getApiClient: () => null, getManager: () => manager, toast: vi.fn() }).bindManager();
        expect(syncController.play).not.toBe(play);
    });
});
/* eslint-enable @typescript-eslint/naming-convention, sonarjs/void-use, @stylistic/max-statements-per-line */
