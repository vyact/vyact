import {STOCK_ANALYSIS_PANEL_ID} from '../../services/stockAnalysis';
import {NOVEL_STUDIO_PANEL_ID} from '../NovelStudio/storyStorage';
import {RETURN_CALCULATOR_PANEL_ID, TRAVEL_CALCULATOR_PANEL_ID} from '../QuickCalculators/QuickCalculators';
import {lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {ChartLine, Feather, CalendarDays, Percent, ChartNoAxesCombined, LayoutGrid, PiggyBank} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {usePanelManager} from '../../contexts/PanelManagerContext';
import {WEALTH_LAB_PANEL_ID} from '../CalcStudio/chatExport';
import type {ShortcutDialogOptions} from '../MainPage/ShortcutModal';
import './QuickMenu.css';
import {api} from '../../services/api';
import {HOUSEHOLD_LEDGER_PANEL_ID, VYVOW_TOKEN_CHANGED} from '../../services/vyvow';

const ShortcutModal = lazy(() => import('../MainPage/ShortcutModal'));

const QUICK_MENU_ITEMS = [
    {id: STOCK_ANALYSIS_PANEL_ID, icon: ChartLine, title: 'stockAnalysis.title', description: 'stockAnalysis.subtitle'},
    {id: NOVEL_STUDIO_PANEL_ID, icon: Feather, title: 'novelStudio.title', description: 'novelStudio.subtitle'},
    {id: WEALTH_LAB_PANEL_ID, icon: ChartNoAxesCombined, title: 'calcStudio.title', description: 'quickMenu.calculatorDescription'},
    {id: RETURN_CALCULATOR_PANEL_ID, icon: Percent, title: 'quickCalculators.returnTitle', description: 'quickCalculators.returnDescription'},
    {id: TRAVEL_CALCULATOR_PANEL_ID, icon: CalendarDays, title: 'quickCalculators.travelTitle', description: 'quickCalculators.travelDescription'},
    {id: HOUSEHOLD_LEDGER_PANEL_ID, icon: PiggyBank, title: 'vyvowLedger.title', description: 'vyvowLedger.description'},
];

export default function QuickMenu({isMac, onOpen, shortcutDialog}: {isMac: boolean; onOpen: () => void; shortcutDialog?: ShortcutDialogOptions}) {
    const {t} = useTranslation('main');
    const [open, setOpen] = useState(false);
    const panels = usePanelManager();
    const [hasVyvowToken, setHasVyvowToken] = useState(false);
    useEffect(() => {
        let active = true;
        let version = 0;
        const refresh = () => {
            const current = ++version;
            api.getVyvowTokenStatus().then(status => {
                if (active && current === version) {
                    setHasVyvowToken(status.has_token);
                    if (!status.has_token) panels.close(HOUSEHOLD_LEDGER_PANEL_ID);
                }
            }).catch(() => {
                if (active && current === version) {
                    setHasVyvowToken(false);
                    panels.close(HOUSEHOLD_LEDGER_PANEL_ID);
                }
            });
        };
        refresh();
        window.addEventListener(VYVOW_TOKEN_CHANGED, refresh);
        window.addEventListener('focus', refresh);
        return () => {
            active = false;
            window.removeEventListener(VYVOW_TOKEN_CHANGED, refresh);
            window.removeEventListener('focus', refresh);
        };
    }, [open, panels.close]);
    const rootRef = useRef<HTMLDivElement>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const itemRef = useRef<HTMLButtonElement>(null);
    const items = useMemo(
        () => QUICK_MENU_ITEMS.filter(({id}) => id !== HOUSEHOLD_LEDGER_PANEL_ID || hasVyvowToken),
        [hasVyvowToken],
    );
    const activateItem = useCallback((id: string, toggle = false) => {
        onOpen();
        if (open) {
            setOpen(false);
            triggerRef.current?.focus();
        }
        if (toggle && panels.activePanel === id && id !== STOCK_ANALYSIS_PANEL_ID) {
            panels.close(id);
        } else {
            panels.open(id);
        }
    }, [onOpen, open, panels.activePanel, panels.close, panels.open]);

    useEffect(() => {
        const handleShortcut = (event: KeyboardEvent) => {
            if (event.defaultPrevented || event.isComposing || !(event.metaKey || event.ctrlKey)
                || event.shiftKey || event.altKey || document.querySelector('.app-modal-overlay')) return;
            const digit = /^Digit([1-9])$/.exec(event.code)?.[1] ?? (/^[1-9]$/.test(event.key) ? event.key : undefined);
            if (!digit) return;
            const item = items[Number(digit) - 1];
            if (!item) return;
            event.preventDefault();
            if (!event.repeat) activateItem(item.id, true);
        };
        window.addEventListener('keydown', handleShortcut);
        return () => window.removeEventListener('keydown', handleShortcut);
    }, [items, activateItem]);

    useEffect(() => {
        if (!open) return;
        itemRef.current?.focus();
        const handlePointer = (event: PointerEvent) => {
            if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
        };
        const handleKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {event.stopImmediatePropagation(); setOpen(false); triggerRef.current?.focus();}
        };
        document.addEventListener('pointerdown', handlePointer);
        window.addEventListener('keydown', handleKey, true);
        return () => {
            document.removeEventListener('pointerdown', handlePointer);
            window.removeEventListener('keydown', handleKey, true);
        };
    }, [open]);
    return <>
        <div className="quick-menu" ref={rootRef} onBlur={event => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
        }}>
            <button ref={triggerRef} className="titlebar-btn" aria-label={t('quickMenu.title')}
                aria-expanded={open} aria-controls={open ? 'titlebar-quick-menu' : undefined} onClick={() => {if (!open) onOpen(); setOpen(!open);}}
                onKeyDown={event => {if (event.key === 'ArrowDown') {event.preventDefault(); onOpen(); setOpen(true);}}}>
                <LayoutGrid size={15}/>
            </button>
            {open && <div className="quick-menu-popover" id="titlebar-quick-menu">
                {items.map(({id, icon: Icon, title, description}, index) => {
                    const number = index + 1;
                    return <button key={id} ref={index === 0 ? itemRef : undefined}
                        type="button" className="quick-menu-item" aria-keyshortcuts={`Meta+${number} Control+${number}`}
                        onClick={() => activateItem(id)}>
                        <span className="quick-menu-item-icon" aria-hidden="true">
                            <Icon size={20}/>
                            <kbd>{isMac ? '⌘' : 'Ctrl'}+{number}</kbd>
                        </span>
                        <span>{t(title)}<small>{t(description)}</small></span>
                    </button>;
                })}
            </div>}
        </div>
        {shortcutDialog && <Suspense fallback={null}>
            <ShortcutModal {...shortcutDialog} menuItems={items}/>
        </Suspense>}
    </>;
}
