import {expect, it} from 'vitest';
import {historyClose, lastClosedDay, quoteClose} from './journalClose';

it('excludes an unfinished daily candle and handles the local date rollover', () => {
    expect(lastClosedDay('KR', new Date('2026-12-01T06:29:00Z'))).toBe('2026-11-30');
    expect(lastClosedDay('KR', new Date('2026-12-01T06:30:00Z'))).toBe('2026-12-01');
    expect(lastClosedDay('US', new Date('2026-07-01T20:00:00Z'))).toBe('2026-07-01');
});

it('uses the regular close, never the premarket or intraday price', () => {
    const quote = {date: '2026-12-01', price: 105, change: 5, session: 'premarket' as const};
    expect(quoteClose(quote, quote.date)).toBeUndefined();
    expect(quoteClose({...quote, regularPrice: 100, regularChange: -2}, quote.date)).toEqual({day: quote.date, close: 100, change: -2});
    expect(quoteClose({...quote, session: 'regular'}, '2026-11-30')).toBeUndefined();
});

it('compares the last two completed sessions across weekends, ignoring the live candle', () => {
    const rows = [{day: '2026-12-07', close: 90}, {day: '2026-12-08', close: 120}, {day: '2026-12-04', close: 100}];
    expect(historyClose(rows, '2026-12-07')?.change).toBeCloseTo(-10);
    expect(historyClose(rows, '2026-12-04')?.change).toBeNull();
});
