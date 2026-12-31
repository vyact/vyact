import type {StockMarket} from '../../services/stockAnalysis';
import SectorChartLink from './SectorChartLink';
import {useTranslation} from 'react-i18next';
import CopyIconButton from '../common/CopyIconButton/CopyIconButton';
import StockListingBadges from './StockListingBadges';
import StockWatchlistButton, {type WatchlistActions} from './StockWatchlistButton';
import StockExternalLinks from './StockExternalLinks';

export default function TrendInstrument({rank, name, symbol, type, sector, sectorId, market = 'KR', onOpen, watchlist, showNameTooltip = true}: {
    market?: StockMarket; onOpen?: () => void; sectorId?: number | null;
    rank: number; name: string; symbol: string; type?: string; sector?: string | null; watchlist: WatchlistActions; showNameTooltip?: boolean;
}) {
    const {t} = useTranslation('main');
    return <div className="trend-instrument">
        <span className="trend-rank">{rank}</span>
        <div className="trend-name">
            <button type="button" className="trend-stock" onClick={onOpen} title={showNameTooltip ? name : undefined}>{name}</button>
            <StockExternalLinks market={market} symbol={symbol}/>
            <StockWatchlistButton watchlist={watchlist} market={market} symbol={symbol} name={name}/>
        </div>
        <div className="trend-code">
            {market === 'KR' && <StockListingBadges symbol={symbol} type={type}/>}
            {sector && <SectorChartLink className="trend-sector" symbol={symbol} name={sector} sectorId={sectorId}/>}
            <CopyIconButton text={symbol} className="trend-copy-code" inlineLabels={{
                copy: t('stockAnalysis.trends.copyCode', {code: symbol}),
                copied: t('stockAnalysis.trends.codeCopied', {code: symbol}),
                failed: t('stockAnalysis.trends.copyFailed'),
            }}/>
        </div>
    </div>;
}
