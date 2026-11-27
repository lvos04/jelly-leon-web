import type { PlayMethod } from '@jellyfin/sdk/lib/generated-client/models/play-method';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PlaybackManagerEvent } from 'apps/legacy/features/playback/constants/playbackManagerEvent';
import { PlayerEvent } from 'apps/legacy/features/playback/constants/playerEvent';
import { EventType } from 'constants/eventType';
import Events from 'utils/events';
import { observeStalls } from './stallObserver';

function setup() {
    const player = { isLocalPlayer: true };
    const manager = {
        currentTime: vi.fn(() => 0),
        paused: vi.fn(() => false),
        playMethod: vi.fn((): PlayMethod => 'DirectPlay')
    };
    const dispose = observeStalls(manager);

    function start(source = player, mediaType = 'Video') {
        Events.trigger(manager, PlaybackManagerEvent.PlaybackStart, [ source, {
            NowPlayingItem: { MediaType: mediaType },
            PlayState: { PlayMethod: manager.playMethod() }
        } ]);
    }

    function osd(open: boolean) {
        Events.trigger(document, EventType.SHOW_VIDEO_OSD, [ open ]);
    }

    function advance(position: number) {
        manager.currentTime.mockReturnValue(position);
        Events.trigger(player, PlayerEvent.TimeUpdate);
    }

    return { player, manager, dispose, start, osd, advance };
}

const label = () => document.body.querySelector('[role="status"]');

