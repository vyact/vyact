import {useEffect, useState} from 'react';
import {ExternalLink, Landmark} from 'lucide-react';
import AccountEditor from './AccountEditor';
import {type Account, type AccountView, brokerSites} from './brokerages';
import AccountHistory from './AccountHistory';
import {balance} from '../../services/manualTrade';
import {stockRequest} from '../../services/vyvowStock';
import ConfirmModal from '../common/ConfirmModal/ConfirmModal';
import ToggleSwitch from '../common/ToggleSwitch/ToggleSwitch';
import StockLoadingIndicator from './StockLoadingIndicator';
import {tradeMemoText} from './tradeMemoText';
import {useTradeLabels} from './useTradeLabels';
import './ManualTrade.css';

type Change = {details: string[]; path: string; body?: {brokerageId: number; test: boolean; enabled: boolean}};

export default function StockAccounts() {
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
    if (view) return <section className="manual-trade trade-stack">
        <h2><button className="modal-action-cancel" disabled={saving} onClick={close}>{tr('accounts')}</button>
            {view.account?.accountName} · {view.mode === 'edit' ? t('common:edit') : tr(view.mode === 'add' ? 'addAccount' : view.mode === 'memo' ? 'memo_btn' : 'history')}
        </h2>
        {failure}
        {view.mode === 'history' ? <AccountHistory account={rows?.find(row => row.id === view.account.id) ?? view.account}
            refresh={() => load({...query})}/> : <AccountEditor view={view} cancel={close} save={save} busy={saving}/>}
    </section>;
    const busy = saving || (!rows && !error);
    return <section className="manual-trade trade-stack">
        <h2><Landmark size={18}/>{tr('accounts')}</h2>
        <form className="trade-line" onSubmit={event => {
            event.preventDefault();
            load({...query, searchVal: search.trim()});
        }}>
            <div className="trade-form"><input type="search" aria-label={tr('accountSearch')} placeholder={tr('accountSearch')}
                maxLength={200} value={search} onChange={event => setSearch(event.target.value)}/></div>
            <ToggleSwitch checked={query.includeTest} label={tr('includeTest')} disabled={saving}
                onChange={includeTest => load({includeTest, searchVal: search.trim()})}/>{tr('includeTest')}
            <button className="modal-action-submit" disabled={busy}>{t('stockAnalysis.trends.search')}</button>
            <button type="button" className="modal-action-cancel" disabled={busy || !rows} onClick={() => setView({mode: 'add'})}>{tr('addAccount')}</button>
            <button type="button" className="modal-action-cancel" disabled={busy || !rows}
                onClick={() => setChange({path: 'stock/accounts/assets', details: [tr('allAssets')]})}>{tr('allAssets')}</button>
        </form>
        {failure}
        {!rows && !error && <StockLoadingIndicator title={tr('accounts')} iconOnly/>}
        {rows && <div className="trade-scroll trade-stack">
            {!rows.length && <small>{tr('noAccounts')}</small>}
            {rows.map(row => {
                const totals = balance(row);
                return <article key={row.id} className="trade-card trade-account">
                    <div><small>{row.adminUser.loginId} {row.adminUser.name && '(' + row.adminUser.name + ')'}</small>
                        {Object.keys(brokerSites).includes(row.type) ? <a className="broker-site" href={brokerSites[row.type]} target="_blank" rel="noopener noreferrer">
                            {row.id} / {tr(row.type)} <ExternalLink size={13}/></a> : row.type}<strong>{row.accountName}</strong><b>{row.account}</b>
                        {row.expireDate && <small>{tr('expires')} {row.expireDate}</small>}
                        {row.feeRate != null && <small>{tr('fee')} {row.feeRate}%</small>}
                        {row.memo && <details><summary>{tr('memo_btn')}</summary>{tradeMemoText(row.memo)}</details>}
                    </div>
                    <div><span>{tr('netDeposit')} <b>{format(totals.deposit)}</b></span>
                        <span>{tr('withdrawable')} <b>{format(row.outAbleAmt)}</b></span>
                        <span>{tr('available')} <b>{format(row.ordAbleAmt)}</b></span></div>
                    <div><span>{tr('value')} <b>{format(row.balEvalAmt)}</b></span>
                        <span>{tr('total')} <b>{format(totals.total)}</b></span>
                        {profit(totals.profit, totals.deposit)}</div>
                    <div className="trade-actions">
                        {(['isTest', 'isActive'] as const).map(key => <span key={key} className="trade-line">
                            <ToggleSwitch label={tr(key)} checked={row[key] === 'Y'} disabled={saving} onChange={enabled => setChange({
                                path: 'stock/accounts/switch', body: {brokerageId: row.id, test: key === 'isTest', enabled},
                                details: [row.accountName, row.account, tr(key) + ' → ' + tr(enabled ? 'onState' : 'offState')],
                            })}/>{tr(key)}</span>)}
                        {row.isTest === 'N' && <button className="modal-action-cancel" disabled={saving}
                            onClick={() => setChange({path: 'stock/manual/assets/' + row.id, details: [row.accountName, row.account, tr('update_asset')]})}>{tr('update_asset')}</button>}
                        <button className="modal-action-cancel" onClick={() => setView({mode: 'memo', account: row})}>{tr('memo_btn')}</button>
                        <button className="modal-action-cancel" onClick={() => setView({mode: 'edit', account: row})}>{t('common:edit')}</button>
                        {row.isTest === 'N' && <button className="modal-action-cancel" onClick={() => setView({mode: 'history', account: row})}>{tr('history')}</button>}
                    </div>
                </article>;
            })}
        </div>}
        {change && <ConfirmModal title={tr('accounts')} details={change.details} loading={saving} loadingValue="apply"
            options={[{value: 'cancel', label: t('common:cancel')}, {value: 'apply', label: t('common:confirm'), variant: 'primary'}]}
            onClose={() => setChange(undefined)} onSelect={value => value === 'apply' ? void apply(change) : setChange(undefined)}/>}
    </section>;
}
