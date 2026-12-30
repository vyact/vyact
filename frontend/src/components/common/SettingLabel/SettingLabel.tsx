import HelpIcon from '../HelpIcon';
import type {ReactNode} from 'react';
import {Tooltip} from '../Tooltip/Tooltip';
import './SettingLabel.css';

interface SettingLabelProps {
    label: string;
    help: ReactNode;
    description?: string;
    helpHoverOnly?: boolean;
    helpPlacement?: 'above' | 'below';
}

export default function SettingLabel({label, help, description, helpHoverOnly = false, helpPlacement = 'above'}: SettingLabelProps) {
    return <span className="setting-label">
        <Tooltip placement={helpPlacement} hoverOnly={helpHoverOnly} content={help} multiline size="medium">
            <HelpIcon aria-label={typeof help === 'string' ? `${label}: ${help}` : label}/>
        </Tooltip>
        <span><strong>{label}</strong>{description && <small>{description}</small>}</span>
    </span>;
}
