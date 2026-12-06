import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { STALL_MS, watchElement } from 'plugins/jellyLeon/playback/stall';

/** Nagebootst media-element: echte events, zelf te zetten positie en toestand. */
function fakeVideo() {
    const target = new EventTarget() as EventTarget & { currentTime: number, paused: boolean, seeking: boolean, ended: boolean };
    Object.assign(target, { currentTime: 0, paused: true, seeking: false, ended: false });
    const fire = (type: string) => target.dispatchEvent(new Event(type));
    return {
        elem: target,
        fire,
        play() {
            target.paused = false;
            fire('play');
        },
        advance(to: number) {
            target.currentTime = to;
            fire('timeupdate');
        },
        pause() {
            target.paused = true;
            fire('pause');
        },
        seek(to: number) {
            target.seeking = true;
            fire('seeking');
            target.currentTime = to;
            fire('timeupdate');
            return () => {
                target.seeking = false;
                fire('seeked');
            };
        }
    };
}

beforeEach(() => {
    vi.useFakeTimers();
});

afterEach(() => {
    vi.useRealTimers();
});

describe('stall-detectie (nepklok)', () => {
    it('should report a start stall after exactly 8 s without a first frame', () => {
        const v = fakeVideo();
        const onStall = vi.fn();
        watchElement(v.elem as unknown as HTMLMediaElement, onStall, { now: () => Date.now() });
        v.play();

        vi.advanceTimersByTime(STALL_MS - 1);
        expect(onStall).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(onStall).toHaveBeenCalledTimes(1);
        expect(onStall.mock.calls[0][0]).toMatchObject({ phase: 'start', stallMs: STALL_MS, firstFrameMs: undefined });
    });

    it('should report a playback stall 8 s after the last progress, with the time to the first frame', () => {
        const v = fakeVideo();
        const onStall = vi.fn();
        watchElement(v.elem as unknown as HTMLMediaElement, onStall, { now: () => Date.now() });
        v.play();
        vi.advanceTimersByTime(1500);
        v.advance(0.5);
        for (let i = 1; i <= 5; i++) {
            vi.advanceTimersByTime(1000);
            v.advance(0.5 + i);
        }
        vi.advanceTimersByTime(STALL_MS - 1);
        expect(onStall).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(onStall).toHaveBeenCalledWith({ phase: 'playback', stallMs: STALL_MS, firstFrameMs: 1500 });
    });

    it('should report only once per source and again after a new source (restart)', () => {
        const v = fakeVideo();
        const onStall = vi.fn();
        const watch = watchElement(v.elem as unknown as HTMLMediaElement, onStall);
        v.play();
        vi.advanceTimersByTime(STALL_MS * 3);
        expect(onStall).toHaveBeenCalledTimes(1);
        watch.restart();
        vi.advanceTimersByTime(STALL_MS);
        expect(onStall).toHaveBeenCalledTimes(2);
    });

    it('(d) should never report while the user paused, however long', () => {
        const v = fakeVideo();
        const onStall = vi.fn();
        watchElement(v.elem as unknown as HTMLMediaElement, onStall);
        v.play();
        v.advance(1);
        vi.advanceTimersByTime(3000);
        v.pause();
        vi.advanceTimersByTime(STALL_MS * 10);
        expect(onStall).not.toHaveBeenCalled();
        // Hervatten geeft opnieuw 8 s.
        v.play();
        vi.advanceTimersByTime(STALL_MS - 1);
        v.advance(2);
        vi.advanceTimersByTime(STALL_MS - 1);
        expect(onStall).not.toHaveBeenCalled();
    });

    it('(d) should never report while the user seeks, and give a fresh 8 s after seeked', () => {
        const v = fakeVideo();
        const onStall = vi.fn();
        watchElement(v.elem as unknown as HTMLMediaElement, onStall);
        v.play();
        v.advance(1);
        vi.advanceTimersByTime(4000);
        const seeked = v.seek(600);
        vi.advanceTimersByTime(STALL_MS * 3);
        expect(onStall).not.toHaveBeenCalled();
        seeked();
        vi.advanceTimersByTime(STALL_MS - 1);
        v.advance(601);
        vi.advanceTimersByTime(STALL_MS - 1);
        expect(onStall).not.toHaveBeenCalled();
    });

    it('should not count its own pause as a user pause', () => {
        const v = fakeVideo();
        const onStall = vi.fn();
        const watch = watchElement(v.elem as unknown as HTMLMediaElement, onStall);
        v.play();
        watch.expectOwnPause();
        v.pause();
        v.play();
        vi.advanceTimersByTime(STALL_MS);
        expect(onStall).toHaveBeenCalledTimes(1);
    });

    it('should stop listening after stop()', () => {
        const v = fakeVideo();
        const onStall = vi.fn();
        const watch = watchElement(v.elem as unknown as HTMLMediaElement, onStall);
        v.play();
        watch.stop();
        v.play();
        vi.advanceTimersByTime(STALL_MS * 2);
        expect(onStall).not.toHaveBeenCalled();
    });
});
