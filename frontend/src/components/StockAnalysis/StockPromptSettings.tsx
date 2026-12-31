import {useState} from 'react';
import {MessageSquareText, Plus, Settings} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {assertOk} from '../../utils/apiError';
import StockPromptList, {type StockPrompt} from './StockPromptList';
import HelpIcon from '../common/HelpIcon';
import {Tooltip} from '../common/Tooltip/Tooltip';
import ConfirmModal from '../common/ConfirmModal/ConfirmModal';

const endpoint = '/api/stock-analysis/common-prompt';

export default function StockPromptSettings() {
    const {t} = useTranslation(['main', 'settings', 'common']);
    const [items, setItems] = useState<StockPrompt[] | null>(null);
    const [editing, setEditing] = useState<StockPrompt | null>(null);
    const [removing, setRemoving] = useState<StockPrompt | null>(null);
    const [pending, setPending] = useState(false);
    const [failed, setFailed] = useState(false);
    const canSave = Boolean(editing?.title.trim() && editing.text.trim());
    const hint = t('stockAnalysis.discussion.commonPromptHint');
    const title = t('stockAnalysis.discussion.commonPrompt');
    const add = t('settings:promptProcessing.addCustom');
    const cancel = {label: t('common:cancel'), value: 'cancel'};
    const back = () => {
        setFailed(false);
        if (editing) setEditing(null);
        else if (removing) setRemoving(null);
        else setItems(null);
    };

    const sync = async (next?: StockPrompt[]) => {
        setPending(true);
        setFailed(false);
        try {
            if (next === undefined) {
                const response = await assertOk(await fetch(endpoint, {cache: 'no-store'}));
                const data = await response.json();
                if (!Array.isArray(data.items)) throw new Error('Invalid stock prompts');
                setItems(data.items);
            } else {
                await assertOk(await fetch(endpoint, {
                    method: 'PUT', headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({items: next}),
                }));
                setItems(next);
                setEditing(null);
                setRemoving(null);
            }
        } catch {
            setFailed(true);
        } finally {
            setPending(false);
        }
    };

    const save = () => {
        if (!items || !editing || !canSave) return;
        const entry = {...editing, title: editing.title.trim(), text: editing.text.trim()};
        const index = items.findIndex(item => item.id === entry.id);
        const next = [...items];
        next[index < 0 ? items.length : index] = entry;
        void sync(next);
    };

    const error = failed && <p role="alert">{t('networkError.requestFailed')}</p>;
    const modal = {actionLayout: 'horizontal' as const, loading: pending, onClose: back};
    if (editing) return <ConfirmModal {...modal} className="stock-prompt-settings" title={items?.some(row => row.id === editing.id) ? t('common:edit') : add}
        options={[cancel, {label: t('common:save'), value: 'save', variant: 'primary', disabled: !canSave}]} loadingValue="save"
        onSelect={action => action === 'save' ? save() : back()}>
        <label>{t('settings:promptProcessing.title')}
            <input type="text" required autoFocus maxLength={120} disabled={pending} value={editing.title}
                onChange={event => setEditing({...editing, title: event.target.value})}/>
        </label>
        <label>{t('settings:promptProcessing.content')}
            <textarea required rows={9} maxLength={4000} disabled={pending} value={editing.text}
                onChange={event => setEditing({...editing, text: event.target.value})}/>
        </label>
        {error}
    </ConfirmModal>;
    if (removing && items) return <ConfirmModal {...modal} title={t('settings:promptProcessing.deleteCustom')}
        description={removing.title || removing.text} loadingValue="delete"
        options={[cancel, {label: t('common:delete'), value: 'delete', variant: 'danger'}]}
        onSelect={action => action === 'delete' ? sync(items.filter(item => item.id !== removing.id)) : back()}>
        {error}
    </ConfirmModal>;

    return <>
        <button type="button" className="stock-discussion-header-action" aria-label={title}
                aria-haspopup="dialog" disabled={pending} onClick={() => sync()}>
            <Settings size={18} aria-hidden="true"/>
        </button>
        {(items || pending || failed) && <ConfirmModal {...modal} title={title} className="stock-prompt-settings stock-prompt-browser"
            titlePrefix={<Tooltip content={hint} multiline><HelpIcon aria-label={hint}/></Tooltip>}
            titleAction={items && <button type="button" className="stock-prompt-add" disabled={pending}
                onClick={() => setEditing({id: crypto.randomUUID(), title: '', text: '', enabled: true})}>
                <Plus size={16}/>{add}</button>}
            loadingValue="retry" loadingLabel={items ? undefined : t('common:loading')}
            options={items ? [{label: t('common:close'), value: 'close'}] :
                [cancel, {label: t('common:retry'), value: 'retry', variant: 'primary'}]}
            onSelect={action => action === 'retry' ? sync() : back()}>
            {items?.length === 0 && <div className="stock-prompt-empty">
                <MessageSquareText size={32} strokeWidth={1.5} aria-hidden="true"/>
                <p>{t('stockAnalysis.discussion.commonPromptEmpty')}</p>
            </div>}
            {!!items?.length && <StockPromptList items={items} disabled={pending} onChange={sync} onEdit={setEditing} onDelete={setRemoving}/>}
            {error}
        </ConfirmModal>}
    </>;
}
