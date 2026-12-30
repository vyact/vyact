import React, {useEffect, useState} from 'react';
import {Camera} from 'lucide-react';
import {Tooltip} from '../common/Tooltip/Tooltip';
import {analysisPanelShortcut, type WorkspaceRightSidebarControl} from '../../contexts/WorkspaceSidebarContext';
import {useTranslation} from 'react-i18next';
import './TitleBar.css';
import NotificationCenter from './NotificationCenter';
import QuickMenu from './QuickMenu';
import AppUpdateNotice from '../common/AppUpdateNotice/AppUpdateNotice';
import type {ShortcutDialogOptions} from '../MainPage/ShortcutModal';
import CustomSelect from '../CustomSelect/CustomSelect';

interface TitleBarProps {
    sidebarCollapsed: boolean;
    appUpdate?: AppUpdateState | null;
    onToggleSidebar: () => void;
    onScreenshot: () => void;
    rightSidebar?: WorkspaceRightSidebarControl | null;
    onSidebarHoverEnter?: () => void;
    onSidebarHoverLeave?: () => void;
    shortcutDialog?: ShortcutDialogOptions;
    notificationCenterOpen: boolean;
    onNotificationCenterOpenChange: (open: boolean) => void;
}

function SidebarIcon({collapsed, side = 'left'}: {collapsed: boolean; side?: 'left' | 'right'}) {
    const offset = collapsed ? 7 : 9;
    const x = side === 'right' ? 24 - offset : offset;
    return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="3" width="18" height="18" rx="2"/>
        <line x1={x} y1={collapsed ? 8 : 3} x2={x} y2={collapsed ? 16 : 21}/>
    </svg>;
}

function RightSidebarButton({collapsed, toggle}: WorkspaceRightSidebarControl) {
    const {t} = useTranslation('main');
    const label = t(`stockAnalysis.discussion.${collapsed ? 'expand' : 'collapse'}`);
    return <Tooltip placement="below" content={analysisPanelShortcut.join(' + ')}>
        <button type="button" className="titlebar-btn titlebar-analysis"
                onClick={toggle} aria-expanded={!collapsed} aria-label={label}>
            <SidebarIcon side="right" collapsed={collapsed}/>
            {t('stockAnalysis.discussion.ai')}
        </button>
    </Tooltip>;
}

