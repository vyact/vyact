import {ChartNoAxesCombined, FileSpreadsheet, History, ListTree} from 'lucide-react';
import type {Position} from '../../services/manualTrade';
import {useTradeLabels} from './useTradeLabels';
import {useOpenStockDetail} from './StockDetailContext';
import type {StockDetailTab} from './StockDetailTabs';
import './TradePriceViews.css';

type Props = {row: Pick<Position, 'stocksNo' | 'stocksName' | 'stocksNameEn' | 'stocksType' | 'sectorName'>; buyDay?: string; sellDay?: string};

export default function TradePriceViews({row, buyDay, sellDay, showName}: Props & {showName?: boolean}) {
    const {t, tr, name} = useTradeLabels();
    const openDetail = useOpenStockDetail();
    const open = (tab: StockDetailTab) => openDetail({
        symbol: row.stocksNo, name: name(row), sectorName: row.sectorName, trade: true, buyDay, sellDay,
        exchange: row.stocksType === 'KOSPI' || row.stocksType === 'KOSDAQ' ? row.stocksType : undefined,
    }, tab);
    const actions = [
        ['monthlyTrend', ListTree, tr('monthlyTrend')], ['chart', ChartNoAxesCombined, tr('buyChart')],
        ['history', History, t('stockAnalysis.history.tab')], ['financials', FileSpreadsheet, t('stockAnalysis.financials.tab')],
    ] as const;
    return <>
        <div className="trade-price-actions">
            {actions.map(([key, Icon, label]) =>
                <button type="button" className="settings-icon-button" key={key} aria-label={label}
                    onClick={() => open(key)}><Icon size={15}/></button>)}
        </div>
        {showName && <button type="button" className="trade-stock-name" onClick={() => open('chart')}>{name(row)}</button>}
    </>;
}
