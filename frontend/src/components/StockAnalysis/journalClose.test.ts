import {expect, it} from 'vitest';
import {lastClosedDay, quoteClose} from './journalClose';

it('excludes an unfinished daily candle and handles the local date rollover', () => {
    expect(lastClosedDay('KR', new Date('2026-12-01T06:29:00Z'))).toBe('2026-11-30');
    expect(lastClosedDay('KR', new Date('2026-12-01T06:30:00Z'))).toBe('2026-12-01');
    expect(lastClosedDay('US', new Date('2026-07-01T20:00:00Z'))).toBe('2026-07-01');
});

it('uses the regular close, never the premarket or intraday price', () => {
    const quote = {date: '2026-12-01', price: 105, change: 5, session: 'premarket' as const};
    expect(quoteClose(quote, quote.date)).toBeUndefined();
    expect(quoteClose({...quote, regularPrice: 100}, quote.date)).toEqual({day: quote.date, close: 100});
    expect(quoteClose({...quote, session: 'regular'}, '2026-11-30')).toBeUndefined();
});
