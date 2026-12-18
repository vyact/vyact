import {useTranslation} from 'react-i18next';
import {Tooltip} from '../common/Tooltip/Tooltip';
import type {StockSymbol} from '../../services/stockAnalysis';

export default function StockExchangeBadge({exchange}: {exchange: NonNullable<StockSymbol['exchange']>}) {
    const {t} = useTranslation('main');
    const kospi = exchange === 'KOSPI';
    const label = t(kospi ? 'stockAnalysis.indexKospi' : 'stockAnalysis.indexKosdaq');
    return <Tooltip content={label}>
        <small className="stock-symbol-exchange" data-exchange={exchange.toLowerCase()} aria-label={label}>
            {t(kospi ? 'stockAnalysis.exchangeBadgeKospi' : 'stockAnalysis.exchangeBadgeKosdaq')}
        </small>
    </Tooltip>;
}
