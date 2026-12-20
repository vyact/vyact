import {copyToClipboard} from '../../utils/helpers';
import TradePriceViews from './TradePriceViews';
import useStockBackShortcut from './useStockBackShortcut';
import {Fragment, useCallback, useEffect, useRef, useState} from 'react';
import {StockDetails, TradeHelp} from './TradeStockDetails';
import StockExternalLinks from './StockExternalLinks';
import ManualTransactions from './ManualTransactions';
import TradeCounts from './TradeCounts';
import {useTradeLabels} from './useTradeLabels';
import {ArrowLeft, Check, Copy, Eye, ChevronRight, RefreshCw, WalletCards} from 'lucide-react';
import ConfirmModal from '../common/ConfirmModal/ConfirmModal';
import CustomSelect from '../CustomSelect/CustomSelect';
import ToggleSwitch from '../common/ToggleSwitch/ToggleSwitch';
import {purchaseMatches, type PurchaseSnapshot, allocationPurchase, averageBuyPrice, sellPayload, sellTarget, type Rule, balance, copyTradeDates, DEFAULT_COMMISSION, conditionsFor, emptyConditions, levels, manualTrade, valuation, groupPositions, positionTotals, type FinishedOrder,
    type Brokerage, type Conditions, type Instrument, type Portfolio, type Position, type Strategy,
} from '../../services/manualTrade';
import StockLoadingIndicator from './StockLoadingIndicator';
import ManualTradeForm from './ManualTradeForm';
import './ManualTrade.css';

const SYNC_FEEDBACK_MS = 3000;

type Selection = {account: Brokerage; strategy?: Strategy; view: 'stocks' | 'transactions' | 'memo'};
type Change = {title: string; details: string[]} & (
    {path: 'sync-purchase'; body: PurchaseSnapshot} |
    {path: Exclude<Parameters<typeof manualTrade.update>[0], 'sync-purchase'>; body?: unknown}
);

function StrategyId({id}: {id: number}) {
    const {tr, t} = useTradeLabels();
    const [copied, setCopied] = useState(false);
    useEffect(() => {
        if (!copied) return;
        const timer = window.setTimeout(() => setCopied(false), SYNC_FEEDBACK_MS);
        return () => window.clearTimeout(timer);
    }, [copied]);
    return <button type="button" className="trade-ps-id"
        aria-label={`${tr('psId')} ${id} ${t(copied ? 'codeFileViewer.copied' : 'codeFileViewer.copy')}`}
        onClick={async () => setCopied(await copyToClipboard(String(id)))}>
        {tr('psId')} {id} {copied ? <Check size={13}/> : <Copy size={13}/>}
    </button>;
}

