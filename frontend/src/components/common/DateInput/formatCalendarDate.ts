interface CalendarDateOptions {
    long?: boolean;
    showWeekday?: boolean;
}

export function calendarDateParts(timestamp: number, locale: string, {long, showWeekday}: CalendarDateOptions = {}) {
    if (!Number.isFinite(timestamp)) return {date: '—'};
    const date = new Intl.DateTimeFormat(locale, long
        ? {dateStyle: 'long', timeZone: 'UTC'}
        : {year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'UTC'},
    ).format(timestamp);
    if (!showWeekday) return {date};
    const weekday = new Intl.DateTimeFormat(locale, {weekday: 'short', timeZone: 'UTC'}).format(timestamp);
    const day = new Date(timestamp).getUTCDay();
    const color = weekdayColor(day, locale);
    return {date, weekday: `(${weekday})`, color};
}

export function formatCalendarDate(timestamp: number, locale: string, options?: CalendarDateOptions) {
    const {date, weekday} = calendarDateParts(timestamp, locale, options);
    return weekday ? `${date} ${weekday}` : date;
}

export function weekdayColor(day: number, locale: string) {
    if (day === 0) return 'var(--danger)';
    if (day !== 6) return undefined;
    return /^(ko|ja)(-|$)/i.test(locale) ? 'var(--info)' : 'var(--muted)';
}
