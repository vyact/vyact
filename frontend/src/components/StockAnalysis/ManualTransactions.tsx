import {useEffect, useState} from 'react';
import {Tooltip} from '../common/Tooltip/Tooltip';
import {CircleHelp, RotateCcw} from 'lucide-react';
import {defaultTransactionFilters, manualTrade, transactionOrders, transactionStatuses, valuation,
    type Brokerage, type Position, type Strategy, type Transaction} from '../../services/manualTrade';
import CustomSelect from '../CustomSelect/CustomSelect';
import CopyIconButton from '../common/CopyIconButton/CopyIconButton';
import StockExchangeBadge from './StockExchangeBadge';
import StockExternalLinks from './StockExternalLinks';
import StockLoadingIndicator from './StockLoadingIndicator';
import TradeCounts from './TradeCounts';
import {useTradeLabels} from './useTradeLabels';
import './ManualTransactions.css';

const positionOrders = ['rate', 'item'];
const timestamp = (date?: string) => date?.replace('T', ' ').slice(0, 19) || '–';
type Filters = typeof defaultTransactionFilters;

function TradeHelp({field}: {field: 'used' | 'reservedBuy' | 'reservedSell' | 'txId' | 'buyOp' | 'cp'}) {
    const {tr} = useTradeLabels();
    const description = tr(field + 'Help');
    return <span className="tx-help">
        <Tooltip multiline content={<><strong>{tr(field)}</strong><br/>{description}</>}>
            <button type="button" aria-label={tr(field)} aria-description={description}><CircleHelp size={14}/></button>
        </Tooltip>
        {tr(field)}
    </span>;
}

function CopyIdentifier({value}: {value: string | number}) {
    const {t} = useTradeLabels();
    const text = String(value);
    return <CopyIconButton text={text} className="tx-copy" inlineLabels={{
        copy: `${t('codeFileViewer.copy')} ${text}`,
        copied: t('codeFileViewer.copied'),
        failed: t('common:error'),
    }}/>;
}

function StockDetails({row, transactionId}: {row?: Position; transactionId?: number}) {
    const {tr} = useTradeLabels();
    const exchange = row?.stocksType;
    return <>
        {row && <>
            <small className="tx-inline">
                {exchange === 'KOSPI' || exchange === 'KOSDAQ' ? <StockExchangeBadge exchange={exchange}/> : exchange}
                {tr('stockCode')} <CopyIdentifier value={row.stocksNo}/>
                <span className="trade-status" data-status={row.status}>{tr('s_' + row.status.toLowerCase())}</span>
            </small>
            <small className="tx-inline">
                {tr('stockDbId')} <CopyIdentifier value={row.stocksId}/>
                {tr('positionId')} <CopyIdentifier value={row.id}/>
            </small>
        </>}
        {transactionId != null && <small className="tx-inline">
            {tr('transactionId')} <CopyIdentifier value={transactionId}/>
        </small>}
    </>;
}

