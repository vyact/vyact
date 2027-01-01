import {useLayoutEffect, useRef, type ReactNode} from 'react';
import {X, type LucideIcon} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import ModalOverlay from '../common/ModalOverlay/ModalOverlay';
import '../common/WorkspaceLayout/WorkspaceBrand.css';
import '../CalcStudio/CalcStudio.css';
import './QuickCalculators.css';

export default function CalculatorModal({title, icon: Icon, onClose, actions, children}: {
    title: string;
    icon: LucideIcon;
    onClose: () => void;
    actions?: ReactNode;
    children: ReactNode;
}) {
    const {t} = useTranslation('main');
    const container = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const previous = document.activeElement;
        const root = document.getElementById('root');
        const wasInert = root?.inert;
        const initial = container.current?.querySelector('.date-input:enabled, input:enabled:not(.date-input-value)') ?? container.current?.querySelector('button:last-child');
        if (initial instanceof HTMLElement) initial.focus({preventScroll: true});
        if (root && !root.contains(container.current)) root.inert = true;
        return () => {
            if (root) root.inert = Boolean(wasInert);
            if (previous instanceof HTMLElement) previous.focus({preventScroll: true});
        };
    }, []);
    return <ModalOverlay aria-label={title} onClose={onClose} closeOnBackdrop blur={4} dimOpacity={0.44}>
        <div ref={container} className="calc-studio quick-calculator quick-calculator--modal">
            <header className="calc-studio-header">
                <span className="workspace-brand-icon"><Icon size={18} aria-hidden="true"/></span>
                <h2>{title}</h2>
                {actions}
                <button type="button" className="titlebar-btn" onClick={onClose} aria-label={t('windowControls.close')}><X size={18}/></button>
            </header>
            {children}
        </div>
    </ModalOverlay>;
}
