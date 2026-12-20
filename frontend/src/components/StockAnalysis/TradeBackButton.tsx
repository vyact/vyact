import {ArrowLeft} from 'lucide-react';
import {useTranslation} from 'react-i18next';

export default function TradeBackButton({disabled, onBack}: {disabled: boolean; onBack: () => void}) {
    const {t} = useTranslation('common');
    return <button type="button" className="settings-icon-button" aria-label={t('back')}
        aria-keyshortcuts="Meta+ArrowLeft Control+ArrowLeft" disabled={disabled} onClick={onBack}>
        <ArrowLeft size={17}/>
    </button>;
}