describe('F5-S2 (d) op de bestaande eventbus', () => {
    let probe: ReturnType<typeof setup>;

    beforeEach(() => {
        vi.useFakeTimers();
        probe = setup();
    });

    afterEach(() => {
        probe.dispose();
        vi.useRealTimers();
    });

    it('toont bij stilstand precies na acht seconden één label en verwijdert het bij voortgang', () => {
        probe.osd(true);
        probe.start();
        vi.advanceTimersByTime(7999);
        expect(label()).toBeNull();
        // Ook een timeupdate met dezelfde positie kan tijdens een stall blijven komen.
        probe.advance(0);
        vi.advanceTimersByTime(1);
        expect(label()?.textContent).toBe('Direct Play onderbroken');
        expect(probe.manager.currentTime).toHaveBeenCalledWith(probe.player);

        probe.osd(true);
        expect(document.body.querySelectorAll('.jl-stall-label')).toHaveLength(1);
        probe.advance(250);
        expect(label()).toBeNull();
    });

    it('meet ook met gesloten OSD en volgt het tonen en verbergen zonder de meting te herstarten', () => {
        probe.start();
        vi.advanceTimersByTime(8000);
        expect(label()).toBeNull();
        probe.osd(true);
        expect(label()).not.toBeNull();
        probe.osd(false);
        expect(label()).toBeNull();
        probe.osd(true);
        expect(label()).not.toBeNull();
    });

    it('laat een gewone pauze ongemoeid en meet vanaf hervatten opnieuw acht seconden', () => {
        probe.start();
        probe.osd(true);
        vi.advanceTimersByTime(7000);
        probe.manager.paused.mockReturnValue(true);
        Events.trigger(probe.player, PlayerEvent.Pause);
        vi.advanceTimersByTime(16000);
        expect(label()).toBeNull();
        probe.manager.paused.mockReturnValue(false);
        Events.trigger(probe.player, PlayerEvent.Unpause);
        vi.advanceTimersByTime(7999);
        expect(label()).toBeNull();
        vi.advanceTimersByTime(1);
        expect(label()).not.toBeNull();
        probe.manager.paused.mockReturnValue(true);
        Events.trigger(probe.player, PlayerEvent.Pause);
        expect(label()).toBeNull();
    });

    it('leest op de meetgrens de echte positie en pauzestand ook zonder speler-event', () => {
        probe.start();
        probe.osd(true);
        probe.manager.currentTime.mockReturnValue(5000);
        vi.advanceTimersByTime(8000);
        expect(label()).toBeNull();
        probe.manager.paused.mockReturnValue(true);
        vi.advanceTimersByTime(8000);
        expect(label()).toBeNull();
    });

    it('begint na elke gewijzigde positie, ook bij terugspoelen, met een volle meetperiode', () => {
        probe.start();
        probe.osd(true);
        for (const position of [ 7000, 14000, 2000 ]) {
            vi.advanceTimersByTime(7000);
            probe.advance(position);
            expect(label()).toBeNull();
        }
        vi.advanceTimersByTime(7999);
        expect(label()).toBeNull();
        vi.advanceTimersByTime(1);
        expect(label()).not.toBeNull();
    });

    it('start alleen voor lokaal afgespeelde Direct Play-video en stopt met meten bij terugval', () => {
        probe.osd(true);
        // Een open OSD alleen is ook geen afspeelstart.
        vi.advanceTimersByTime(8000);
        expect(label()).toBeNull();
        probe.start({ isLocalPlayer: false });
        vi.advanceTimersByTime(8000);
        expect(label()).toBeNull();
        probe.start(probe.player, 'Audio');
        vi.advanceTimersByTime(8000);
        expect(label()).toBeNull();

        probe.manager.playMethod.mockReturnValue('DirectStream');
        probe.start();
        expect(vi.getTimerCount()).toBe(0);
        probe.manager.playMethod.mockReturnValue('DirectPlay');
        probe.start();
        vi.advanceTimersByTime(7900);
        probe.manager.playMethod.mockReturnValue('Transcode');
        vi.advanceTimersByTime(100);
        expect(label()).toBeNull();
    });

    it('beschouwt een ontbrekende positie pas vanaf de eerste geldige meting als meetbaar', () => {
        probe.manager.currentTime.mockReturnValue(NaN);
        probe.start();
        probe.osd(true);
        vi.advanceTimersByTime(16000);
        expect(label()).toBeNull();
        probe.advance(0);
        vi.advanceTimersByTime(8000);
        expect(label()).not.toBeNull();
    });

    it('verwijdert de oude timer en negeert een late stop en voortgang van de vorige speler', () => {
        probe.start();
        probe.osd(true);
        vi.advanceTimersByTime(7000);
        const next = { isLocalPlayer: true };
        Events.trigger(probe.manager, PlaybackManagerEvent.PlayerChange, [ next ]);
        vi.advanceTimersByTime(1000);
        expect(label()).toBeNull();

        probe.start(next);
        vi.advanceTimersByTime(7000);
        Events.trigger(probe.manager, PlaybackManagerEvent.PlaybackStop, [ { player: probe.player } ]);
        Events.trigger(probe.player, PlayerEvent.Pause);
        vi.advanceTimersByTime(1000);
        // Het zichtbare OSD van de vorige speler hoort niet bij deze sessie.
        expect(label()).toBeNull();
        probe.osd(true);
        expect(label()).not.toBeNull();
        Events.trigger(probe.manager, PlaybackManagerEvent.PlaybackStop, [ { player: next } ]);
        expect(label()).toBeNull();
        Events.trigger(next, PlayerEvent.TimeUpdate);
        expect(vi.getTimerCount()).toBe(0);
    });

    it.each([
        [ 'spelerfout', PlayerEvent.Error ],
        [ 'afspeelfout', PlaybackManagerEvent.PlaybackError ],
        [ 'annuleren', PlaybackManagerEvent.PlaybackCancelled ]
    ])('ruimt de meting bij %s op', (_reason, event) => {
        probe.start();
        probe.osd(true);
        vi.advanceTimersByTime(8000);
        expect(label()).not.toBeNull();
        Events.trigger(event === PlayerEvent.Error ? probe.player : probe.manager, event);
        expect(label()).toBeNull();
        Events.trigger(probe.player, PlayerEvent.Unpause);
        expect(vi.getTimerCount()).toBe(0);
    });

    it('verwijdert bij afmelden het label, de timer en de abonnementen', () => {
        probe.start();
        probe.osd(true);
        vi.advanceTimersByTime(8000);
        expect(label()).not.toBeNull();
        probe.dispose();
        expect(label()).toBeNull();
        probe.start();
        probe.osd(true);
        Events.trigger(probe.player, PlayerEvent.TimeUpdate);
        expect(vi.getTimerCount()).toBe(0);
        vi.advanceTimersByTime(8000);
        expect(label()).toBeNull();
    });
});
