import {StockAccountsIcon} from './stockMenuIcons';
import {useEffect, useState} from 'react';
import {ExternalLink} from 'lucide-react';
import AccountEditor from './AccountEditor';
import {type Account, type AccountView, brokerSites} from './brokerages';
import AccountHistory from './AccountHistory';
import AccountRecovery from './AccountRecovery';
import {balance} from '../../services/manualTrade';
import {stockRequest} from '../../services/vyvowStock';
import ConfirmModal from '../common/ConfirmModal/ConfirmModal';
import ToggleSwitch from '../common/ToggleSwitch/ToggleSwitch';
import StockLoadingIndicator from './StockLoadingIndicator';
import TradeBackButton from './TradeBackButton';
import TradeMemoActions from './TradeMemoActions';
import {TradeHelp} from './TradeStockDetails';
import useStockBackShortcut from './useStockBackShortcut';
import {useTradeLabels} from './useTradeLabels';
import './ManualTrade.css';

type Change = {details: string[]; path: string; body?: {brokerageId: number; test: boolean; enabled: boolean}};

export default function StockAccounts({visible}: {visible: boolean}) {
    const {t, tr, format, profit} = useTradeLabels();
    const [view, setView] = useState<AccountView>();
    const [search, setSearch] = useState('');
    const [query, setQuery] = useState({searchVal: '', includeTest: false});
    const [rows, setRows] = useState<Account[]>();
    const [error, setError] = useState('');
    const [change, setChange] = useState<Change>();
    const [saving, setSaving] = useState(false);
    const connectionError = (reason: unknown) => reason instanceof Error && reason.message === '401' ? 'auth'
        : reason instanceof Error && reason.message === '409' ? 'settings' : 'failed';

    useEffect(() => {
        const controller = new AbortController();
        stockRequest<Account[]>('stock/accounts', 'POST', controller.signal, query).then(data => {
            if (!controller.signal.aborted) setRows(data);
        }).catch(reason => {
            if (!controller.signal.aborted) setError(connectionError(reason));
        });
        return () => controller.abort();
    }, [query]);

    function load(next: typeof query) {
        setRows(undefined);
        setError('');
        setQuery(next);
    }

    async function apply(action: Change) {
        setSaving(true);
        try {
            await stockRequest(action.path, action.body ? 'PUT' : 'POST', new AbortController().signal, action.body);
            load({...query});
        } catch (reason) {
            setError(connectionError(reason));
        } finally {
            setSaving(false);
            setChange(undefined);
        }
    }

    const close = () => {setView(undefined); setError('');};
    useStockBackShortcut(visible && !!view && !saving, close);

    async function save(path: 'save' | 'memo', body: Record<string, unknown>) {
        setSaving(true);
        try {
            await stockRequest('stock/accounts/' + path, 'POST', new AbortController().signal, body);
            close();
            load({...query, includeTest: query.includeTest || body.isTest === 'Y'});
        } catch (reason) {
            setError(reason instanceof Error && reason.message === '412' ? 'duplicateAccount' : connectionError(reason));
        } finally {
            setSaving(false);
        }
    }
    const failure = error && <p role="alert">{error === 'duplicateAccount' ? tr(error) : t('stockAnalysis.connection.' + error)}</p>;
    if (view) return <section className="manual-trade trade-stack stock-market-colors" data-market="KR">
        <header className="stock-history-heading">
            <h2><TradeBackButton disabled={saving} onBack={close}/>{tr('accounts')}</h2>
            <div className="trade-header-account">
                <strong>{view.account && view.account.accountName + ' · '}
                    {view.mode === 'edit' ? t('common:edit') : tr(view.mode === 'add' ? 'addAccount' : view.mode === 'memo' ? 'memo_btn' : 'history')}
                </strong>
            </div>
        </header>
        {failure}
        {view.mode === 'history' ? <AccountHistory account={rows?.find(row => row.id === view.account.id) ?? view.account}
            refresh={() => load({...query})}/> : <AccountEditor view={view} cancel={close} save={save} busy={saving}/>}
    </section>;
    const busy = saving || (!rows && !error);
    return <section className="manual-trade trade-stack stock-market-colors" data-market="KR">
        <form className="trade-line brokerage-toolbar" onSubmit={event => {
            event.preventDefault();
            load({...query, searchVal: search.trim()});
        }}>
            <h2><StockAccountsIcon size={18}/>{tr('accounts')}</h2>
            <div className="trade-form"><input type="search" aria-label={tr('accountSearch')} placeholder={tr('accountSearch')}
                maxLength={200} value={search} onChange={event => setSearch(event.target.value)}/></div>
            <button className="modal-action-cancel" disabled={busy}>{t('stockAnalysis.trends.search')}</button>
            <span className="trade-line">{tr('includeTest')}
                <ToggleSwitch checked={query.includeTest} label={tr('includeTest')} disabled={saving}
                    onChange={includeTest => load({includeTest, searchVal: search.trim()})}/>
            </span>
            <div className="trade-line">
                <button type="button" className="modal-action-cancel" disabled={busy || !rows}
                    onClick={() => setChange({path: 'stock/accounts/assets', details: [tr('allAssets')]})}>{tr('allAssets')}</button>
                <button type="button" className="modal-action-submit" disabled={busy || !rows} onClick={() => setView({mode: 'add'})}>{tr('addAccount')}</button>
            </div>
        </form>
        {failure}
        {!rows && !error && <StockLoadingIndicator title={tr('accounts')} iconOnly/>}
        {rows && <div className="trade-scroll trade-stack">
            {!rows.length && <small>{tr('noAccounts')}</small>}
            {rows.map(row => {
                const totals = balance(row);
                return <article key={row.id} className="trade-card trade-account brokerage-card">
                    <div>
                        <strong>{row.accountName}</strong>
                        <span className="trade-line">{row.account}
                            {Object.keys(brokerSites).includes(row.type) ? <span className="brokerage-site">
                                <TradeHelp field="broker" label={tr(row.type)} help={tr(row.type + 'Help')} iconOnly/>
                                <a className="broker-site" href={brokerSites[row.type]} target="_blank" rel="noopener noreferrer">
                                    {row.id} / {tr(row.type)} <ExternalLink size={13}/>
                                </a>
                            </span> : row.type}
                        </span>
                        <small>{row.adminUser.loginId} {row.adminUser.name && '(' + row.adminUser.name + ')'}</small>
                        <small className="trade-line">
                            {row.expireDate && <span>{tr('expires')} {row.expireDate}</span>}
                            {row.feeRate != null && <span>{tr('fee')} {row.feeRate}%</span>}
                        </small>
                    </div>
                    <div className="trade-metrics">
                        <span>{tr('netDeposit')} <b>{format(totals.deposit)}</b></span>
                        <span>{tr('withdrawable')} <b>{format(row.outAbleAmt)}</b></span>
                        <span><TradeHelp field="available"/><b>{format(row.ordAbleAmt)}</b></span>
                    </div>
                    <div className="trade-metrics">
                        <span><TradeHelp field="value"/><b>{format(row.balEvalAmt)}</b></span>
                        <span><TradeHelp field="total"/><b>{format(totals.total)}</b></span>
                        <span className="brokerage-profit">{tr('profit')}{profit(totals.profit, totals.deposit)}</span>
                        <AccountRecovery funds={totals}/>
                    </div>
                    <div className="brokerage-switches">
                        {(['isTest', 'isActive'] as const).map(key => <span key={key} className="trade-line" data-account-flag={key}>
                            {tr(key)}<ToggleSwitch label={tr(key)} checked={row[key] === 'Y'} disabled={saving} onChange={enabled => setChange({
                                path: 'stock/accounts/switch', body: {brokerageId: row.id, test: key === 'isTest', enabled},
                                details: [row.accountName, row.account, tr(key) + ' → ' + tr(enabled ? 'onState' : 'offState')],
                            })}/></span>)}
                    </div>
                    <div className="trade-actions">
                        {row.isTest === 'N' && <button className="modal-action-submit" disabled={saving}
                            onClick={() => setChange({path: 'stock/manual/assets/' + row.id, details: [row.accountName, row.account, tr('update_asset')]})}>{tr('update_asset')}</button>}
                        <button className="modal-action-cancel" onClick={() => setView({mode: 'edit', account: row})}>{t('common:edit')}</button>
                        {row.isTest === 'N' && <button className="modal-action-cancel" onClick={() => setView({mode: 'history', account: row})}>{tr('history')}</button>}
                        <TradeMemoActions name={row.accountName} memo={row.memo} onEdit={() => setView({mode: 'memo', account: row})}/>
                    </div>
                </article>;
            })}
        </div>}
        {change && <ConfirmModal actionLayout="horizontal" title={tr('accounts')} details={change.details} loading={saving} loadingValue="apply"
            options={[{value: 'cancel', label: t('common:cancel')}, {value: 'apply', label: t('common:confirm'), variant: 'primary'}]}
            onClose={() => setChange(undefined)} onSelect={value => value === 'apply' ? void apply(change) : setChange(undefined)}/>}
    </section>;
}