function OrderHistory({strategy, filters}: {strategy: Strategy; filters: Filters}) {
    const {tr, format, t, name} = useTradeLabels();
    const [orders, setOrders] = useState<Transaction[]>();
    const [error, setError] = useState('');
    useEffect(() => {
        const controller = new AbortController();
        const {signal} = controller;
        manualTrade.transactions(strategy.positions, filters, signal).then(data => {
            if (!signal.aborted) setOrders(data);
        }).catch(reason => {
            if (!signal.aborted) setError(reason.message === '401' ? 'auth' : 'failed');
        });
        return () => controller.abort();
    }, [strategy, filters]);
    if (error) return <p role="alert">{t(`stockAnalysis.connection.${error}`)}</p>;
    if (!orders) return <StockLoadingIndicator title={tr('s_tx')} iconOnly/>;
    const matching = filters.txId.trim() || !filters.ids.length ? orders
        : orders.filter(order => filters.ids.includes(String(order.stocksByStrategyId)));
    if (!matching.length) return <p className="tx-empty">{t('stockAnalysis.radarNoResults')}</p>;
    const positions = new Map(strategy.positions.map(row => [row.id, row]));
    return <div className="tx-table">
        <table>
            <thead><tr><th>{tr('item')}</th><th><TradeHelp field="txId"/></th><th>{tr('status')}</th>
                <th>{tr('order')}</th><th>{tr('fill')}</th><th>{tr('created')}</th><th>{tr('updated')}</th></tr></thead>
            <tbody>{matching.map(tx => {
                const row = positions.get(tx.stocksByStrategyId);
                const buy = tx.txType === 'BUY';
                const reference = buy ? row?.op : row?.lastP;
                const price = tx.txCP > 0 ? tx.txCP : tx.txP;
                const difference = price && reference ? (buy ? reference / price - 1 : price / reference - 1) * 100 : null;
                return <tr key={tx.id}>
                    <td><strong>{row ? name(row) : '–'}</strong><StockDetails row={row} transactionId={tx.id}/></td>
                    <td>{tx.txId ? <CopyIdentifier value={tx.txId}/> : '–'}
                        {tx.txSubId && <small>{tx.txSubId === 'NONE' ? tx.txSubId : <CopyIdentifier value={tx.txSubId}/>}</small>}
                    </td>
                    <td><b data-direction={buy ? 'up' : 'down'}>{tr(buy ? 'buySide' : 'sell')}</b>
                        <small className="tx-status" data-status={tx.txStatus}>{tr(tx.txStatus)}</small></td>
                    <td>{format(tx.txP)} × {format(tx.txVol)}
                        <small className="tx-inline"><TradeHelp field={buy ? 'buyOp' : 'cp'}/> {format(reference)}{' '}
                            {difference !== null && <span data-direction={difference > 0 ? 'up' : difference < 0 ? 'down' : undefined}>
                            ({difference.toFixed(2)}%)</span>}
                        </small></td>
                    <td>{tx.txCVol > 0 ? format(tx.txCP) + ' × ' + format(tx.txCVol) : '–'}</td>
                    <td>{timestamp(tx.createdAt)}</td><td>{timestamp(tx.updatedAt)}</td>
                </tr>;
            })}</tbody>
        </table>
    </div>;
}

