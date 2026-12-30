import KoreaMarketSummary from './KoreaMarketSummary';
import {useEffect} from 'react';
import {ArrowUpRight, Clock3} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {type StockSymbol, type StockMarket, type MarketIndex, type KoreaSummary} from '../../services/stockAnalysis';
import {INDEX_DRAG_TYPE} from './pinnedIndexPreferences';
import StockSparkline from './StockSparkline';

import {MARKET_INDEX_LABELS, INDEX_FUTURE_LABELS, CASH_INDEX_CHART_LABELS} from './marketIndexLabels';

const INDEX_CHART_DAYS = 60;

export default function MarketIndexSummary({market, indices, koreaSummary, onOpen, onOpeningChange}: {indices: MarketIndex[]; koreaSummary?: KoreaSummary; onOpeningChange?: (opening: number | undefined) => void; market: StockMarket; onOpen: (item: StockSymbol) => void}) {
    const labels = MARKET_INDEX_LABELS[market];
    const {t, i18n} = useTranslation('main');
    const nextOpening = indices.find(index => index.nextRegularOpen != null)?.nextRegularOpen;
    useEffect(() => {onOpeningChange?.(nextOpening);}, [nextOpening, onOpeningChange]);
    const price = new Intl.NumberFormat(i18n.resolvedLanguage, {minimumFractionDigits: 2, maximumFractionDigits: 2});
    const signed = new Intl.NumberFormat(i18n.resolvedLanguage, {minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'exceptZero'});
    return <div className="stock-market-indices stock-market-colors" data-market={market} aria-label={t('stockAnalysis.marketIndices')}>
        {labels.map(({symbol, key}) => {
            const index = indices.find(item => (item.indexSymbol ?? item.symbol) === symbol);
            const displaySymbol = index?.symbol ?? symbol;
            const displayKey = INDEX_FUTURE_LABELS[displaySymbol] ?? key;
            const cashRate = index?.indexChangePercent;
            const cashPercent = cashRate == null ? null : `${signed.format(cashRate)}%`;
            const direction = !index?.change ? 'flat' : index.change > 0 ? 'up' : 'down';
            const closes = index?.closes?.slice(-INDEX_CHART_DAYS);
            const chartPeriod = closes && closes.length >= 2
                ? t('stockAnalysis.indexChartPeriod', {count: closes.length})
                : undefined;
            return <div className="stock-market-index-card" key={symbol} draggable
                onDragStart={event => {
                    event.dataTransfer.effectAllowed = 'copyMove';
                    event.dataTransfer.setData(INDEX_DRAG_TYPE, JSON.stringify({market, symbol}));
                }}>
                <button type="button" className="stock-market-index" data-direction={direction}
                onClick={() => onOpen({symbol: displaySymbol, name: t(`stockAnalysis.${displayKey}`)})}>
                <span className="stock-market-index-values">
                    <strong className="stock-market-index-name">{t(`stockAnalysis.${displayKey}`)}
                        {index?.stale && <span title={t('stockAnalysis.globalIndicators.error')}>
                            <Clock3 size={13} aria-label={t('stockAnalysis.globalIndicators.error')}/>
                        </span>}
                    </strong>
                    <span className="stock-market-index-quote">
                        <span className="stock-market-index-price">{index?.price == null ? '—' : price.format(index.price)}</span>
                        <span className="stock-market-index-change">
                            {index?.change == null ? '—' : signed.format(index.change)}
                            <strong>{index?.changePercent == null ? '—' : `${signed.format(index.changePercent)}%`}</strong>
                        </span>
                    </span>
                </span>
                <span className="stock-market-index-chart" title={chartPeriod} aria-label={chartPeriod}
                    role={chartPeriod ? 'img' : undefined}>
                    <StockSparkline closes={closes} change={index?.change}/>
                </span>
                </button>
                {INDEX_FUTURE_LABELS[displaySymbol] && <button type="button" className="stock-market-index-cash"
                    aria-label={[t('stockAnalysis.openIndexChart', {name: t(`stockAnalysis.${key}`)}), cashPercent].filter(Boolean).join(' ')}
                    onClick={() => onOpen({symbol, name: t(`stockAnalysis.${key}`)})}>
                    {t(`stockAnalysis.${CASH_INDEX_CHART_LABELS[symbol]}`)}
                    {cashRate != null && <strong data-direction={cashRate > 0 ? 'up' : cashRate < 0 ? 'down' : 'flat'}>
                        {cashPercent}
                    </strong>}
                    <ArrowUpRight size={10} aria-hidden="true"/>
                </button>}
            </div>;
        })}
        {koreaSummary && <KoreaMarketSummary summary={koreaSummary}/>}
    </div>;
}
