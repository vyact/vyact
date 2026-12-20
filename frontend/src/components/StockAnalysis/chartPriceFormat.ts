import type {PriceFormatCustom} from 'lightweight-charts';

function priceNumberFormat(locale: string | undefined, precision: number) {
    return new Intl.NumberFormat(locale, {
        useGrouping: true, minimumFractionDigits: precision, maximumFractionDigits: precision,
    });
}

export function chartPriceFormat(locale: string | undefined, precision = 2): PriceFormatCustom {
    const number = priceNumberFormat(locale, precision);
    return {type: 'custom', minMove: 10 ** -precision, formatter: value => number.format(value)};
}

export function crosshairPriceFormatter(locale: string | undefined, precision: number) {
    const formatter = priceNumberFormat(locale, precision).format;
    const percentage = new Intl.NumberFormat(locale, {
        style: 'percent', signDisplay: 'exceptZero', minimumFractionDigits: 2, maximumFractionDigits: 2,
    });
    const scale = 10 ** precision;
    return (price: number, close: number | undefined) => {
        if (!close || close < 0 || !Number.isFinite(close)) return {price: formatter(price)};
        const rounded = Math.round(price * scale) / scale;
        return {price: formatter(rounded), change: percentage.format((rounded - close) / close)};
    };
}
