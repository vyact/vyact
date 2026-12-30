import {expect, it} from 'vitest';
import {monthlyTrend} from './MonthlyTrend';

it('uses the baseline December only for January returns', () => {
    const {years, data} = monthlyTrend([
        {day: '2016-12-29', close: 100, avgPbr: 0.9},
        {day: '2017-01-31', close: 110, pbr: 1.02, avgPbr: 1.1},
    ]);
    expect(years).toEqual(['2017']);
    expect(data.prices).toEqual([{month: '2017-01', close: 110, changePercent: 10, pbr: 1.02}]);
    expect(data.annualPbr).toEqual({'2017': {avgPbr: 1.1}});
    expect(data.upFrequency.monthly['01']?.up).toBe(1);
});

it('keeps an initial partial year with multiple months', () => {
    expect(monthlyTrend([{day: '2020-11-30', close: 10}, {day: '2020-12-30', close: 12}]).years).toEqual(['2020']);
});

it('keeps the first sector close even when the sector began in December', () => {
    const {data} = monthlyTrend([{day: '2025-12-30', close: 1000}, {day: '2026-01-30', close: 1050}], false);
    expect(data.prices.map(row => row.changePercent)).toEqual([null, 5]);
});
