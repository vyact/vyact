import {useEffect, useRef, type RefObject} from 'react';
import {SlidersHorizontal, Settings} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import StockPromptHelp from './StockPromptHelp';
import '../ChatInput/McpMenu.css';
import type {StockPrompts} from './useStockPrompts';

export default function StockPromptQuick({prompts, visible, input}: {
    prompts: StockPrompts; visible: boolean; input: RefObject<HTMLTextAreaElement | null>;
}) {
    const {t} = useTranslation(['main', 'settings', 'common']);
    const {items, panel, setPanel, toggle, failed, load, pending} = prompts;
    const open = panel === 'quick';
    const root = useRef<HTMLDivElement>(null);
    const title = t('stockAnalysis.discussion.commonPrompt');

    useEffect(() => {
        if (!visible || !open) return;
        const outside = (event: Event) => {
            if (!root.current?.contains(event.target as Node)) setPanel(null);
        };
        const keyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
            if (document.querySelector('.app-modal-overlay')) return;
            event.preventDefault();
            event.stopPropagation();
            setPanel(null);
            input.current?.focus();
        };
        window.addEventListener('keydown', keyDown, true);
        document.addEventListener('pointerdown', outside, true);
        document.addEventListener('focusin', outside);
        return () => {
            window.removeEventListener('keydown', keyDown, true);
            document.removeEventListener('pointerdown', outside, true);
            document.removeEventListener('focusin', outside);
        };
    }, [visible, open, setPanel, input]);

    const count = items?.filter(prompts.isEnabled).length ?? 0;
    return <div ref={root} className="stock-prompt-quick">
        <button type="button" aria-expanded={open} aria-label={`${title} (${count})`}
            className={`mcp-menu-trigger stock-prompt-trigger${open || count ? ' active' : ''}`}
            onClick={() => setPanel(open ? null : 'quick')}>
            <SlidersHorizontal size={18} aria-hidden="true"/>
            {(failed || !items || count > 0) && <span className="mcp-menu-count">{failed ? '!' : items ? count : '…'}</span>}
        </button>
        {open && <div className="mcp-menu-popover stock-prompt-popover" role="group" aria-label={title} aria-busy={pending}>
            <header className="mcp-menu-header">
                <StockPromptHelp/>{title}
                <button type="button" className="stock-discussion-header-action" aria-label={title}
                    aria-haspopup="dialog" onClick={() => {setPanel('settings'); if (!items) void load();}}>
                    <Settings size={16}/>
                </button>
            </header>
            <div className="mcp-menu-list">
                {failed && <button type="button" className="modal-action-cancel" onClick={() => void load()}>
                    {t('networkError.requestFailed')} · {t('common:retry')}</button>}
                {!items && !failed && <div className="mcp-menu-empty">{t('common:loading')}</div>}
                {items?.length === 0 && <div className="mcp-menu-empty">{t('stockAnalysis.discussion.commonPromptEmpty')}</div>}
                {items?.map((item, index) => <button key={item.id} className="mcp-menu-server stock-prompt-choice"
                    type="button" role="switch" aria-checked={prompts.isEnabled(item)} onClick={() => toggle(index)}>
                    <span className="stock-prompt-number">{index + 1}</span>
                    <span className="mcp-menu-server-info mcp-menu-server-name">{item.title || item.text}</span>
                    <span className={`mcp-menu-switch${prompts.isEnabled(item) ? ' enabled' : ''}`} aria-hidden="true">
                        <span className="mcp-menu-switch-knob"/>
                    </span>
                </button>)}
            </div>
        </div>}
    </div>;
}
