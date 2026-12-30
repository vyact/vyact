import {useState} from 'react';
import {Eye} from 'lucide-react';
import ConfirmModal from '../common/ConfirmModal/ConfirmModal';
import {Tooltip} from '../common/Tooltip/Tooltip';
import {MemoContentViewer} from '../MemoModal/MemoContentViewer';
import {tradeMemoHtml, hasTradeMemo} from './tradeMemoText';
import {useTradeLabels} from './useTradeLabels';

export default function TradeMemoActions({name, memo, onEdit}: {name: string; memo?: string; onEdit: () => void}) {
    const {tr, t} = useTradeLabels();
    const [viewing, setViewing] = useState(false);
    const close = () => setViewing(false);
    return <div className="trade-memo-actions">
        <button type="button" className="modal-action-cancel" onClick={onEdit}>{tr('memo_btn')}</button>
        {hasTradeMemo(memo) && <Tooltip content={tr('viewMemo')}>
            <button type="button" className="modal-action-cancel" aria-label={tr('viewMemo')} onClick={() => setViewing(true)}>
                <Eye size={16}/>
            </button>
        </Tooltip>}
        {viewing && <ConfirmModal className="trade-memo-viewer" title={name + ' · ' + tr('memo_btn')}
            options={[{label: t('common:close'), value: 'close'}]} onClose={close} onSelect={close}>
            <MemoContentViewer initialHtml={tradeMemoHtml(memo)}/>
        </ConfirmModal>}
    </div>;
}