function AccountCard({account, strategy, open, request}: Omit<Selection, 'view'> & {request: (change: Change) => void; open: (selection: Selection) => void}) {
    const {tr, t, format, profit} = useTradeLabels();
    const [viewingMemo, setViewingMemo] = useState(false);
    const closeMemo = () => setViewingMemo(false);
    const funds = balance(account);
    const positions = strategy?.positions ?? [];
    const values = positions.map(row => valuation(row, account));
    const select = (view: Selection['view']) => open({account, strategy, view});
    return <article className="trade-card trade-account">
        <div className="trade-identity">
            <div className="trade-line"><strong>{account.accountName}</strong>
                {strategy && <small className="trade-status" data-status={strategy.status}>{tr('s_' + strategy.status.toLowerCase())}</small>}
            </div>
            {strategy && strategy.psId > 0 && strategy.status === 'RUNNING' &&
                <button type="button" className="modal-action-cancel trade-stop" onClick={() => request({
                    title: tr('confirmStop'), details: [account.accountName], path: `stop/${strategy.psId}`,
                })}>{tr('stopSession')}</button>}
            <small>{account.type} · {tr('fee')} {account.feeRate ?? DEFAULT_COMMISSION}%</small>
            {strategy && strategy.psId > 0 && <StrategyId id={strategy.psId}/>}
        </div>
        <div className="trade-metrics">
            {strategy ? <>
                <div className="trade-account-counts">
                    <TradeCounts positions={positions}/>
                    {!!positions.length && <div className="trade-counts">
                        <b data-direction="up">↑ {values.filter(v => v.profit > 0).length}</b>
                        <b data-direction="down">↓ {values.filter(v => v.profit < 0).length}</b>
                    </div>}
                </div>
                <span>{tr('profit')} {profit(funds.profit, funds.deposit)}</span>
                <span>{tr('fee')} <b>{format(values.reduce((sum, item) => sum + item.fee, 0))}</b></span>
            </> : <small className="trade-no-strategy">–</small>}
        </div>
        <div className="trade-metrics">
            <span>{tr('available')} <b className="trade-cash">{format(funds.available)}</b></span>
            <span>{tr('value')} <b>{format(account.balEvalAmt)}</b></span>
            <span>{tr('total')} <b>{format(funds.total)}</b></span>
        </div>
        <div className="trade-actions">
            <button className="modal-action-submit" onClick={() => select('stocks')}>{tr('item')}</button>
            {!!positions.length && <button className="modal-action-cancel" onClick={() => select('transactions')}>{tr('s_tx')}</button>}
            {strategy && <div className="trade-memo-actions">
                <button className="modal-action-cancel" onClick={() => select('memo')}>{tr('memo_btn')}</button>
                {strategy.memo?.trim() && <button className="modal-action-cancel"
                    aria-label={tr('viewMemo')} onClick={() => setViewingMemo(true)}><Eye size={16}/></button>}
            </div>}
            {viewingMemo && <ConfirmModal className="trade-memo-viewer" title={account.accountName + ' · ' + tr('memo_btn')}
                description={strategy?.memo} options={[{label: t('common:close'), value: 'close'}]}
                onClose={closeMemo} onSelect={closeMemo}/>}
        </div>
    </article>;
}

