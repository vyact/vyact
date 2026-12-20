import type {UTCTimestamp} from 'lightweight-charts';
import {expect, it} from 'vitest';
import {chartLocalization} from './chartLocalization';

it.each([
    ['ko', '2026-12-18 (금)'],
    ['en', '12/18/2026 (Fri)'],
    ['es', '18/12/2026 (vie)'],
    ['fr', '18/12/2026 (ven.)'],
    ['zh', '2026/12/18 (周五)'],
    ['ja', '2026/12/18 (金)'],
    ['th', '18/12/2569 (ศุกร์)'],
    ['vi', '18/12/2026 (Thứ 6)'],
])('formats the chart date and weekday in %s', (locale, expected) => {
    const {timeFormatter} = chartLocalization(locale);
    const day = '2026-12-18';
    expect(timeFormatter(day)).toBe(expected);
    expect(timeFormatter({year: 2026, month: 12, day: 18})).toBe(expected);
    expect(timeFormatter(Date.parse(day) / 1000 as UTCTimestamp)).toBe(expected);
});
