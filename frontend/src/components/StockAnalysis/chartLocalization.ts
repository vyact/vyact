import type {Time} from 'lightweight-charts';
import {chartDay} from './chartRuler';

export function chartDateFormatter(locale?: string) {
    const date = new Intl.DateTimeFormat(locale, {
        year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'UTC',
    });
    const korean = date.resolvedOptions().locale.split('-')[0] === 'ko';
    const weekday = new Intl.DateTimeFormat(locale, {weekday: 'short', timeZone: 'UTC'});
    return (time: Time) => {
        const timestamp = typeof time === 'number' ? time * 1000 : Date.parse(chartDay(time)!);
        const day = korean ? new Date(timestamp).toISOString().slice(0, 10) : date.format(timestamp);
        return `${day} (${weekday.format(timestamp)})`;
    };
}

export function chartLocalization(locale?: string) {
    return {locale, timeFormatter: chartDateFormatter(locale)};
}
