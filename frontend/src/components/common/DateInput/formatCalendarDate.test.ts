import {expect, it} from 'vitest';
import {calendarDateParts, formatCalendarDate} from './formatCalendarDate';

it('shows short weekdays for travel inputs and the calculated arrival', () => {
    const format = (day: string, long = false) =>
        formatCalendarDate(Date.parse(day), 'ko-KR', {long, showWeekday: true});
    expect(format('2027-01-01')).toBe('2027. 01. 01. (금)');
    expect(format('2027-01-05')).toBe('2027. 01. 05. (화)');
    expect(format('2027-01-03', true)).toBe('2027년 1월 3일 (일)');
    expect(format('')).toBe('—');
});

it('keeps the weekday optional', () => {
    expect(formatCalendarDate(Date.parse('2027-01-01'), 'ko-KR')).toBe('2027. 01. 01.');
});

it.each(['ko-KR', 'ja-JP', 'en', 'es', 'fr', 'zh', 'th', 'vi'])('colors only weekend labels in %s', locale => {
    const parts = (date: string) => calendarDateParts(Date.parse(date), locale, {showWeekday: true});
    expect(parts('2027-01-01').color).toBeUndefined();
    expect(parts('2027-01-02').color).toBe(['ko-KR', 'ja-JP'].includes(locale) ? 'var(--info)' : 'var(--muted)');
    expect(parts('2027-01-03').color).toBe('var(--danger)');
});
