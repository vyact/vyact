import {useTranslation} from 'react-i18next';
import {MoreHorizontal} from 'lucide-react';
import type {ReactNode} from 'react';
import ActionMenu from '../common/ActionMenu/ActionMenu';

interface SidebarOverflowMenuProps {
    isOpen: boolean;
    onOpenChange: (isOpen: boolean) => void;
    children: ReactNode;
    title?: string;
    disabled?: boolean;
    className?: string;
}

const SidebarOverflowMenu = ({
    isOpen,
    onOpenChange,
    children,
    title,
    disabled = false,
    className = '',
}: SidebarOverflowMenuProps) => {
    const {t} = useTranslation();
    return <ActionMenu isOpen={isOpen} onOpenChange={onOpenChange} trigger={<MoreHorizontal size={16}/>} ariaLabel={title ?? t('common:more')} title={title} disabled={disabled} className={`sidebar-overflow-menu${className ? ` ${className}` : ''}`} triggerClassName="hist-menu-btn" menuClassName="hist-menu-popup">{children}</ActionMenu>;
};

export default SidebarOverflowMenu;
