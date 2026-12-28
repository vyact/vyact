import {CircleHelp} from 'lucide-react';
import {levels, type Position} from '../../services/manualTrade';
import CopyIconButton from '../common/CopyIconButton/CopyIconButton';
import {Tooltip} from '../common/Tooltip/Tooltip';
import StockExchangeBadge from './StockExchangeBadge';
import {useTradeLabels} from './useTradeLabels';

export function TradeHelp({field, label, iconOnly, help}: {field: 'available' | 'value' | 'total' | 'broker' | 'quarterOpen' | 'quarterClose' | 'maxProfitRate' | 'maxSell' | 'minTradingValue' | 'turnoverLimit' | 'additionalAmount' | 'openBuy' | 'openSell' | 'used' | 'reservedBuy' | 'reservedSell' | 'txId' | 'buyOp' | 'cp' | 'allocationPair' | 'targetPrice' | 'limitPrice' | 'sellLevel'; label?: string; iconOnly?: boolean; help?: string} | {field?: never; label: string; help: string; iconOnly?: boolean}) {
    const {tr} = useTradeLabels();
    const sell = field === 'sellLevel';
    const description = sell ? levels.map(level => tr(level) + ' ' + tr(level + 'Help')).join(' ') : help ?? tr(field + 'Help');
    return <span className="tx-help">
        <Tooltip multiline size="medium" content={<span className="trade-tip">
            <strong>{label ?? tr(field ?? '')}</strong>
            {sell ? levels.map(level => <span key={level}><b>{tr(level)}</b>{tr(level + 'Help')}</span>) : description}
        </span>}>
            <button type="button" aria-label={label ?? tr(field ?? '')} aria-description={description}><CircleHelp size={14}/></button>
        </Tooltip>
        {!iconOnly && (label ?? tr(field ?? ''))}
    </span>;
}

export function CopyIdentifier({value}: {value: string | number}) {
    const {t} = useTradeLabels();
    const text = String(value);
    return <CopyIconButton text={text} className="tx-copy" inlineLabels={{
        copy: `${t('codeFileViewer.copy')} ${text}`,
        copied: t('codeFileViewer.copied'),
        failed: t('common:error'),
    }}/>;
}

export function TradeStatus({status}: {status: string}) {
    const {tr} = useTradeLabels();
    return <span className="trade-status" data-status={status}>{tr('s_' + status.toLowerCase())}</span>;
}

export function StockDetails({row, transactionId}: {row?: Position; transactionId?: number}) {
    const {tr} = useTradeLabels();
    const exchange = row?.stocksType;
    return <>
        {row && <>
            <small className="tx-inline">
                {exchange === 'KOSPI' || exchange === 'KOSDAQ' ? <StockExchangeBadge exchange={exchange} showTooltip={false}/> : exchange}
                {tr('stockCode')} <CopyIdentifier value={row.stocksNo}/>
                {row.sectorName?.trim() && <span className="trade-sector">{row.sectorName}</span>}
                <TradeStatus status={row.status}/>
            </small>
            <small className="tx-inline">
                {tr('stockId')} <CopyIdentifier value={row.stocksId}/>
                {tr('positionId')} <CopyIdentifier value={row.id}/>
            </small>
        </>}
        {transactionId != null && <small className="tx-inline">
            {tr('transactionId')} <CopyIdentifier value={transactionId}/>
        </small>}
    </>;
}
