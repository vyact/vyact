import {useTranslation} from 'react-i18next';
import CopyIconButton from '../common/CopyIconButton/CopyIconButton';
import StockExchangeBadge from './StockExchangeBadge';
import StockWatchlistButton, {type WatchlistActions} from './StockWatchlistButton';
import StockExternalLinks from './StockExternalLinks';

export default function TrendInstrument({rank, name, symbol, type, sector, watchlist}: {
    rank: number; name: string; symbol: string; type?: string; sector?: string | null; watchlist: WatchlistActions;
}) {
    const {t} = useTranslation('main');
    const exchange = type === 'KOSPI' || type === 'KOSDAQ' ? type : undefined;
    return <div className="trend-instrument">
        <span className="trend-rank">{rank}</span>
        <div className="trend-name">
            <button type="button" className="trend-stock" title={name}>{name}</button>
            <StockExternalLinks market="KR" symbol={symbol}/>
        </div>
        <div className="trend-code">
            {exchange ? <StockExchangeBadge exchange={exchange}/> : type}
            {sector && <span className="trend-sector">{sector}</span>}
            <CopyIconButton text={symbol} className="trend-copy-code" inlineLabels={{
                copy: t('stockAnalysis.trends.copyCode', {code: symbol}),
                copied: t('stockAnalysis.trends.codeCopied', {code: symbol}),
                failed: t('stockAnalysis.trends.copyFailed'),
            }}/>
        </div>
        <StockWatchlistButton watchlist={watchlist} market="KR" symbol={symbol} name={name}/>
    </div>;
}
