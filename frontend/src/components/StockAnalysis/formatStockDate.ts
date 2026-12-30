export function formatStockDate(day: string, locale: string | undefined) {
    return new Intl.DateTimeFormat(locale, {dateStyle: 'medium', timeZone: 'UTC'}).format(new Date(day));
}

export function stockDateWithWeekday(locale?: string) {
    return new Intl.DateTimeFormat(locale, {
        year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', timeZone: 'UTC',
    });
}
