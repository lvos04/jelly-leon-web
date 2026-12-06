/**
 * Jelly Leon: stall-detectie op het `<video>`-element (B03-065, bouwplan B03 §F5.6.2 "stall-detectie → upstream-terugval").
 *
 * Werkt op de gewone media-events van het element, dus ook vóór `playbackstart` (een start die in `play()` blijft
 * hangen) en zonder haak in de videoroute (ADR-0013 voorwaarde 1). Telt alleen tijd waarin het element wil spelen:
 * een pauze van de gebruiker, spoelen (`seeking`) en het einde zetten de meting stil; hervatten, `seeked` en elke
 * voortgang geven opnieuw {@link STALL_MS}. Bedient de speler nooit zelf; wat er bij een stall gebeurt, beslist de
 * aanroeper (`onStall`).
 */

export const STALL_MS = 8000;

export interface StallInfo {
    /** `start`: nog geen beeld sinds deze bron geladen werd; `playback`: het beeld liep en bleef daarna staan. */
    phase: 'start' | 'playback';
    /** Hoe lang het element wilde spelen zonder voortgang (ms). */
    stallMs: number;
    /** Tijd van het laden van de bron tot het eerste beeld (ms), als dat er was. */
    firstFrameMs?: number;
}

export interface StallWatch {
    /** Nieuwe bron geladen (`loadstart`, ook na een terugval): meting opnieuw vanaf "start". */
    restart: () => void;
    /** Pauze die de plugin zelf veroorzaakt: telt niet als pauze van de gebruiker en zet niets stil. */
    expectOwnPause: () => void;
    /** Tijd van laden tot het eerste beeld van de huidige bron, of `undefined`. */
    firstFrameMs: () => number | undefined;
    stop: () => void;
}

const EVENTS = [ 'timeupdate', 'playing', 'play', 'pause', 'seeking', 'seeked', 'ended', 'emptied' ] as const;

/** Bewaakt `elem`; `onStall` komt hooguit één keer per bron (tot de volgende `restart`). */
export function watchElement(
    elem: HTMLMediaElement,
    onStall: (info: StallInfo) => void,
    opts: { stallMs?: number, now?: () => number } = {}
): StallWatch {
    const stallMs = opts.stallMs ?? STALL_MS;
    const now = opts.now ?? (() => Date.now());
    let timer: ReturnType<typeof setTimeout> | undefined;
    let loadedAt = now();
    let armedAt = loadedAt;
    let lastPosition = elem.currentTime;
    let firstFrameAt: number | undefined;
    let reported = false;
    let ownPause = false;

    function disarm() {
        if (timer !== undefined) clearTimeout(timer);
        timer = undefined;
    }

    function arm() {
        disarm();
        if (reported) return;
        armedAt = now();
        lastPosition = elem.currentTime;
        timer = setTimeout(check, stallMs);
    }

    function check() {
        timer = undefined;
        if (reported || elem.paused || elem.seeking || elem.ended) return;
        if (elem.currentTime !== lastPosition) {
            arm();
            return;
        }
        reported = true;
        onStall({
            phase: firstFrameAt === undefined ? 'start' : 'playback',
            stallMs: now() - armedAt,
            firstFrameMs: firstFrameAt === undefined ? undefined : firstFrameAt - loadedAt
        });
    }

    function onProgress() {
        if (elem.currentTime === lastPosition || elem.seeking) return;
        if (firstFrameAt === undefined && elem.currentTime > 0) firstFrameAt = now();
        if (!elem.paused) arm();
    }

    function onEvent(event: Event) {
        switch (event.type) {
            case 'timeupdate':
                onProgress();
                break;
            case 'pause':
                if (ownPause) {
                    ownPause = false;
                } else {
                    disarm();
                }
                break;
            case 'play':
            case 'playing':
            case 'seeked':
                if (!elem.paused) arm();
                break;
            default: // seeking, ended, emptied
                disarm();
        }
    }

    for (const type of EVENTS) elem.addEventListener(type, onEvent);
    if (!elem.paused) arm();

    return {
        restart() {
            loadedAt = now();
            firstFrameAt = undefined;
            reported = false;
            ownPause = false;
            if (elem.paused) {
                disarm();
            } else {
                arm();
            }
        },
        expectOwnPause() {
            ownPause = true;
        },
        firstFrameMs: () => (firstFrameAt === undefined ? undefined : firstFrameAt - loadedAt),
        stop() {
            disarm();
            for (const type of EVENTS) elem.removeEventListener(type, onEvent);
        }
    };
}
