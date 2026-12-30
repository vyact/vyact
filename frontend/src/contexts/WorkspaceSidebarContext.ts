import {createContext} from 'react';

export interface WorkspaceSidebarControl {
    shortcutScope?: 'stock-analysis';
    collapsed: boolean;
    toggle: () => void;
    onHoverEnter: () => void;
    onHoverLeave: () => void;
}

export const WorkspaceSidebarContext = createContext<(control: WorkspaceSidebarControl | null) => void>(() => {});

export const analysisPanelKey = 'I';
export const analysisPanelShortcut = [navigator.platform.toUpperCase().includes('MAC') ? 'Cmd' : 'Ctrl', 'Shift', analysisPanelKey];

export interface WorkspaceRightSidebarControl {
    collapsed: boolean;
    toggle: () => void;
}

export const WorkspaceRightSidebarContext = createContext<(control: WorkspaceRightSidebarControl | null) => void>(() => {});
