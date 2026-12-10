/**
 * Jelly Leon: verdeler van haak `itemdetails.reload` (JLW-0007, H-ITEMDETAILS). Eén upstream-aanroep, meerdere
 * fork-afnemers zonder tweede patch: het kwaliteitslabel (W4, S-G3-25) en de ingang "Ondertitels (Jelly Leon)"
 * (W2, S-P5-120). Elke afnemer heeft een eigen foutgrens: een fout in de ene laat de andere en de upstream-pagina werken.
 */
import { jlHookErrorKind, logJlHookProblem, type JlHookContext } from './index';

const CONSUMERS: readonly (readonly [string, () => Promise<{ default?: unknown }>])[] = [
    [ 'kwaliteitslabel', () => import('../quality/itemLabel') ],
    [ 'ondertitels', () => import('../subtitles/entry') ]
];

async function run(name: string, load: () => Promise<{ default?: unknown }>, ctx: JlHookContext): Promise<void> {
    try {
        const handler = (await load()).default;
        if (typeof handler === 'function') await (handler as (c: JlHookContext) => unknown)(ctx);
    } catch (error) {
        logJlHookProblem(`itemdetails.reload/${name}`, `afnemer gaf een fout (${jlHookErrorKind(error)})`);
    }
}

/** Roept alle afnemers tegelijk aan; wijst nooit af. */
export default async function itemDetailsReload(ctx: JlHookContext): Promise<void> {
    await Promise.all(CONSUMERS.map(([ name, load ]) => run(name, load, ctx)));
}
