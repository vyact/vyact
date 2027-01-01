import {ListFilter, ReceiptText, Sparkle, X} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import type {ReactNode} from 'react';

export default function LedgerEmptyState({onClear, children}: {onClear?: () => void; children: ReactNode}) {
    const {t} = useTranslation('main');
    const Icon = onClear ? ListFilter : ReceiptText;
    return <section className="ledger-empty">
        <div className="ledger-empty-art" aria-hidden="true">
            <Icon size={34} strokeWidth={1.6}/>
            <Sparkle size={15} fill="currentColor"/>
        </div>
        <div role="status">
            <h3>{t(onClear ? 'vyvowLedger.noMatches' : 'vyvowLedger.empty')}</h3>
            {!onClear && <p>{t('vyvowLedger.emptyHint')}</p>}
        </div>
        {onClear ? <button className="ledger-add-button" onClick={onClear}>
            <X size={15}/>{t('vyvowLedger.clearFilter')}
        </button> : children}
    </section>;
}
