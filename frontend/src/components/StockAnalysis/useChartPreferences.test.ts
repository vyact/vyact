import {afterEach, expect, it, vi} from 'vitest';
import {normalizeChartPreferences} from './useChartPreferences';

afterEach(() => vi.unstubAllGlobals());

it('migrates old chart settings while keeping credit frequencies separate', () => {
    const values = new Map([
        ['ma-enabled', 'true'], ['ma-periods', '[7,30]'], ['quote-mode', 'header'],
        ['bank-credit-ma:week', '[]'], ['bank-credit-ma:quarter', '[{"period":4,"color":"#112233"}]'],
    ]);
    vi.stubGlobal('localStorage', {getItem: (key: string) => values.get(key.replace('vyact:stock-analysis:', ''))});
    const migrated = normalizeChartPreferences(null);
    expect(migrated.quoteMode).toBe('header');
    expect(migrated.stock.enabled).toBe(true);
    expect(migrated.stock.averages.map(item => item.period)).toEqual([7, 30]);
    expect(migrated.week.averages).toEqual([]);
    expect(migrated.quarter.averages).toEqual([{period: 4, color: '#112233'}]);
    const remote = {...migrated, quoteMode: 'tooltip', stock: {enabled: false, averages: []}};
    expect(normalizeChartPreferences(remote)).toEqual(remote);
});
