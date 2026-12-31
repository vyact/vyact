import MemoEditor from '../MemoModal/LazyMemoEditor';
import {TradeSectorLinks} from './SectorChartLink';
import StockDateRange, {StockDate} from './StockDateRange';
import type {TradePrice} from '../../services/manualTrade';
import AccountRecovery from './AccountRecovery';
import {QuarterlyTradeIcon, ManualTradeIcon} from './stockMenuIcons';
import type {StockSymbol} from '../../services/stockAnalysis';
import {toast} from '../common/ToastNotifications/ToastNotifications';
import {TradeApiError} from '../../services/vyvowStock';
import {useTranslation} from 'react-i18next';
import QuarterlyReturns from './QuarterlyReturns';
import {QuarterlyAdditionalBuy, QuarterlyForm, QuarterlyTotals} from './QuarterlyOverview';
import TradeBackButton from './TradeBackButton';
import TradeMemoActions from './TradeMemoActions';
import {tradeMemoHtml} from './tradeMemoText';
import StockContextDateInput from './StockContextDateInput';
import QuarterlyIndices from './QuarterlyIndices';
import TradePriceViews from './TradePriceViews';
import useStockBackShortcut from './useStockBackShortcut';
import {Fragment, useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {CopyIdentifier, StockDetails, TradeHelp, TradeStatus} from './TradeStockDetails';
import StockWatchlistButton, {type WatchlistActions} from './StockWatchlistButton';
import StockExternalLinks from './StockExternalLinks';
import ManualTransactions from './ManualTransactions';
import {formatTradeTimestamp} from './tradeTimestamp';
import TradeCounts from './TradeCounts';
import {useTradeLabels} from './useTradeLabels';
import {ArrowRight, CalendarRange, ChevronRight, RefreshCw} from 'lucide-react';
import ConfirmModal from '../common/ConfirmModal/ConfirmModal';
import CustomSelect from '../CustomSelect/CustomSelect';
import ToggleSwitch from '../common/ToggleSwitch/ToggleSwitch';
import {isSellDateNear, chartBuyDay, chartSellDay, priceChange, quarterlyConditions, editSales, type SaleEdits, newQuarterlyStrategy, tradeCards, quarterlySummary, localTradeDay, type TradeMode, purchaseMatches, type PurchaseSnapshot, allocationPurchase, averageBuyPrice, heldShares, sellPayload, sellTarget, type Rule, balance, copyTradeDates, DEFAULT_COMMISSION, conditionsFor, emptyConditions, levels, manualTrade, valuation, groupPositions, positionTotals, type PositionOrder,
    type Brokerage, type Conditions, type Instrument, type Portfolio, type Position, type Strategy,
} from '../../services/manualTrade';
import StockLoadingIndicator from './StockLoadingIndicator';
import TradeReview from './TradeReview';
import ManualTradeForm from './ManualTradeForm';
import './ManualTrade.css';

const SYNC_FEEDBACK_MS = 3000;

const quarterlyFilterKey = 'stockAnalysis.quarterly.filters';

function readQuarterlyFilters() {
    try {
        const saved = JSON.parse(localStorage.getItem(quarterlyFilterKey) || '{}');
        return {
            accountId: typeof saved.accountId === 'string' && /^[1-9]\d*$/.test(saved.accountId) ? saved.accountId as string : '',
            showFinished: saved.showFinished === true,
        };
    } catch {
        return {accountId: '', showFinished: false};
    }
}

type Selection = {account: Brokerage; strategy?: Strategy; view: 'stocks' | 'transactions' | 'memo'};
type Change = {title: string; details: string[]; review?: React.ReactNode} & (
    {path: 'sync-purchase'; body: PurchaseSnapshot} |
    {path: Exclude<Parameters<typeof manualTrade.update>[0], 'sync-purchase'>; body?: unknown}
);

function highlightSellDate({status, sellDate}: Position | Strategy) {
    return status !== 'FINISH' && !!sellDate && isSellDateNear(sellDate);
}

function TradePositionPeriod({row}: {row: Position}) {
    const {buyDate, sellDate} = row;
    const highlight = highlightSellDate(row);
    return <small className="trade-position-period">
        {!highlight && <CalendarRange size={15} aria-hidden="true"/>}
        <time dateTime={buyDate}>{buyDate}</time>
        <ArrowRight size={14} aria-hidden="true"/>
        {sellDate ? <StockDate day={sellDate} highlight={highlight}/> : '–'}
    </small>;
}

function SaleDifference({label, from, to}: {label: string; from: string; to: string}) {
    return <div className="sale-difference">
        <small>{label}</small><span>{from}</span><ArrowRight size={14} aria-hidden="true"/><strong>{to}</strong>
    </div>;
}

function StrategyId({id}: {id: number}) {
    const {tr} = useTradeLabels();
    return <small className="trade-ps-id">{tr('psId')} <CopyIdentifier value={id}/></small>;
}

function AssetUpdateButton({account, request, updating = false}: {account: Brokerage; updating?: boolean; request: (change: Change) => void}) {
    const {tr} = useTradeLabels();
    const title = tr('update_asset');
    return <button type="button" className="modal-action-cancel trade-update-assets"
        aria-busy={updating} disabled={updating} onClick={() => request({
        title, path: `assets/${account.id}`, details: [account.accountName],
    })}>{title}</button>;
}

function AccountCard({onCopy, updatingAssets, mode, account, strategy, open, request}: Omit<Selection, 'view'> & {updatingAssets: boolean; onCopy: (strategy: Strategy) => void; mode: TradeMode; request: (change: Change) => void; open: (selection: Selection) => void}) {
    const {tr, format, profit} = useTradeLabels();
    const funds = balance(account);
    const positions = strategy?.positions ?? [];
    const summary = mode === 'quarterly' && strategy ? quarterlySummary(strategy, account) : null;
    const values = positions.map(row => valuation(row, account));
    const select = (view: Selection['view']) => open({account, strategy, view});
    const strategyId = strategy && strategy.psId > 0 && <StrategyId id={strategy.psId}/>;
    const stopButton = strategy && strategy.psId > 0 && strategy.status === 'RUNNING' &&
        <button type="button" className="modal-action-cancel trade-stop" onClick={() => request({
            title: tr(summary ? 'confirmStrategyStop' : 'confirmStop'),
            details: [account.accountName, ...(summary ? [summary.label + ' · ' + tr('psId') + ' ' + strategy.psId] : [])], path: `stop/${strategy.psId}`,
        })}>{tr('stopSession')}</button>;
    return <article className="trade-card trade-account" data-mode={mode} data-finished={summary && strategy?.status === 'FINISH'}>
        <div className="trade-identity">
            <div className="trade-line"><strong>{summary && summary.label + ' · '}{account.accountName}</strong>
                {strategy && <TradeStatus status={strategy.status}/>}
                {mode === 'manual' && account.isTest === 'N' && <AssetUpdateButton account={account} request={request} updating={updatingAssets}/>}
            </div>
            {summary && strategy
                ? <StockDateRange start={strategy.buyDate} end={strategy.sellDate} highlightEnd={highlightSellDate(strategy)}/>
                : <small>{account.type} · {tr('fee')} {account.feeRate ?? DEFAULT_COMMISSION}%</small>}
            {(summary || strategyId) && <div className="trade-line">
                {stopButton}
                {summary && strategy && <small>{tr('elapsed')} {format(strategy.elapsedDays)}</small>}
                {strategyId}
            </div>}
        </div>
        <div className="trade-metrics">
            {strategy ? <>
                <div className="trade-account-counts">
                    <TradeCounts positions={positions}/>
                    {!!positions.length && <QuarterlyReturns account={account} strategy={strategy}
                        enabled={!!summary} up={values.filter(v => v.profit > 0).length}
                        down={values.filter(v => v.profit < 0).length}/>}
                </div>
                <span>{tr('profit')} {summary ? profit(summary.profit, summary.cost) : profit(funds.profit, funds.deposit)}</span>
                {!summary && <div className="trade-fee-recovery">
                    <span><span>{tr('fee')}</span><b>{format(values.reduce((sum, item) => sum + item.fee, 0))}</b></span>
                    {mode === 'manual' && <AccountRecovery funds={funds}/>}
                </div>}
            </> : mode === 'manual' && funds.profit < 0
                ? <AccountRecovery funds={funds}/>
                : <small className="trade-no-strategy">–</small>}
        </div>
        <div className="trade-metrics">
            {summary && strategy ? <>
                <span>{tr('strategyBudget')} <b>{format(strategy.maxBudget)}</b></span>
                <span>{tr('actualPurchase')} <b>{format(summary.cost)}</b></span>
                <span>{tr('perStock')} <b>{format(strategy.maxStockBudget)}</b></span>
            </> : <>
            <span>{tr('available')} <b className="trade-cash">{format(funds.available)}</b></span>
            <span>{tr('value')} <b>{format(account.balEvalAmt)}</b></span>
            <span>{tr('total')} <b>{format(funds.total)}</b></span>
            </>}
        </div>
        {summary && strategy && <QuarterlyIndices strategy={strategy}/>}
        <div className="trade-actions">
            <button className="modal-action-submit" onClick={() => select('stocks')}>{tr('item')}</button>
            {!!positions.length && <button className="modal-action-cancel" onClick={() => select('transactions')}>{tr('s_tx')}</button>}
            {strategy && <TradeMemoActions name={account.accountName} memo={strategy.memo} onEdit={() => select('memo')}/>}
            {summary && strategy && <button type="button" className="modal-action-cancel" onClick={() => onCopy(strategy)}>{tr('copy')}</button>}
        </div>
    </article>;
}

const sellDisplayOrder = ['STOP_LOSS', 'BELOW_MA', 'SELL_PRICE', 'UP_RATE_ON_BUY_PRICE'];

function compareSellRules(a: Rule, b: Rule) {
    return sellDisplayOrder.indexOf(a.type) - sellDisplayOrder.indexOf(b.type);
}

function rateDirection(rate: number | null) {
    return rate ? rate > 0 ? 'up' : 'down' : undefined;
}

function SellPrice({row, rule}: {row: Position; rule: Rule}) {
    const {format, tr} = useTradeLabels();
    const {t} = useTranslation('main');
    const {price, fromBuy, fromClose} = sellTarget(row, rule);
    if (rule.type === 'UP_RATE_OP_ON_BUY_DATE') {
        const reached = price !== null && row.sellTtVol > 0 && row.sellTtP / row.sellTtVol >= price;
        return <>
            <span className="quarterly-target"><TradeHelp field="maxProfitRate"/><b>{format(Number(rule.subValue1))}%</b></span>
            <span><TradeHelp field="maxSell"/><b data-direction={reached ? 'up' : undefined}>
                {reached ? tr('maxSold') : <>{format(price)} {fromClose !== null && '(' + format(fromClose) + '%)'}</>}
            </b></span>
        </>;
    }
    const percent = (rate: number) => (rate > 0 ? '+' : '') + format(rate) + '%';
    const gap = fromClose !== null && <>{tr('fromClose')} <span data-direction={rateDirection(fromClose)}>{percent(fromClose)}</span></>;
    const movingAverage = rule.type === 'BELOW_MA';
    if (movingAverage || rule.type === 'STOP_LOSS') {
        const rate = rule.subValue1 === 'RATE';
        return <div className="trade-target">
            <span>{tr(rule.type)}</span>
            <b>{movingAverage ? t('stockAnalysis.trade.maDays', {n: rule.subValue1})
                : <>{format(Number(rule.subValue2))}{rate && '%'}</>}</b>
            {(movingAverage || rate) && price !== null ? <small>
                <b data-direction="down">{format(price)}</b>{gap && <> · {gap}</>}
            </small> : gap && <small>{gap}</small>}
        </div>;
    }
    const target = rule.type === 'UP_RATE_ON_BUY_PRICE';
    return <div className="trade-target">
        <TradeHelp field={target ? 'targetPrice' : 'limitPrice'}
            label={target ? tr('targetPrice') + ' (' + percent(Number(rule.subValue1)) + ')' : undefined}/>
        <b data-direction={rateDirection(fromBuy)}>
            {format(price)}{fromBuy !== null && ' (' + percent(fromBuy) + ')'}
        </b>
        {gap && <small>{gap}</small>}
    </div>;
}

function AllocationRow({rows, funds}: {
    rows: ReturnType<typeof groupPositions>['all']; funds?: ReturnType<typeof balance>;
}) {
    const {tr, format, profit} = useTradeLabels();
    const totals = positionTotals(rows);
    const purchases = rows.reduce((sum, {row}) => sum + allocationPurchase(row), 0);
    return <div className="trade-allocation">
        <span><TradeHelp field="allocationPair" label={tr(funds ? 'totalAssignP' : 'activeAllocation')}/>
            <b>{format(totals.assigned)}</b>{purchases > 0 && <> / {format(purchases)}</>}
        </span>
        <span>{tr(funds ? 'totalProfit' : 'profit')} {funds ? profit(funds.profit, funds.deposit)
            : totals.bought ? profit(totals.profit, totals.bought) : '–'}</span>
        <span>{tr('fee')} <b>{format(totals.fee)}</b></span>
        <div className="trade-allocation-counts">
            <TradeCounts positions={rows.map(item => item.row)}/>
            <span className="trade-counts">
                {totals.up > 0 && <b data-direction="up">↑ {totals.up}</b>}
                {totals.down > 0 && <b data-direction="down">↓ {totals.down}</b>}
            </span>
        </div>
    </div>;
}

function AccountSummary({account}: {account: Brokerage}) {
    const {tr, format} = useTradeLabels();
    const funds = balance(account);
    return <>
            <strong>{account.accountName}</strong>
            <span>{tr('total')} <b>{format(funds.total)}</b></span>
            <span>{tr('available')} <b className="trade-cash">{format(funds.available)}</b></span>
    </>;
}

type TradeWatchlist = WatchlistActions & {entries: string[]};

function TradeDetails({onPositions, reload, mode, schedules, watchlist, selection, request, syncedId, saving, onCancel}: {onPositions: (rows: Position[]) => void; reload: () => void; mode: TradeMode; schedules: Portfolio['schedules']; watchlist: TradeWatchlist; saving: boolean; onCancel: () => void; selection: Selection; syncedId?: number; request: (change: Change) => void}) {
    const {account, strategy, view} = selection;
    const {tr, t, format, profit, name} = useTradeLabels();
    const [stocks, setStocks] = useState<Instrument[]>([]);
    const [initialMemo] = useState(() => view === 'memo' ? tradeMemoHtml(strategy?.memo) : '');
    const [state, setState] = useState<'pending' | 'failed' | 'ready'>('pending');
    const manual = mode === 'manual';
    const quarterlyTargets = !manual && strategy ? quarterlyConditions(strategy)?.sellConditions
        .filter(rule => rule.type === 'UP_RATE_OP_ON_BUY_DATE' || rule.type === 'BELOW_MA') : undefined;
    const [finished, setFinished] = useState(!manual);
    const [formVersion, setFormVersion] = useState(0);
    const [draft, setDraft] = useState<{initial: Conditions; editing?: Instrument}>({initial: emptyConditions});
    const [level, setLevel] = useState(levels[0]);
    const [batchDate, setBatchDate] = useState(strategy?.sellDate ?? '');
    const [edits, setEdits] = useState<SaleEdits>({});
    const editor = useRef<HTMLDetailsElement>(null);
    const top = useRef<HTMLDivElement>(null);
    const funds = balance(account);
    const positions = strategy?.positions ?? [];
    const [positionOrder, setPositionOrder] = useState<PositionOrder>('rate');
    const {active, closed, all} = useMemo(() => groupPositions(strategy?.positions ?? [], account, positionOrder, mode),
        [strategy?.positions, account, positionOrder, mode]);
    const visiblePositions = finished ? all : active;
    useEffect(() => {
        if (manual && view === 'stocks') onPositions(visiblePositions.map(({row}) => row));
    }, [manual, view, visiblePositions, onPositions]);
    const changed = positions.filter(row => edits[row.id]);
    const canEdit = !saving && strategy?.status !== 'FINISH' && !!active.length;
    const sellSelect = (value: string, label: string, onChange: (value: string) => void, disabled = false) =>
        <div className="trade-level">
            <TradeHelp field="sellLevel" iconOnly/>
            <CustomSelect portal disabled={disabled} portalWidthBoundaryRef={top} className="trade-sell-select" dropdownClassName="trade-sell-options"
            ariaLabel={tr(label)} value={value} options={levels.map(key => ({value: key, label: tr(key)}))} onChange={onChange}/>
        </div>;
    useEffect(() => {
        const controller = new AbortController();
        const {signal} = controller;
        const load = async () => {
            if (manual && view === 'stocks') setStocks(await manualTrade.stocks(signal));
            if (!signal.aborted) setState('ready');
        };
        load().catch(() => { if (!signal.aborted) setState('failed'); });
        return () => controller.abort();
    }, [view, strategy, manual]);
    const strategyDetails = !manual && strategy ? [quarterlySummary(strategy, account).label + ' · ' + tr('psId') + ' ' + strategy.psId] : [];
    const sell = (rows: Position[], sellLevel: string) => request({
        title: tr(sellLevel), details: [account.accountName, ...strategyDetails, ...rows.map(name)], path: 'sell',
        body: {psId: strategy?.psId, sbses: rows.map(row => ({id: row.id, sellDate: row.sellDate || null, sellLevel}))},
    });
    const submitSales = () => {
        if (!strategy || !changed.length) return;
        request({
            path: 'sell', title: tr('applySales') + ' (' + format(changed.length) + ')',
            details: [],
            review: <>
                <div className="sale-context"><strong>{account.accountName}</strong><span>{strategyDetails}</span></div>
                <ul className="sale-review" tabIndex={0} aria-label={tr('applySales')}>
                    {changed.map(row => {
                        const sale = edits[row.id];
                        const before = row.sellLevel || levels[0];
                        return <li key={row.id}>
                            <div className="sale-stock"><strong>{name(row)}</strong><small>{row.stocksNo}</small></div>
                            <div className="sale-deltas">
                                {sale.sellDate !== row.sellDate && <SaleDifference label={tr('sellDay')}
                                    from={row.sellDate || '–'} to={sale.sellDate}/>}
                                {sale.sellLevel !== before && <SaleDifference label={tr('sellLevel')}
                                    from={tr(before)} to={tr(sale.sellLevel)}/>}
                            </div>
                        </li>;
                    })}
                </ul>
            </>,
            body: {psId: strategy.psId, brokerageApiId: account.id, sbses: changed.map(row => edits[row.id])},
        });
    };
    const apply = (stock: Instrument, form: Conditions) => request({
        title: draft.editing ? t('common:edit') : tr('add'), path: 'strategy',
        details: [],
        review: <TradeReview accountName={account.accountName} stock={stock} form={form}/>,
        body: {...form, sellConditions: form.sellConditions.map(sellPayload), sellDate: form.sellDate || null, brokerageApiId: account.id, stocksId: stock.id, modify: draft.editing ? 'Y' : 'N'},
    });
    if (view === 'memo') return <div className="trade-stack trade-memo-editor">
        <MemoEditor fallback={<StockLoadingIndicator title={tr('memo_btn')} iconOnly/>}
            initialHtml={initialMemo} maxHtmlLength={10000} onCancel={onCancel}
                onSave={memo => request({title: tr('memo_btn'), details: [account.accountName],
                    path: 'memo', body: {psId: strategy?.psId, memo}})}/>
    </div>;
    const quarterly = !manual && strategy ? {strategy, saving, request, identity: [account.accountName, ...strategyDetails]} : null;
    const showAdditionalBuy = quarterly && ['STOP', 'RUNNING'].includes(quarterly.strategy.status);
    const orderSelect = finished && <CustomSelect portal className="trade-finished-order" ariaLabel={t('stockAnalysis.trends.rank')}
        value={positionOrder} onChange={value => setPositionOrder(value === 'sellDate' ? 'sellDate' : 'rate')}
        options={[{value: 'rate', label: tr(manual ? 'finishedRate' : 'orderRate')}, {value: 'sellDate', label: tr(manual ? 'finishedDate' : 'orderDate')}]}/>;
    return <>
        {view === 'transactions' && strategy ? <ManualTransactions account={account} strategy={strategy}/> :
        state === 'pending' ? <StockLoadingIndicator title={tr(manual ? 'title' : 'quarterly')} iconOnly/> :
            <div className="trade-stack trade-scroll" ref={top}>
                {state === 'failed' && <p role="alert">{t('stockAnalysis.connection.failed')}</p>}
                {view === 'stocks' && <>
                    {manual && state === 'ready' && <details ref={editor} className="trade-editor">
                        <summary><ChevronRight size={16}/>{tr('tradeConditions')}</summary>
                        <ManualTradeForm favorites={watchlist.entries} key={formVersion} {...draft} instruments={stocks} positions={positions} onApply={apply}
                            onReset={() => {
                                setDraft({initial: emptyConditions});
                                setFormVersion(v => v + 1);
                                if (editor.current) editor.current.open = false;
                            }}/>
                    </details>}
                    {quarterly ? <QuarterlyForm schedules={schedules} {...quarterly}/> :
                    <div className="trade-card trade-allocations">
                        <AllocationRow rows={active}/>
                        {manual && finished && <AllocationRow rows={all} funds={funds}/>}
                    </div>}
                    <div className="trade-line trade-toolbar" data-additional-buy={!!showAdditionalBuy}>
                        {manual && <div className="trade-line"><span>{tr('show_finished')}</span>
                            <ToggleSwitch checked={finished} onChange={setFinished} label={tr('show_finished')}/>
                        </div>}
                        {orderSelect}
                        {showAdditionalBuy && <QuarterlyAdditionalBuy {...quarterly}/>}
                        {!manual && strategy && <div className="trade-line trade-batch quarterly-sales">
                            <span>{tr('DEPEND_ON_DATE')}</span>
                            <div className="trade-date">
                                <StockContextDateInput label={tr('DEPEND_ON_DATE')} value={batchDate} min={strategy.buyDate}
                                    today={localTradeDay()} disabled={!canEdit} onChange={sellDate => {
                                        if (!sellDate) return;
                                        setBatchDate(sellDate);
                                        setEdits(previous => editSales(previous, positions, {sellDate}));
                                    }}/>
                            </div>
                            {sellSelect(level, 'batch', sellLevel => {
                                setLevel(sellLevel);
                                setEdits(previous => editSales(previous, positions, {sellLevel}));
                            }, !canEdit)}
                            <div className="quarterly-sale-buttons">
                                {strategy.status === 'REGISTER' && <button type="button" className="modal-action-cancel"
                                    disabled={saving || !!changed.length} onClick={() => request({
                                        title: tr('reRegisterStocks'), details: [account.accountName, ...strategyDetails, tr('reRegisterWarning')],
                                        path: 're-register', body: {psId: strategy.psId, brokerageApiId: account.id},
                                    })}>{tr('reRegisterStocks')}</button>}
                                <button type="button" className="modal-action-cancel" disabled={saving} onClick={reload}>{tr('reloadPositions')}</button>
                                {strategy.status !== 'REGISTER' && <button type="button" className="modal-action-cancel"
                                    disabled={saving || !!changed.length} onClick={() => request({
                                        title: tr('adjustPrices'), details: [account.accountName, ...strategyDetails, tr('adjustPricesHelp')],
                                        path: 'adjust-prices', body: {psId: strategy.psId, brokerageApiId: account.id},
                                    })}>{tr('adjustPrices')}</button>}
                                <button type="button" className="modal-action-submit" onClick={submitSales}
                                    disabled={!canEdit || !changed.length || changed.some(row => !edits[row.id].sellDate || edits[row.id].sellDate < row.buyDate)}>
                                    {tr('applySales')}{changed.length > 0 && ' (' + changed.length + ')'}
                                </button>
                            </div>
                        </div>}
                        {manual && !!active.length && <div className="trade-line trade-batch">
                            {sellSelect(level, 'batch', setLevel)}
                            <button className="modal-action-cancel" onClick={() => sell(active.map(item => item.row), level)}>{tr('batch')}</button>
                        </div>}
                    </div>
                    {!manual && <QuarterlyTotals rows={all}/>}
                    {visiblePositions.map(({row, profit: gain, fee}) => {
                        const initial = manual ? conditionsFor(row) : null;
                        const edit = (copy: boolean) => {
                            if (!initial) return;
                            setFormVersion(v => v + 1);
                            if (editor.current) editor.current.open = true;
                            setDraft(copy ? {initial: {...initial, ...copyTradeDates()}} : {initial, editing: {
                                id: row.stocksId, stocksNo: row.stocksNo, name: name(row),
                            }});
                            top.current?.scrollTo({top: 0});
                        };
                        const card = <article className="trade-card trade-position" data-edited={!!edits[row.id]} data-running={row.status === 'RUNNING'} data-finished={row.status === 'FINISH'}>
                            <header className="trade-line">
                                <TradePriceViews showName row={row} buyDay={chartBuyDay(row, initial?.buyDate)}
                                    sellDay={chartSellDay(row, initial?.sellDate)}/>
                                <StockWatchlistButton watchlist={watchlist} market="KR" symbol={row.stocksNo} name={name(row)}/>
                                <StockExternalLinks market="KR" symbol={row.stocksNo}/>
                                <StockDetails row={row}/>
                                {profit(gain, row.buyTtP)}
                            </header>
                            <div className="trade-metrics">
                                {manual ? <>
                                    <span>{tr('assigned')} <b>{format(row.assignedTtP)}</b></span>
                                    <span>{!row.endBuyDate && row.buyProvisionalTtP != null ? <TradeHelp field="reservedBuy"/> : tr('bought')}
                                        <b>{format(allocationPurchase(row))}</b>
                                    </span>
                                    <span>{tr('sold')} <b>{row.sellTtVol ? format(row.sellTtP) : '–'}</b></span>
                                    <span>{tr('fee')} <b>{format(fee)}</b></span>
                                </> : <span><TradeHelp field="allocationPair"/> <b>{format(row.assignedTtP)} / {format(allocationPurchase(row))}</b></span>}
                                {syncedId === row.id && <small role="status" className="trade-synced">{tr('syncDone')}</small>}
                                {manual && strategy && row.assignedTtP != null && row.buyTtP > row.assignedTtP &&
                                    <button type="button" className="modal-action-cancel trade-sync" onClick={() => request({
                                        title: tr('syncPurchase'), path: 'sync-purchase',
                                        details: [
                                            account.accountName, name(row) + ' · ' + row.stocksNo + ' · ' + tr('positionId') + ' ' + row.id,
                                            tr('assigned') + ' ' + format(row.assignedTtP) + ' → ' + format(row.buyTtP),
                                            tr('used') + ' ' + format(row.usingTtP) + ' → ' + format(row.buyTtP),
                                            tr('reservedBuy') + ' ' + format(row.buyProvisionalTtP) + ' → ' + format(row.buyTtP),
                                            ...(row.sellTtVol > 0 ? [tr('syncSoldWarning')] : []),
                                        ],
                                        body: {psId: strategy.psId, sbsId: row.id, buyTtP: row.buyTtP, assignedTtP: row.assignedTtP,
                                            usingTtP: row.usingTtP ?? null, buyProvisionalTtP: row.buyProvisionalTtP ?? null},
                                    })}>{tr('syncPurchase')}</button>}
                                {quarterlyTargets?.map(rule => <SellPrice key={rule.type} row={row} rule={rule}/>)}
                            </div>
                            <div className="trade-metrics">
                                {([['buyOp', row.op, averageBuyPrice(row)], ['cp', row.lastP, row.op]] as const).map(([key, price, base]) => {
                                    const rate = manual ? null : priceChange(price, base);
                                    return <span key={key}>
                                        {manual ? tr(key) : <TradeHelp field={key === 'buyOp' ? 'quarterOpen' : 'quarterClose'} label={tr(key)}/>}
                                        <b data-direction={rateDirection(rate)}>
                                            {price ? format(price) : '–'} {rate !== null && '(' + format(rate) + '%)'}
                                        </b>
                                    </span>;
                                })}
                                {([['buy', averageBuyPrice(row), row.buyTtVol],
                                    ['sellPrice', Math.floor(row.sellTtP / row.sellTtVol) || 0, row.sellTtVol]] as const).map(([key, price, volume]) =>
                                    <span key={key}>{tr(key)} <b>{price ? format(price) : '–'} {volume ? '(' + format(volume) + ')' : ''}</b></span>)}
                            </div>
                            <div className="trade-metrics">{([['buyStart', row.startBuyDate], ['buyEnd', row.endBuyDate], ['sellStart', row.startSellDate],
                                ['sellEnd', row.endSellDate]] as const).map(([key, date]) =>
                                <span key={key}>{tr(key)} <b>{formatTradeTimestamp(date)}</b></span>)}</div>
                            <div className="trade-actions">
                                {manual && <TradePositionPeriod row={row}/>}
                                {!manual && <div className="trade-date">
                                    <StockContextDateInput label={tr('sellDay')} value={edits[row.id]?.sellDate ?? row.sellDate ?? ''}
                                        min={row.buyDate} today={localTradeDay()} disabled={!canEdit || row.status === 'FINISH'}
                                        onChange={sellDate => {
                                            if (sellDate) setEdits(previous => editSales(previous, [row], {sellDate}));
                                        }}/>
                                </div>}
                                {(!manual || row.status !== 'FINISH') && sellSelect(edits[row.id]?.sellLevel || row.sellLevel || levels[0],
                                    'orderStrategy', sellLevel => manual ? sell([row], sellLevel) :
                                        setEdits(previous => editSales(previous, [row], {sellLevel})),
                                    !manual && (!canEdit || row.status === 'FINISH'))}
                                {manual && row.status !== 'FINISH' && <button className="modal-action-cancel" disabled={!initial}
                                    onClick={() => edit(false)}>{t('common:edit')}</button>}
                                {manual && <button className="modal-action-cancel" disabled={!initial} onClick={() => edit(true)}>{tr('copy')}</button>}
                            </div>
                            {!!initial?.sellConditions.length && <footer className="trade-sell-conditions" aria-label={tr('sellCondition')}>
                                {[...initial.sellConditions].sort(compareSellRules).map(rule => <div className="trade-sell-condition" key={rule.type}>
                                    <SellPrice row={row} rule={rule}/>
                                </div>)}
                            </footer>}
                        </article>;
                        return <Fragment key={row.id}>
                            {manual && row === closed[0]?.row && <div className="trade-finished-divider">
                                {tr('s_finish')} ({format(closed.length)})
                            </div>}
                            {card}
                        </Fragment>;
                    })}
                </>}
            </div>}
    </>;
}

export default function TradeWorkspace({mode, visible, watchlist, onStocks}: {onStocks: (stocks: (StockSymbol & TradePrice)[]) => void; mode: TradeMode; watchlist: TradeWatchlist; visible: boolean}) {
    const {t, tr} = useTradeLabels();
    const quarterly = mode === 'quarterly';
    const title = tr(quarterly ? 'quarterly' : 'title');
    const [clearStage, setClearStage] = useState<'warning' | 'confirm' | 'acknowledged'>();
    const [registration, setRegistration] = useState<Strategy>();
    const [filters, setFilters] = useState(() => quarterly ? readQuarterlyFilters() : {accountId: '', showFinished: false});
    const {accountId, showFinished} = filters;
    const [filtersPending, setFiltersPending] = useState(false);
    const changeFilters = (next: typeof filters) => {
        if (next.accountId === accountId && next.showFinished === showFinished) return;
        setError('');
        setFiltersPending(true);
        setFilters(next);
    };
    const [portfolio, setPortfolio] = useState<Portfolio>();
    const [selected, setSelected] = useState<Selection>();
    const [revision, setRevision] = useState(0);
    const [error, setError] = useState('');
    const [change, setChange] = useState<Change>();
    const [syncedId, setSyncedId] = useState<number>();
    const [syncError, setSyncError] = useState('');
    const closeChange = () => {
        setChange(undefined);
        setSyncError('');
    };
    const [saving, setSaving] = useState(false);
    const writing = useRef<AbortController | null>(null);
    useEffect(() => () => writing.current?.abort(), []);
    useEffect(() => {
        const controller = new AbortController();
        manualTrade.portfolio(controller.signal, mode, accountId, showFinished).then(result => {
            if (controller.signal.aborted) return;
            if (accountId && !result.accounts.some(item => String(item.id) === accountId)) {
                setFilters(previous => ({...previous, accountId: ''}));
                return;
            }
            if (quarterly) {
                try {localStorage.setItem(quarterlyFilterKey, JSON.stringify({accountId, showFinished}));}
                catch { /* Storage may be unavailable. */ }
            }
            setError('');
            setFiltersPending(false);
            setPortfolio(result);
            setSelected(previous => {
                const account = result.accounts.find(item => item.id === previous?.account.id);
                if (!account || !previous) return undefined;
                const strategy = result.strategies.find(item => item.brokerageApiId === account.id &&
                    (!quarterly || item.psId === previous.strategy?.psId));
                return quarterly && !strategy ? undefined : {...previous, account, strategy};
            });
        }).catch(reason => {
            if (!controller.signal.aborted) setError(reason.message === '409' ? 'settings' : reason.message === '401' ? 'auth' : 'failed');
        });
        return () => controller.abort();
    }, [revision, mode, quarterly, accountId, showFinished]);
    useEffect(() => {
        if (syncedId === undefined) return;
        const timer = window.setTimeout(() => setSyncedId(undefined), SYNC_FEEDBACK_MS);
        return () => window.clearTimeout(timer);
    }, [syncedId]);
    const returnToAccounts = useCallback(() => {
        setSyncedId(undefined);
        setSelected(undefined);
        setRegistration(undefined);
        setError('');
    }, []);
    useStockBackShortcut(visible && !!(selected || registration) && !change && !saving, returnToAccounts);
    const refresh = () => {setSyncedId(undefined); setPortfolio(undefined); setError(''); setRevision(value => value + 1);};
    const save = async (change: Change) => {
        if (writing.current) return;
        const controller = new AbortController();
        writing.current = controller;
        setSaving(true);
        try {
            const result = await manualTrade.update(change.path, change.body, controller.signal, mode);
            if (controller.signal.aborted) return;
            if (change.path === 'sync-purchase') {
                if (!result.updated) throw new Error('unverified');
                const latest = await manualTrade.portfolio(controller.signal);
                if (controller.signal.aborted) return;
                if (!purchaseMatches(latest, change.body)) throw new Error('unverified');
                setPortfolio(latest);
                setSelected(previous => {
                    if (!previous) return previous;
                    const strategy = latest.strategies.find(item => item.psId === change.body.psId);
                    const account = latest.accounts.find(item => item.id === previous.account.id) ?? previous.account;
                    return {...previous, account, strategy};
                });
                setSyncedId(change.body.sbsId);
                setError('');
            } else if (registration && change.path.startsWith('assets/')) {
                const latest = await manualTrade.portfolio(controller.signal, mode, accountId, showFinished);
                if (controller.signal.aborted) return;
                setPortfolio(latest);
                setError('');
            } else if (change.path.startsWith('stop/')) {
                if (result.status !== 'STOP' || change.path !== `stop/${result.psId}`) throw new Error('failed');
                setPortfolio(current => current && {...current, strategies: current.strategies.map(strategy =>
                    strategy.psId === result.psId ? {...strategy, status: 'STOP'} : strategy)});
                setError('');
            } else {
                if (change.path === 'create') {
                    if (!result.updated || !result.psId) throw new Error('failed');
                    setRegistration(undefined);
                    setFilters(previous => ({...previous, accountId: ''}));
                }
                if (change.path === 'memo') setSelected(undefined);
                refresh();
            }
            closeChange();
        } catch (reason) {
            if (controller.signal.aborted) return;
            const code = reason instanceof Error ? reason.message : '';
            if (reason instanceof TradeApiError) {
                setError('');
                closeChange();
                toast.error(title, reason.message);
            } else if (change.path === 'sync-purchase') {
                setSyncError(code === '404' ? tr('syncUnavailable') : code === '401'
                    ? t('stockAnalysis.connection.auth') : tr('syncUnverified'));
            } else {
                setError(code === '401' ? 'auth' : 'failed');
                closeChange();
            }
        } finally {
            writing.current = null;
            setSaving(false);
        }
    };
    const clearTransactions = async () => {
        if (!quarterly || clearStage !== 'confirm' || writing.current) return;
        const controller = new AbortController();
        writing.current = controller;
        setSaving(true);
        try {
            const result = await manualTrade.clearTransactions(controller.signal);
            if (controller.signal.aborted) return;
            if (!result.acknowledged) throw new Error('failed');
            setClearStage('acknowledged');
            refresh();
        } catch (reason) {
            if (!controller.signal.aborted) {
                setClearStage(undefined);
                setError(reason instanceof Error && reason.message === '401' ? 'auth' : 'failed');
            }
        } finally {
            writing.current = null;
            setSaving(false);
        }
    };
    const {i18n} = useTranslation();
    const publishPositions = useCallback((rows: Position[]) => {
        onStocks(rows.map(row => ({
            average_buy: averageBuyPrice(row) || null, held_shares: heldShares(row), close: row.lastP || null,
            buy_end_date: row.endBuyDate?.slice(0, 10) || undefined, planned_sell_date: row.sellDate?.slice(0, 10) || undefined,
            symbol: row.stocksNo, name: i18n.resolvedLanguage === 'ko' ? row.stocksName : row.stocksNameEn || row.stocksName,
        })));
    }, [i18n.resolvedLanguage, onStocks]);
    useEffect(() => {
        if (mode === 'manual' && selected?.view === 'stocks') return;
        const strategies = selected ? [selected.strategy] : portfolio
            ? tradeCards(portfolio, mode, accountId).map(card => card.strategy) : [];
        publishPositions(strategies.flatMap(strategy => strategy?.positions ?? []));
    }, [selected, portfolio, mode, accountId, publishPositions]);
    const cards = portfolio ? tradeCards(portfolio, mode, accountId) : [];
    const firstFinished = quarterly ? cards.findIndex(card => card.strategy?.status === 'FINISH') : -1;
    const stopLabel = tr('stopSession');
    return <section className="manual-trade trade-stack stock-market-colors" data-market="KR">
        <header className="stock-history-heading">
            <h2>{selected || registration ? <TradeBackButton disabled={saving} onBack={returnToAccounts}/> : quarterly ? <QuarterlyTradeIcon size={18}/> : <ManualTradeIcon size={18}/>}
                {registration ? tr('registerStrategy') : selected?.view === 'memo' ? tr('memo_btn') : selected?.view === 'transactions' ? tr('s_tx') : title}
            </h2>
            {quarterly && !selected && !registration && portfolio && <>
                <CustomSelect portal ariaLabel={tr('account')} value={accountId}
                options={[{value: '', label: tr('ALL')}, ...portfolio.accounts.map(account => ({
                    value: String(account.id), label: account.accountName,
                }))]} onChange={value => changeFilters({...filters, accountId: value})}/>
                <div className="trade-line"><span>{tr('show_finished')}</span>
                    <ToggleSwitch checked={showFinished} label={tr('show_finished')}
                        onChange={value => changeFilters({...filters, showFinished: value})}/>
                </div>
                <button type="button" className="modal-action-cancel quarterly-delete" disabled={saving}
                    onClick={() => setClearStage('warning')}>{tr('clearTx')}</button>
                <button type="button" className="modal-action-submit" disabled={filtersPending || !portfolio.accounts.length || saving}
                    onClick={() => setRegistration(newQuarterlyStrategy(Number(accountId) || (portfolio.accounts.length === 1 ? portfolio.accounts[0].id : 0)))}>
                    {tr('registerStrategy')}
                </button>
            </>}
            {selected && <div className="trade-header-account">
                <AccountSummary account={selected.account}/>
                {quarterly && selected.strategy && <StrategyId id={selected.strategy.psId}/>}
                {selected.view === 'stocks' && <AssetUpdateButton account={selected.account} request={setChange}/>}
            </div>}
            {!registration && <button className="settings-icon-button trade-refresh" aria-label={t('common:refresh')} disabled={saving} onClick={refresh}><RefreshCw size={15}/></button>}
        </header>
        {error && <p role="alert">{t(`stockAnalysis.connection.${error}`)}</p>}
        {(!portfolio || filtersPending) && !error && <StockLoadingIndicator title={title} iconOnly/>}
        {portfolio && !filtersPending && (registration ? <div className="trade-stack trade-scroll">
                <QuarterlyForm strategy={registration} schedules={portfolio.schedules} accounts={portfolio.accounts}
                    request={setChange} saving={saving} onCancel={returnToAccounts}/>
            </div> : selected ? <TradeSectorLinks><TradeDetails onPositions={publishPositions} reload={refresh} mode={mode} schedules={portfolio.schedules} watchlist={watchlist} onCancel={returnToAccounts} syncedId={syncedId} selection={selected}
            saving={saving} request={next => next.path === 'memo' ? save(next) : setChange(next)}/></TradeSectorLinks> :
            cards.length ? <div className="trade-stack trade-scroll">{cards.map(({account, strategy}, index) =>
                <Fragment key={quarterly ? strategy?.psId : account.id}>
                    {index === firstFinished && <div className="trade-finished-divider">
                        {tr('s_finish')} ({cards.length - firstFinished})
                    </div>}
                    <AccountCard updatingAssets={saving && change?.path === `assets/${account.id}`}
                        onCopy={source => setRegistration(newQuarterlyStrategy(source.brokerageApiId, source))} mode={mode} account={account} strategy={strategy} open={setSelected} request={setChange}/>
                </Fragment>)}</div>
                : <p>{t('stockAnalysis.radarNoResults')}</p>)}
        {clearStage && <ConfirmModal key={clearStage} title={tr('clearTx')} actionLayout="horizontal"
            description={tr(clearStage === 'warning' ? 'clearWarning' : clearStage === 'confirm' ? 'clearConfirm' : 'clearResponse')}
            loading={saving} loadingValue="delete" onClose={() => setClearStage(undefined)}
            options={clearStage === 'acknowledged' ? [{value: 'close', label: t('common:close')}] :
                clearStage === 'warning' ? [{value: 'cancel', label: t('common:cancel')}, {value: 'next', label: t('common:confirm'), variant: 'primary'}] :
                [{value: 'delete', label: tr('clearTx'), variant: 'danger'}, {value: 'cancel', label: t('common:cancel')}]}
            onSelect={value => {
                if (value === 'next') setClearStage('confirm');
                else if (value === 'delete') void clearTransactions();
                else setClearStage(undefined);
            }}/>}
        {change && <ConfirmModal className={change.review ? 'sale-confirm' : undefined} title={change.title} details={change.details} loading={saving} loadingValue="apply"
            loadingLabel={change.path === 'sync-purchase' ? tr('syncSaving') : undefined}
            description={syncError} actionLayout="horizontal"
            options={syncError ? [{value: 'cancel', label: t('common:close')}] : [{value: 'cancel', label: t('common:cancel')}, {value: 'apply', label: change.path.startsWith('stop/') ? stopLabel : t('common:confirm'), variant: change.path === 're-register' ? 'danger' : 'primary'}]}
            onClose={closeChange} onSelect={value => value === 'apply' ? void save(change) : closeChange()}>
            {change.review}
        </ConfirmModal>}
    </section>;
}
