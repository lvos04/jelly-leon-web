import { PlaybackManagerEvent } from 'apps/legacy/features/playback/constants/playbackManagerEvent';
import { PlayerEvent } from 'apps/legacy/features/playback/constants/playerEvent';
import type { PlaybackManager } from 'components/playback/playbackmanager';
import { EventType } from 'constants/eventType';
import type { PlaybackStopInfo, PlayerState } from 'types/playbackStopInfo';
import type { PlayerPlugin } from 'types/plugin';
import Events, { type Event } from 'utils/events';
import './stallObserver.scss';

const STALL_MS = 8000;

/** F5-S2 (d). De proef luistert vanaf playbackstart en bedient de speler zelf nooit. */
export function observeStalls(manager: Pick<PlaybackManager, 'currentTime' | 'paused' | 'playMethod'>) {
    const label = document.createElement('div');
    label.className = 'jl-stall-label';
    label.setAttribute('role', 'status');
    label.textContent = 'Direct Play onderbroken';

    let player: PlayerPlugin | undefined;
    let lastPosition: number | undefined;
    let timeout: number | undefined;
    let stalled = false;
    let osdOpen = false;

    function renderLabel() {
        if (stalled && osdOpen) {
            if (!label.isConnected) document.body.appendChild(label);
        } else {
            label.remove();
        }
    }

    function resetMeasurement() {
        window.clearTimeout(timeout);
        lastPosition = undefined;
        stalled = false;
        renderLabel();
    }

    function sample(atDeadline: boolean) {
        if (!player || manager.paused(player) || manager.playMethod(player) !== 'DirectPlay') {
            resetMeasurement();
            return;
        }
        const position = manager.currentTime(player);
        if (!Number.isFinite(position)) {
            resetMeasurement();
        } else if (position !== lastPosition) {
            resetMeasurement();
            lastPosition = position;
            timeout = window.setTimeout(() => sample(true), STALL_MS);
        } else if (atDeadline) {
            stalled = true;
            renderLabel();
        }
    }

    function onProgress() {
        sample(false);
    }

    function closeSession() {
        if (player) {
            Events.off(player, PlayerEvent.TimeUpdate, onProgress);
            Events.off(player, PlayerEvent.Pause, resetMeasurement);
            Events.off(player, PlayerEvent.Unpause, onProgress);
            Events.off(player, PlayerEvent.Error, endPlayback);
            player = undefined;
        }
        resetMeasurement();
    }

    function endPlayback() {
        osdOpen = false;
        closeSession();
    }

    function onStart(_event: Event, source: PlayerPlugin, state: PlayerState) {
        closeSession();
        if (!source.isLocalPlayer || state.NowPlayingItem?.MediaType !== 'Video' || state.PlayState.PlayMethod !== 'DirectPlay') {
            return;
        }
        player = source;
        Events.on(player, PlayerEvent.TimeUpdate, onProgress);
        Events.on(player, PlayerEvent.Pause, resetMeasurement);
        Events.on(player, PlayerEvent.Unpause, onProgress);
        Events.on(player, PlayerEvent.Error, endPlayback);
        onProgress();
    }

    function onStop(_event: Event, info: PlaybackStopInfo) {
        if (player && info.player === player) endPlayback();
    }

    function onPlayerChange(_event: Event, next: PlayerPlugin | null) {
        if (player && player !== next) endPlayback();
    }

    function onOsd(_event: Event, open: boolean) {
        osdOpen = open;
        if (open && player) onProgress();
        renderLabel();
    }

    Events.on(manager, PlaybackManagerEvent.PlaybackStart, onStart);
    Events.on(manager, PlaybackManagerEvent.PlaybackStop, onStop);
    Events.on(manager, PlaybackManagerEvent.PlaybackError, endPlayback);
    Events.on(manager, PlaybackManagerEvent.PlaybackCancelled, endPlayback);
    Events.on(manager, PlaybackManagerEvent.PlayerChange, onPlayerChange);
    Events.on(document, EventType.SHOW_VIDEO_OSD, onOsd);

    return () => {
        closeSession();
        Events.off(manager, PlaybackManagerEvent.PlaybackStart, onStart);
        Events.off(manager, PlaybackManagerEvent.PlaybackStop, onStop);
        Events.off(manager, PlaybackManagerEvent.PlaybackError, endPlayback);
        Events.off(manager, PlaybackManagerEvent.PlaybackCancelled, endPlayback);
        Events.off(manager, PlaybackManagerEvent.PlayerChange, onPlayerChange);
        Events.off(document, EventType.SHOW_VIDEO_OSD, onOsd);
    };
}