function SellPrice({row, rule}: {row: Position; rule: Rule}) {
    const {format, tr} = useTradeLabels();
    if (rule.type === 'STOP_LOSS') return <div className="trade-target">
        <span>{tr(rule.type)}</span>
        <b>{format(Number(rule.subValue2))}{rule.subValue1 === 'RATE' ? '%' : ' KRW'}</b>
    </div>;
    const {price, fromBuy, fromClose} = sellTarget(row, rule);
    const percent = (rate: number) => (rate > 0 ? '+' : '') + format(rate) + '%';
    const target = rule.type === 'UP_RATE_ON_BUY_PRICE';
    return <div className="trade-target">
        <TradeHelp field={target ? 'targetPrice' : 'limitPrice'}
            label={target ? tr('targetPrice') + ' (' + percent(Number(rule.subValue1)) + ')' : undefined}/>
        <b data-direction={fromBuy ? fromBuy > 0 ? 'up' : 'down' : undefined}>
            {format(price)}{fromBuy !== null && ' (' + percent(fromBuy) + ')'}
        </b>
        {fromClose !== null && <small>{tr('fromClose')} {percent(fromClose)}</small>}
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
        <TradeCounts positions={rows.map(item => item.row)}/>
        <span className="trade-counts">
            {totals.up > 0 && <b data-direction="up">↑ {totals.up}</b>}
            {totals.down > 0 && <b data-direction="down">↓ {totals.down}</b>}
        </span>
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

function TradeDetails({favorites, selection, request, syncedId, saving, onCancel}: {favorites: string[]; saving: boolean; onCancel: () => void; selection: Selection; syncedId?: number; request: (change: Change) => void}) {
    const {account, strategy, view} = selection;
    const {tr, t, format, profit, name} = useTradeLabels();
    const [stocks, setStocks] = useState<Instrument[]>([]);
    const [memo, setMemo] = useState(strategy?.memo ?? '');
    const [state, setState] = useState<'pending' | 'failed' | 'ready'>('pending');
    const [finished, setFinished] = useState(false);
    const [formVersion, setFormVersion] = useState(0);
    const [draft, setDraft] = useState<{initial: Conditions; editing?: Instrument}>({initial: emptyConditions});
    const [level, setLevel] = useState(levels[0]);
    const editor = useRef<HTMLDetailsElement>(null);
    const top = useRef<HTMLDivElement>(null);
    const funds = balance(account);
    const positions = strategy?.positions ?? [];
    const [finishedOrder, setFinishedOrder] = useState<FinishedOrder>('rate');
    const {active, closed, all} = groupPositions(positions, account, finishedOrder);
    const sellSelect = (value: string, label: string, onChange: (value: string) => void) =>
        <div className="trade-level">
            <TradeHelp field="sellLevel" iconOnly/>
            <CustomSelect portal portalWidthBoundaryRef={top} className="trade-sell-select" dropdownClassName="trade-sell-options"
            ariaLabel={tr(label)} value={value} options={levels.map(key => ({value: key, label: tr(key)}))} onChange={onChange}/>
        </div>;
    useEffect(() => {
        const controller = new AbortController();
        const {signal} = controller;
        const load = async () => {
            if (view === 'stocks') setStocks(await manualTrade.stocks(signal));
            if (!signal.aborted) setState('ready');
        };
        load().catch(() => { if (!signal.aborted) setState('failed'); });
        return () => controller.abort();
    }, [view, strategy]);
    const sell = (rows: Position[], sellLevel: string) => request({
        title: tr(sellLevel), details: [account.accountName, ...rows.map(name)], path: 'sell',
        body: {psId: strategy?.psId, sbses: rows.map(row => ({id: row.id, sellDate: row.sellDate || null, sellLevel}))},
    });
    const apply = (stock: Instrument, form: Conditions) => request({
        title: draft.editing ? t('common:edit') : tr('add'), path: 'strategy',
        details: [account.accountName, stock.name + ' · ' + stock.stocksNo, format(form.budget) + ' KRW',
            form.buyDate + ' → ' + (form.sellDate || '–'), ...[...form.buyConditions, ...form.sellConditions].map(rule =>
                [tr(rule.type), rule.subValue1 && (rule.type === 'STOP_LOSS' || rule.subValue1.startsWith('BUY_')) ? tr(rule.subValue1) : rule.subValue1, rule.subValue2].join(' '))],
        body: {...form, sellConditions: form.sellConditions.map(sellPayload), sellDate: form.sellDate || null, brokerageApiId: account.id, stocksId: stock.id, modify: draft.editing ? 'Y' : 'N'},
    });
    if (view === 'memo') return <div className="trade-stack trade-memo-editor">
        <textarea readOnly={saving} aria-label={tr('memo_btn')} value={memo} maxLength={10000} onChange={e => setMemo(e.target.value)}/>
        <div className="trade-line">
            <button className="modal-action-cancel" disabled={saving} onClick={onCancel}>{t('common:cancel')}</button>
            <button className="modal-action-submit" disabled={saving || !strategy} onClick={() => request({title: tr('memo_btn'), details: [account.accountName],
                path: 'memo', body: {psId: strategy?.psId, memo}})}>{t('common:save')}</button>
        </div>
    </div>;
    return <>
        {view === 'transactions' && strategy ? <ManualTransactions account={account} strategy={strategy}/> :
        state === 'pending' ? <StockLoadingIndicator title={tr('title')} iconOnly/> :
            <div className="trade-stack trade-scroll" ref={top}>
                {state === 'failed' && <p role="alert">{t('stockAnalysis.connection.failed')}</p>}
                {view === 'stocks' && <>
                    {state === 'ready' && <details ref={editor} className="trade-editor">
                        <summary><ChevronRight size={16}/>{tr('tradeConditions')}</summary>
                        <ManualTradeForm favorites={favorites} key={formVersion} {...draft} instruments={stocks} onApply={apply}
                            onReset={() => {
                                setDraft({initial: emptyConditions});
                                setFormVersion(v => v + 1);
                                if (editor.current) editor.current.open = false;
                            }}/>
                    </details>}
                    <div className="trade-card trade-allocations">
                        <AllocationRow rows={active}/>
                        {finished && <AllocationRow rows={all} funds={funds}/>}
                    </div>
                    <div className="trade-line trade-toolbar">
                        <div className="trade-line"><span>{tr('show_finished')}</span>
                            <ToggleSwitch checked={finished} onChange={setFinished} label={tr('show_finished')}/>
                        </div>
                        {finished && <CustomSelect portal className="trade-finished-order" ariaLabel={t('stockAnalysis.trends.rank')}
                            value={finishedOrder} onChange={value => setFinishedOrder(value === 'sellDate' ? 'sellDate' : 'rate')}
                            options={[{value: 'rate', label: tr('finishedRate')}, {value: 'sellDate', label: tr('finishedDate')}]}/>}
                        {!!active.length && <div className="trade-line trade-batch">
                            {sellSelect(level, 'batch', setLevel)}
                            <button className="modal-action-cancel" onClick={() => sell(active.map(item => item.row), level)}>{tr('batch')}</button>
                        </div>}
                    </div>
                    {(finished ? all : active).map(({row, profit: gain}) => {
                        const initial = conditionsFor(row);
                        const edit = (copy: boolean) => {
                            if (!initial) return;
                            setFormVersion(v => v + 1);
                            if (editor.current) editor.current.open = true;
                            setDraft(copy ? {initial: {...initial, ...copyTradeDates()}} : {initial, editing: {
                                id: row.stocksId, stocksNo: row.stocksNo, name: name(row),
                            }});
                            top.current?.scrollTo({top: 0});
                        };
                        const card = <article className="trade-card trade-position" data-running={row.status === 'RUNNING'} data-finished={row.status === 'FINISH'}>
                            <header className="trade-line">
                                <TradePriceViews row={row} buyDay={initial?.buyDate || row.buyDate}
                                    sellDay={initial?.sellDate || row.sellDate || row.endSellDate?.slice(0, 10)}/>
                                <strong>{name(row)}</strong>
                                <StockExternalLinks market="KR" symbol={row.stocksNo}/>
                                <StockDetails row={row}/>
                                {profit(gain, row.buyTtP)}
                            </header>
                            <div className="trade-metrics">
                                <span><TradeHelp field="allocationPair"/> <b>{format(row.assignedTtP)} / {format(allocationPurchase(row))}</b></span>
                                {syncedId === row.id && <small role="status" className="trade-synced">{tr('syncDone')}</small>}
                                {strategy && row.assignedTtP != null && row.buyTtP > row.assignedTtP &&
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
                                {initial?.sellConditions.map(rule => <SellPrice key={rule.type} row={row} rule={rule}/>)}
                            </div>
                            <div className="trade-metrics">{([['buyOp', row.op], ['cp', row.lastP], ['buy', averageBuyPrice(row), row.buyTtVol],
                                ['sellPrice', Math.floor(row.sellTtP / row.sellTtVol) || 0, row.sellTtVol]] as const).map(([key, price, volume]) =>
                                <span key={key}>{tr(key)} <b>{price ? format(price) : '–'} {volume ? '(' + format(volume) + ')' : ''}</b></span>)}</div>
                            <div className="trade-metrics">{([['buyStart', row.startBuyDate], ['buyEnd', row.endBuyDate], ['sellStart', row.startSellDate],
                                ['sellEnd', row.endSellDate]] as const).map(([key, date]) =>
                                <span key={key}>{tr(key)} <b>{date?.replace('T', ' ') || '–'}</b></span>)}</div>
                            <div className="trade-actions">
                                <small>{row.buyDate} → {row.sellDate || '–'}</small>
                                {row.status !== 'FINISH' && <>
                                    {sellSelect(row.sellLevel || levels[0], 'orderStrategy', value => sell([row], value))}
                                    <button className="modal-action-cancel" disabled={!initial} onClick={() => edit(false)}>{t('common:edit')}</button>
                                </>}
                                <button className="modal-action-cancel" disabled={!initial} onClick={() => edit(true)}>{tr('copy')}</button>
                            </div>
                        </article>;
                        return <Fragment key={row.id}>
                            {row === closed[0]?.row && <div className="trade-finished-divider">
                                {tr('s_finish')} ({format(closed.length)})
                            </div>}
                            {card}
                        </Fragment>;
                    })}
                </>}
            </div>}
    </>;
}

export default function ManualTrade({visible, favorites}: {favorites: string[]; visible: boolean}) {
    const {t, tr} = useTradeLabels();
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
        manualTrade.portfolio(controller.signal).then(result => {
            if (controller.signal.aborted) return;
            setPortfolio(result);
            setSelected(previous => {
                const account = result.accounts.find(item => item.id === previous?.account.id);
                if (!account || !previous) return undefined;
                return {...previous, account, strategy: result.strategies.find(item => item.brokerageApiId === account.id)};
            });
        }).catch(reason => {
            if (!controller.signal.aborted) setError(reason.message === '409' ? 'settings' : reason.message === '401' ? 'auth' : 'failed');
        });
        return () => controller.abort();
    }, [revision]);
    useEffect(() => {
        if (syncedId === undefined) return;
        const timer = window.setTimeout(() => setSyncedId(undefined), SYNC_FEEDBACK_MS);
        return () => window.clearTimeout(timer);
    }, [syncedId]);
    const returnToAccounts = useCallback(() => {
        setSyncedId(undefined);
        setSelected(undefined);
        setError('');
    }, []);
    useStockBackShortcut(visible && !!selected && !change && !saving, returnToAccounts);
    const refresh = () => {setSyncedId(undefined); setPortfolio(undefined); setError(''); setRevision(value => value + 1);};
    const save = async (change: Change) => {
        if (writing.current) return;
        const controller = new AbortController();
        writing.current = controller;
        setSaving(true);
        try {
            const result = await manualTrade.update(change.path, change.body, controller.signal);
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
            } else if (change.path.startsWith('stop/')) {
                if (result.status !== 'STOP' || change.path !== `stop/${result.psId}`) throw new Error('failed');
                setPortfolio(current => current && {...current, strategies: current.strategies.map(strategy =>
                    strategy.psId === result.psId ? {...strategy, status: 'STOP'} : strategy)});
                setError('');
            } else {
                if (change.path === 'memo') setSelected(undefined);
                refresh();
            }
            closeChange();
        } catch (reason) {
            if (controller.signal.aborted) return;
            const code = reason instanceof Error ? reason.message : '';
            if (change.path === 'sync-purchase') {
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
    return <section className="manual-trade trade-stack stock-market-colors" data-market="KR">
        <header className="stock-history-heading">
            <h2>{selected ? <button className="settings-icon-button" aria-label={t('common:back')} aria-keyshortcuts="Meta+ArrowLeft Control+ArrowLeft"
                disabled={saving} onClick={returnToAccounts}><ArrowLeft size={17}/></button> : <WalletCards size={18}/>}
                {selected?.view === 'memo' ? tr('memo_btn') : selected?.view === 'transactions' ? tr('s_tx') : tr('title')}
            </h2>
            {selected && <div className="trade-header-account">
                <AccountSummary account={selected.account}/>
                {selected.view === 'stocks' && <button type="button" className="modal-action-cancel" onClick={() => setChange({
                    title: tr('update_asset'), path: `assets/${selected.account.id}`, details: [selected.account.accountName],
                })}>{tr('update_asset')}</button>}
            </div>}
            <button className="settings-icon-button" aria-label={t('common:refresh')} disabled={saving} onClick={refresh}><RefreshCw size={16}/></button>
        </header>
        {error && <p role="alert">{t(`stockAnalysis.connection.${error}`)}</p>}
        {!portfolio && !error && <StockLoadingIndicator title={tr('title')} iconOnly/>}
        {portfolio && (selected ? <TradeDetails favorites={favorites} onCancel={returnToAccounts} syncedId={syncedId} selection={selected}
            saving={saving} request={next => next.path === 'memo' ? void save(next) : setChange(next)}/> :
            portfolio.accounts.length ? <div className="trade-stack trade-scroll">{portfolio.accounts.map(account => <AccountCard key={account.id} account={account}
                strategy={portfolio.strategies.find(item => item.brokerageApiId === account.id)} open={setSelected} request={setChange}/>)}</div>
                : <p>{t('stockAnalysis.radarNoResults')}</p>)}
        {change && <ConfirmModal title={change.title} details={change.details} loading={saving} loadingValue="apply"
            loadingLabel={change.path === 'sync-purchase' ? tr('syncSaving') : undefined}
            description={syncError} actionLayout="horizontal"
            options={syncError ? [{value: 'cancel', label: t('common:close')}] : [{value: 'cancel', label: t('common:cancel')}, {value: 'apply', label: change.path.startsWith('stop/') ? tr('stopSession') : t('common:confirm'), variant: 'primary'}]}
            onClose={closeChange} onSelect={value => value === 'apply' ? void save(change) : closeChange()}/>}
    </section>;
}
