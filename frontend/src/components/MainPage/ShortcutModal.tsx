import {analysisPanelShortcut} from '../../contexts/WorkspaceSidebarContext';
import React, {useEffect, useRef} from 'react';
import {useTranslation} from 'react-i18next';
import {STOCK_ANALYSIS_SHORTCUT_KEY, STOCK_MARKETS} from '../../services/stockAnalysis';
import ModalOverlay from '../common/ModalOverlay/ModalOverlay';
import {CLOSE_RIGHT_SIDEBAR_SHORTCUT_KEY, NEW_CONVERSATION_SHORTCUT_KEY} from './keyboardShortcuts';
import './ShortcutModal.css';

export interface ShortcutDialogOptions {
    onClose: () => void;
    scope?: 'stock-analysis';
}

interface ShortcutModalProps extends ShortcutDialogOptions {
    menuItems: readonly {title: string}[];
}

const ShortcutModal: React.FC<ShortcutModalProps> = ({onClose, scope, menuItems}) => {
    const {t} = useTranslation(['main', 'common']);
    const closeButton = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        const previous = document.activeElement;
        closeButton.current?.focus({preventScroll: true});
        return () => {
            if (previous instanceof HTMLElement && previous.isConnected) previous.focus({preventScroll: true});
        };
    }, []);
    const SHORTCUTS = scope === 'stock-analysis' ? [
        ...STOCK_MARKETS.map((market, index) => ({keys: ['Cmd', String(index + 1)], desc: t(`stockAnalysis.${market}`)})),
        {keys: ['Cmd', '←'], desc: t('stockAnalysis.shortcuts.back')},
        {keys: analysisPanelShortcut, desc: t('stockAnalysis.discussion.togglePanel')},
        {keys: ['Cmd', 'Shift', 'S'], desc: t('shortcutModal.toggleSidebar')},
        {keys: ['Cmd', 'Shift', 'H'], desc: t('stockAnalysis.discussion.historyTitle')},
        {keys: ['Cmd', '/'], desc: t('shortcutModal.showShortcuts')},
        {keys: ['Cmd', 'Shift', STOCK_ANALYSIS_SHORTCUT_KEY], desc: t('novelStudio.exitStudio')},
        {keys: ['Cmd'], desc: t('stockAnalysis.shortcuts.sortPreview')},
    ] : [
        {keys: ['Cmd', 'K'], desc: t('shortcutModal.quickLaunch')},
        {keys: ['Cmd', NEW_CONVERSATION_SHORTCUT_KEY], desc: t('shortcutModal.newChat')},
        {keys: ['Cmd', '/'], desc: t('shortcutModal.showShortcuts')},
        {keys: ['Cmd', 'Shift', 'G'], desc: t('shortcutModal.googleWorkspace')},
        {keys: ['Cmd', 'Shift', 'M'], desc: t('shortcutModal.quickMemo')},
        {keys: ['Cmd', 'Shift', 'N'], desc: t('shortcutModal.memo')},
        ...menuItems.map(({title}, index) => ({
            keys: ['Cmd', String(index + 1)],
            desc: t(title),
        })),
        {keys: ['Cmd', 'Shift', 'D'], desc: t('shortcutModal.documents')},
        {keys: ['Cmd', 'Shift', 'L'], desc: t('knowledgeCollections.title')},
        {keys: ['Cmd', 'Shift', 'A'], desc: t('shortcutModal.notifications')},
        {keys: ['Cmd', 'Shift', 'J'], desc: t('shortcutModal.chatSummary')},
        {keys: ['Cmd', 'Shift', 'S'], desc: t('shortcutModal.toggleSidebar')},
        {keys: ['Cmd', 'Shift', CLOSE_RIGHT_SIDEBAR_SHORTCUT_KEY], desc: t('shortcutModal.closeRightSidebar')},
        {keys: ['Cmd', 'Shift', ','], desc: t('shortcutModal.openSettings')},
    ];
    const sortedShortcuts = [...SHORTCUTS].sort((first, second) => first.keys.length - second.keys.length);
    return (
    <ModalOverlay className="shortcut-modal-overlay" onClose={onClose} closeOnBackdrop>
        <div
            onClick={e => e.stopPropagation()}
            className="shortcut-modal"
        >
            <div className="shortcut-modal-header">
                <span className="shortcut-modal-title">{scope === 'stock-analysis' ? `${t('stockAnalysis.title')} · ${t('shortcutModal.title')}` : t('shortcutModal.title')}</span>
                <button ref={closeButton} type="button" className="shortcut-modal-close" aria-label={t('common:close')} onClick={onClose}>×
                </button>
            </div>

            <div className="shortcut-modal-list">
                {sortedShortcuts.map(({keys, desc}) => (
                    <div className="shortcut-modal-row" key={desc}>
                        <span>{desc}</span>
                        <div className="shortcut-modal-keys">
                            {keys.map(key => <kbd key={key}>{key}</kbd>)}
                        </div>
                    </div>
                ))}
            </div>

            <div className="shortcut-modal-footer">
                {t('shortcutModal.windowsNote')}
            </div>
        </div>
    </ModalOverlay>
    );
};

export default ShortcutModal;