export default function ManualTransactions({account, strategy}: {account: Brokerage; strategy: Strategy}) {
    const {tr, format, profit, name, t} = useTradeLabels();
    const [sort, setSort] = useState('rate-↓');
    const [draft, setDraft] = useState(defaultTransactionFilters);
    const [query, setQuery] = useState({filters: defaultTransactionFilters, version: 0});
    const positions = strategy.positions;
    const rows = positions.map(row => {
        const gain = valuation(row, account).profit;
        return {row, gain, rate: row.buyTtP ? gain / row.buyTtP : 0};
    });
    const [field, direction] = sort.split('-');
    rows.sort((a, b) => {
        const delta = field === 'rate' ? a.rate - b.rate : name(a.row).localeCompare(name(b.row));
        return direction === '↑' ? delta : -delta;
    });
    const total = (key: 'assignedTtP' | 'buyTtP' | 'sellTtP') => positions.reduce((sum, row) => sum + row[key], 0);
    const execute = (filters: Filters) => {
        setDraft(filters);
        setQuery(previous => ({filters, version: previous.version + 1}));
    };
    const selected = positions.filter(row => draft.ids.includes(String(row.id))).map(name);
    const byNumber = !!draft.txId.trim();
    return <div className="transaction-view">
        <div className="trade-line tx-summary">
            <TradeCounts positions={positions}/>
            <span>{tr('totalAssignP')} <b>{format(total('assignedTtP'))}</b></span>
            <span>{tr('bought')} <b>{format(total('buyTtP'))}</b></span>
            <span>{tr('sold')} <b>{format(total('sellTtP'))}</b></span>
            <span>{tr('profit')} {profit(rows.reduce((sum, item) => sum + item.gain, 0), total('buyTtP'))}</span>
            <CustomSelect portal ariaLabel={t('stockAnalysis.trends.rank')} value={sort} onChange={setSort}
                options={positionOrders.flatMap(key => ['↓', '↑'].map(arrow => ({value: key + '-' + arrow, label: tr(key) + ' ' + arrow})))}/>
        </div>
        <div className="tx-table tx-positions">
            <table>
                <thead><tr><th>{tr('item')}</th><th>{tr('buyDay')} / {tr('sellDay')}</th>
                    <th>{tr('bought')}</th><th>{tr('sold')}</th></tr></thead>
                <tbody>{rows.map(({row, gain}) => {
                    const id = String(row.id);
                    const isSelected = query.filters.ids.includes(id) && !query.filters.txId.trim();
                    const selectPosition = () => execute({...draft, ids: [id], txId: ''});
                    return <tr key={id} data-selected={isSelected} onClick={event => {
                        if (event.target instanceof Element && !event.target.closest('a, button')) {
                            selectPosition();
                        }
                    }}>
                        <td className="tx-stock">
                            <button type="button" aria-pressed={isSelected} onClick={selectPosition}>{name(row)}</button>
                            <StockDetails row={row}/>
                            <StockExternalLinks market="KR" symbol={row.stocksNo}/></td>
                        <td>{([['buyStart', row.startBuyDate], ['buyEnd', row.endBuyDate], ['sellStart', row.startSellDate],
                            ['sellEnd', row.endSellDate]] as const).map(([key, date]) =>
                            <div key={key}>{tr(key)} <b>{timestamp(date)}</b></div>)}</td>
                        <td><div>{tr('totalAssignP')} <b>{format(row.assignedTtP)}</b></div>
                            <div><TradeHelp field="used"/> <b>{format(row.usingTtP)}</b></div>
                            <div>{tr('bought')} <b>{format(row.buyTtP)}</b></div>
                            <div><TradeHelp field="reservedBuy"/> <b>{format(row.buyProvisionalTtP)}</b></div>
                            <div>{tr('buy')} <b>{row.buyTtVol ? format(Math.floor(row.buyTtP / row.buyTtVol)) + ' (' + format(row.buyTtVol) + ')' : '–'}</b></div></td>
                        <td><div>{tr('sellQty')} <b>{format(row.sellTtVol)}</b></div>
                            <div><TradeHelp field="reservedSell"/> <b>{format(row.sellProvisionalTtVol)}</b></div>
                            <div>{tr('sold')} <b>{format(row.sellTtP)}</b></div>
                            <div>{tr('profit')} {profit(gain, row.buyTtP)}</div></td>
                    </tr>;
                })}</tbody>
            </table>
        </div>
        <form className="tx-filters" onSubmit={e => {e.preventDefault(); execute(draft);}}>
            <CustomSelect portal searchable ariaLabel={tr('item')} value={draft.ids[0] || ''} selectedValues={draft.ids}
                placeholder={tr('item') + ' · ' + tr('ALL')} disabled={byNumber} closeOnSelect={false} clearable
                onClear={() => setDraft({...draft, ids: []})} renderTriggerLabel={label => selected.join(', ') || label}
                options={positions.map(row => ({value: String(row.id), label: name(row) + ' · ' + row.stocksNo}))}
                onChange={id => setDraft({...draft, ids: draft.ids.includes(id) ? draft.ids.filter(v => v !== id) : [...draft.ids, id]})}/>
            <CustomSelect portal ariaLabel={tr('status')} value={draft.txStatus} disabled={byNumber}
                options={transactionStatuses.map(value => ({value, label: tr(value)}))}
                onChange={txStatus => setDraft({...draft, txStatus})}/>
            <CustomSelect portal ariaLabel={t('stockAnalysis.trends.rank')} value={draft.txOrderBy}
                options={transactionOrders.map(value => ({value, label: tr(value)}))}
                onChange={txOrderBy => setDraft({...draft, txOrderBy})}/>
            <input aria-label={tr('txId')} placeholder={tr('txId')} maxLength={100} value={draft.txId}
                onChange={e => setDraft({...draft, txId: e.target.value})}/>
            <div className="trade-line">
                <button type="button" className="settings-icon-button" aria-label={tr('reset')} title={tr('reset')}
                    onClick={() => execute(defaultTransactionFilters)}><RotateCcw size={15}/></button>
                <button className="modal-action-submit" type="submit">{t('stockAnalysis.trends.search')}</button>
            </div>
        </form>
        <OrderHistory key={query.version} strategy={strategy} filters={query.filters}/>
    </div>;
}
