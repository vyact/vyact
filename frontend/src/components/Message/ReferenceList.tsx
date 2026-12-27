import {useRef, useState, type PropsWithChildren} from 'react';
import {BookOpen, ChevronRight} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import ModalOverlay from '../common/ModalOverlay/ModalOverlay';
import ModalCloseButton from '../common/ModalOverlay/ModalCloseButton';

export default function ReferenceList({count, children}: PropsWithChildren<{count: number}>) {
    const {t} = useTranslation('main');
    const [open, setOpen] = useState(false);
    const trigger = useRef<HTMLButtonElement>(null);
    const title = t('message.sources', {count});
    const close = () => {
        setOpen(false);
        trigger.current?.focus({preventScroll: true});
    };

    return <>
        <button ref={trigger} type="button" className="reference-trigger" aria-haspopup="dialog" aria-label={title} aria-expanded={open}
                onClick={() => setOpen(true)}>
            <BookOpen size={14} aria-hidden="true"/>
            {t('message.sourcesLabel')}
            <span className="reference-count">{count}</span>
            <ChevronRight size={13} aria-hidden="true"/>
        </button>
        {open && <ModalOverlay aria-label={title} onClose={close} closeOnBackdrop captureEscape
            onKeyDown={event => {
                if (event.key !== 'Tab') return;
                const items = event.currentTarget.querySelectorAll<HTMLElement>('button, a[href]');
                const first = items[0];
                const last = items[items.length - 1];
                if (event.target === (event.shiftKey ? first : last)) {
                    event.preventDefault();
                    (event.shiftKey ? last : first).focus();
                }
            }}>
            <div className="reference-modal">
                <div className="reference-modal-header">
                    <BookOpen size={17} aria-hidden="true"/>
                    <h2>{title}</h2>
                    <ModalCloseButton autoFocus onClick={close}/>
                </div>
                <div className="reference-modal-list">{children}</div>
            </div>
        </ModalOverlay>}
    </>;
}
