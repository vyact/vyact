import {useTranslation} from 'react-i18next';
import {Tooltip} from '../common/Tooltip/Tooltip';
import type {StockSymbol} from '../../services/stockAnalysis';

export default function StockExchangeBadge({exchange, full = false, showTooltip = !full}: {exchange: NonNullable<StockSymbol['exchange']>; full?: boolean; showTooltip?: boolean}) {
    const {t} = useTranslation('main');
    const kospi = exchange === 'KOSPI';
    const label = t(kospi ? 'stockAnalysis.indexKospi' : 'stockAnalysis.indexKosdaq');
    const badge = <small className="stock-symbol-exchange" data-exchange={exchange.toLowerCase()} aria-label={label}>
        {full ? label : t(kospi ? 'stockAnalysis.exchangeBadgeKospi' : 'stockAnalysis.exchangeBadgeKosdaq')}
    </small>;
    return showTooltip ? <Tooltip content={label}>{badge}</Tooltip> : badge;
}
