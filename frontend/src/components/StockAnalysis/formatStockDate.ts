export function formatStockDate(day: string, locale: string | undefined) {
    return new Intl.DateTimeFormat(locale, {dateStyle: 'medium', timeZone: 'UTC'}).format(new Date(day));
}
