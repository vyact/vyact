import {lazy, Suspense, useState} from 'react';
import CustomSelect from '../CustomSelect/CustomSelect';
import ToggleSwitch from '../common/ToggleSwitch/ToggleSwitch';
import {brokerSites, type AccountView} from './brokerages';
import {localTradeDay} from '../../services/manualTrade';
import {tradeMemoHtml} from './tradeMemoText';
import {useTradeLabels} from './useTradeLabels';

const MemoEditor = lazy(() => import('../MemoModal/MemoModal').then(module => ({default: module.MemoEditor})));

export default function AccountEditor({view, cancel, save, busy}: {
    view: AccountView; cancel: () => void; save: (path: 'save' | 'memo', body: Record<string, unknown>) => void; busy: boolean;
}) {
    const {tr, t} = useTradeLabels();
    const row = view.account;
    const [type, setType] = useState(row?.type ?? 'LS');
    const [flags, setFlags] = useState({isActive: row?.isActive === 'Y', isTest: row?.isTest === 'Y'});
    const [initialHtml] = useState(() => tradeMemoHtml(row?.memo ?? ''));
    if (view.mode === 'memo') return <div className="trade-stack trade-memo-editor" inert={busy}>
        <Suspense><MemoEditor initialHtml={initialHtml} maxHtmlLength={10000} onCancel={cancel}
            onSave={memo => save('memo', {id: view.account.id, memo})}/></Suspense>
    </div>;
    return <form className="trade-form trade-scroll" inert={busy} autoComplete="off" onSubmit={event => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const read = (name: string) => String(fields.get(name)).trim();
        save('save', {id: row?.id, type, account: read('account'), accountName: read('accountName'),
            feeRate: Number(read('feeRate')), expireDate: read('expireDate'), appKey: read('appKey'), appSecret: read('appSecret'),
            isTest: flags.isTest ? 'Y' : 'N', isActive: flags.isActive ? 'Y' : 'N'});
    }}>
        <div className="trade-card trade-columns">
            <label>{tr('broker')}<CustomSelect portal ariaLabel={tr('broker')} value={type} onChange={setType}
                options={Object.keys(brokerSites).map(value => ({value, label: tr(value)}))}/></label>
            <label>{tr('account')}<input required pattern=".*\S.*" name="account" defaultValue={row?.account}/></label>
            <label>{tr('alias')}<input required pattern=".*\S.*" name="accountName" defaultValue={row?.accountName}/></label>
            <label>{tr('fee')} (%)<input required name="feeRate" type="number" min="0" step="any" defaultValue={row?.feeRate}/></label>
            {(['appKey', 'appSecret'] as const).map(key => <label key={key}>{tr(key)}
                <input name={key} type="password" autoComplete="new-password" required={!row} placeholder={row ? tr('keepKey') : undefined}/>
            </label>)}
            <label>{tr('expires')}<input required name="expireDate" type="date" defaultValue={row?.expireDate || localTradeDay()}/></label>
            <div className="trade-line">{(['isTest', 'isActive'] as const).map(key => <span key={key} className="trade-line" data-account-flag={key}>
                <ToggleSwitch checked={flags[key]} label={tr(key)} onChange={enabled => setFlags({...flags, [key]: enabled})}/>{tr(key)}
            </span>)}</div>
        </div>
        <div className="trade-line trade-submit"><button type="button" className="modal-action-cancel" onClick={cancel}>{t('common:cancel')}</button>
            <button className="modal-action-submit">{t('common:save')}</button></div>
    </form>;
}