const isMac = navigator.platform.toUpperCase().includes('MAC');
const SCREENSHOT_ASPECT_RATIOS = ['16:9', '4:3', '1:1'] as const;
const TitleBar: React.FC<TitleBarProps> = ({sidebarCollapsed, appUpdate, onToggleSidebar, onScreenshot, rightSidebar, onSidebarHoverEnter, onSidebarHoverLeave, notificationCenterOpen, onNotificationCenterOpenChange, shortcutDialog}) => {
    const {t} = useTranslation('main');
    const [maximized, setMaximized] = useState(false);
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [screenshotAspectRatio, setScreenshotAspectRatio] = useState('');
    const [aspectRatioVisible, setAspectRatioVisible] = useState(false);
    const [commandPressed, setCommandPressed] = useState(false);

    useEffect(() => {
        const handleModifierChange = (event: KeyboardEvent) => setCommandPressed(event.metaKey);
        const resetModifier = () => setCommandPressed(false);
        window.addEventListener('keydown', handleModifierChange);
        window.addEventListener('keyup', handleModifierChange);
        window.addEventListener('blur', resetModifier);
        return () => {
            window.removeEventListener('keydown', handleModifierChange);
            window.removeEventListener('keyup', handleModifierChange);
            window.removeEventListener('blur', resetModifier);
        };
    }, []);

    useEffect(() => {
        const {ragAPI} = window;
        const handler = (_event: unknown, isMax: boolean) => setMaximized(isMax);
        ragAPI?.onMaximizeChange?.(handler);

        // 브라우저/Electron 전체화면 감지
        const onFsChange = () => setIsFullscreen(!!document.fullscreenElement);
        document.addEventListener('fullscreenchange', onFsChange);

        // Electron 전체화면 감지
        const fsHandler = (_event: unknown, isFull: boolean) => setIsFullscreen(isFull);
        ragAPI?.onFullscreenChange?.(fsHandler);

        return () => document.removeEventListener('fullscreenchange', onFsChange);
    }, []);

    const handleMinimize = () => window.ragAPI?.minimize?.();
    const handleMaximize = () => window.ragAPI?.maximize?.();
    const handleClose = () => window.ragAPI?.close?.();
    const handleAspectRatioChange = async (aspectRatio: string) => {
        setScreenshotAspectRatio(aspectRatio);
        await window.ragAPI?.setWindowAspectRatio?.(aspectRatio);
    };

    return (
        <div className="titlebar">
            {/* 왼쪽: macOS 트래픽 라이트 공간 + 사이드바 토글 */}
            <div className="titlebar-left">
                {isMac && !isFullscreen && <div className="titlebar-traffic-spacer" />}
                <button
                    className="titlebar-btn"
                    onClick={onToggleSidebar}
                    aria-label={t('shortcutModal.toggleSidebar')}
                    aria-expanded={!sidebarCollapsed}
                    onMouseEnter={sidebarCollapsed ? onSidebarHoverEnter : undefined}
                    onMouseLeave={sidebarCollapsed ? onSidebarHoverLeave : undefined}
                >
                    <SidebarIcon collapsed={sidebarCollapsed}/>
                </button>
                {appUpdate && <AppUpdateNotice update={appUpdate} compact/>}
            </div>

            {/* 중앙: 드래그 영역 */}
            <div className={`titlebar-drag${commandPressed ? ' titlebar-drag--interactive' : ''}`}
                 onDoubleClick={event => {
                     if (event.metaKey) setAspectRatioVisible(visible => !visible);
                 }}/>

            <div className="titlebar-tools">
                {aspectRatioVisible && <CustomSelect
                    className="titlebar-aspect-ratio-select"
                    options={SCREENSHOT_ASPECT_RATIOS.map(value => ({value, label: value}))}
                    value={screenshotAspectRatio}
                    onChange={handleAspectRatioChange}
                    placeholder={t('screenshot.aspectRatio')}
                    alignRight
                    ariaLabel={t('screenshot.aspectRatio')}
                />}
                {rightSidebar && <RightSidebarButton {...rightSidebar}/>}
                <button className="titlebar-btn" onClick={onScreenshot} aria-label={t('screenshot.captureCurrent')}>
                    <Camera size={15} />
                </button>
                <QuickMenu isMac={isMac} shortcutDialog={shortcutDialog} onOpen={() => onNotificationCenterOpenChange(false)}/>
                <NotificationCenter open={notificationCenterOpen} onOpenChange={onNotificationCenterOpenChange}/>
            </div>

            {/* 오른쪽: Windows 창 컨트롤 */}
            {!isMac && (
                <div className="titlebar-win-controls">
                    <button className="titlebar-win-btn" onClick={handleMinimize} title={t('windowControls.minimize')}>
                        <svg width="12" height="12" viewBox="0 0 12 12">
                            <line x1="1" y1="6" x2="11" y2="6" stroke="currentColor" strokeWidth="1.2" />
                        </svg>
                    </button>
                    <button className="titlebar-win-btn" onClick={handleMaximize} title={t(maximized ? 'windowControls.restore' : 'windowControls.maximize')}>
                        {maximized ? (
                            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.2">
                                <rect x="2.5" y="3.5" width="7" height="7" rx="0.5" />
                                <path d="M4.5 3.5V1.5h7v7h-2" />
                            </svg>
                        ) : (
                            <svg width="12" height="12" viewBox="0 0 12 12">
                                <rect x="1.5" y="1.5" width="9" height="9" rx="0.5" fill="none" stroke="currentColor" strokeWidth="1.2" />
                            </svg>
                        )}
                    </button>
                    <button className="titlebar-win-btn titlebar-win-btn--close" onClick={handleClose} title={t('windowControls.close')}>
                        <svg width="12" height="12" viewBox="0 0 12 12" stroke="currentColor" strokeWidth="1.2">
                            <line x1="2" y1="2" x2="10" y2="10" />
                            <line x1="10" y1="2" x2="2" y2="10" />
                        </svg>
                    </button>
                </div>
            )}
        </div>
    );
};

export default TitleBar;
