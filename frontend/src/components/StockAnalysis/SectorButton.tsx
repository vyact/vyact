import {ChevronRight, LayoutGrid, List} from 'lucide-react';
import './SectorButton.css';

export default function SectorButton({label, count, ariaLabel, onClick}: {
    label: string;
    count?: number;
    ariaLabel?: string;
    onClick: () => void;
}) {
    const members = count !== undefined;
    const Icon = members ? List : LayoutGrid;
    return <button type="button" className="sector-button" aria-label={ariaLabel}
        aria-haspopup={members ? 'dialog' : undefined} onClick={onClick}>
        <Icon aria-hidden="true"/>
        <span className="sector-button-label">{label}</span>
        {members && count > 0 && <span className="sector-button-count">{count}</span>}
        <ChevronRight aria-hidden="true"/>
    </button>;
}
