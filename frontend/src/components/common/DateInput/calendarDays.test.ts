import {describe, expect, it} from 'vitest';
import {calendarDays, clampDate, localDay, monthKey} from './calendarDays';

describe('shared monthly calendar', () => {
    it('fills six Sunday-first weeks across the year boundary', () => {
        const days = calendarDays('2027-01');
        expect(days).toHaveLength(42);
        expect(days[0]).toBe('2026-12-27');
        expect(days[41]).toBe('2027-02-06');
        expect(monthKey(2027, -1)).toBe('2026-12');
        expect(monthKey(2027, 12)).toBe('2028-01');
    });

    it('keeps leap day and does not skip days around DST', () => {
        expect(calendarDays('2028-02')).toContain('2028-02-29');
        expect(calendarDays('2027-03').slice(14, 17)).toEqual(['2027-03-14', '2027-03-15', '2027-03-16']);
        expect(localDay(new Date(2027, 0, 1, 0, 1))).toBe('2027-01-01');
    });

    it('allows both endpoints and clamps out-of-range dates and months', () => {
        const limit = (day: string) => clampDate(day, '2027-01-02', '2027-01-12');
        expect(limit('2027-01-01')).toBe('2027-01-02');
        expect(limit('2027-01-12')).toBe('2027-01-12');
        expect(limit('2027-01-15')).toBe('2027-01-12');
        expect(clampDate('2026-12', '2027-01')).toBe('2027-01');
    });
});
