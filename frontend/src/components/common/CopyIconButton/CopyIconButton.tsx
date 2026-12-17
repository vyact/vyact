import {useEffect, useState} from 'react';
import './CopyIconButton.css';
import {Check, Copy, X} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {copyToClipboard} from '../../../utils/helpers';

export default function CopyIconButton({text, className = 'icon-btn', inlineLabels}: {
    text: string;
    className?: string;
    inlineLabels?: {copy: string; copied: string; failed: string};
}) {
    const {t} = useTranslation('main');
    const [feedback, setFeedback] = useState<{copied: boolean} | null>(null);
    useEffect(() => {
        if (!feedback) return;
        const timer = setTimeout(() => setFeedback(null), 1500);
        return () => clearTimeout(timer);
    }, [feedback]);
    const copied = feedback?.copied;
    const failed = inlineLabels && copied === false;
    const label = inlineLabels
        ? inlineLabels[copied ? 'copied' : failed ? 'failed' : 'copy']
        : t(copied ? 'codeFileViewer.copied' : 'codeFileViewer.copy');
    return <button type="button" className={`copy-icon-button ${className}${copied ? ' copy-icon-button--copied' : ''}`} data-tooltip-disabled="" aria-label={label}
        onClick={async event => {
            event.preventDefault();
            event.stopPropagation();
            setFeedback({copied: await copyToClipboard(text)});
        }}>
        {inlineLabels && text}
        {copied ? <Check size={14}/> : failed ? <X size={14} color="var(--action-delete)"/> : <Copy size={14}/>}
    </button>;
}
