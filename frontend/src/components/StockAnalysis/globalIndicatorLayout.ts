import {GLOBAL_INDICATOR_SYMBOLS} from '../../utils/stockSymbols';

export const GLOBAL_CARDS = GLOBAL_INDICATOR_SYMBOLS;
export type GlobalCard = typeof GLOBAL_CARDS[number];
export type CardLayout = {id: GlobalCard; hidden: boolean};

const DEFAULT_VISIBLE_CARDS = new Set<GlobalCard>(['ACWI', '^VIX', 'HYG', 'DX-Y.NYB', '^TNX']);

export const GLOBAL_INDICATOR_LAYOUT_KEY = 'vyact:stock-analysis:global-indicators-layout';

export function normalizeGlobalIndicatorLayout(value: unknown): CardLayout[] {
    const defaults = GLOBAL_CARDS.map(id => ({id, hidden: !DEFAULT_VISIBLE_CARDS.has(id)}));
    if (!Array.isArray(value)) return defaults;
    const remaining = new Set<GlobalCard>(GLOBAL_CARDS);
    const layout: CardLayout[] = [];
    for (const entry of value) {
        if (entry && remaining.delete(entry.id)) layout.push({id: entry.id, hidden: entry.hidden === true});
    }
    return [...layout, ...defaults.filter(({id}) => remaining.has(id))];
}
