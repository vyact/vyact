import {chartDateFormatter} from './chartLocalization';
import MovingAverageValues, {type AverageLine} from './MovingAverageValues';
import {useTranslation} from 'react-i18next';
import type {DailyPrice, StockMarket} from '../../services/stockAnalysis';
import {chartActivityFormatter} from './chartActivityFormat';

export type QuoteDisplayMode = 'header' | 'tooltip';

export function quoteChange(value: number | null, previous: number | null | undefined): number | null {
    return value == null || previous == null || previous <= 0 ? null : (value / previous - 1) * 100;
}

export function ChartQuoteChange({rate}: {rate: number | null}) {
    const {i18n} = useTranslation('main');
    if (rate == null) return null;
    const percent = new Intl.NumberFormat(i18n.resolvedLanguage, {minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'exceptZero'});
    return <span className="stock-quote-change" data-direction={rate === 0 ? 'flat' : rate > 0 ? 'up' : 'down'}>({percent.format(rate)}%)</span>;
}

export default function ChartQuoteDetails({closeOnly, quote, previous, lines, quoteIndex, market, colorMarket = market, detailed = false, showActivity = true}: {
    closeOnly?: boolean; lines: AverageLine[]; quoteIndex: number;
    quote: DailyPrice; previous?: DailyPrice; market: StockMarket; colorMarket?: StockMarket; detailed?: boolean; showActivity?: boolean;
}) {
    const {t, i18n} = useTranslation('main');
    const formatDay = chartDateFormatter(i18n.resolvedLanguage);
    const number = new Intl.NumberFormat(i18n.resolvedLanguage, {maximumFractionDigits: market === 'KR' && !closeOnly ? 0 : 2});
    const activityNumber = chartActivityFormatter(market);
    return <dl className={`stock-price-chart-quote${detailed ? ' stock-price-chart-quote-detailed' : ''}`} data-market={colorMarket}>
        {!detailed && <div><dt>{t('stockAnalysis.day')}</dt><dd>{formatDay(quote.day)}</dd></div>}
        {(['open', 'high', 'low', 'close'] as const).filter(key => (!closeOnly && !quote.quoteOnly) || key === 'close').map(key => <div key={key}>
            <dt>{t(quote.quoteOnly ? 'stockAnalysis.profile.current' : `stockAnalysis.${key}`)}</dt><dd>{number.format(quote[key])}
                {(detailed || key === 'close') && <ChartQuoteChange rate={quoteChange(quote[key], previous?.close)}/>}
            </dd>
        </div>)}
        {showActivity && quote.volume != null && quote.tradingValue == null && <div><dt>{t('stockAnalysis.volume')}</dt><dd>
            {activityNumber.format(quote.volume)}
            <ChartQuoteChange rate={quoteChange(quote.volume, previous?.volume)}/>
        </dd></div>}
        {showActivity && quote.tradingValue != null && <div><dt>{t('stockAnalysis.history.tradingValue')}</dt><dd>
            {activityNumber.format(quote.tradingValue)}
            <ChartQuoteChange rate={quoteChange(quote.tradingValue, previous?.tradingValue)}/>
        </dd></div>}
        <MovingAverageValues lines={lines} index={quoteIndex} renderValue={value => <>
            {number.format(value)}
            <ChartQuoteChange rate={quoteChange(value, quote.close)}/>
        </>}/>
    </dl>;
}
