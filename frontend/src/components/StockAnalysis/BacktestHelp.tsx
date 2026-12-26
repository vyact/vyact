import {CircleHelp} from 'lucide-react';
import {Tooltip} from '../common/Tooltip/Tooltip';

// Render the paired Vyvow translation tags as text and spans only.
export function BacktestTipText({help}: {help: string}) {
    const parts = help.replaceAll('{br}', '\n').split(/\{(title|content|sub)\}/);
    const active = new Set<string>();
    return <span className="bt-tip">{parts.map((part, i) => {
        if (i % 2) {
            if (active.has(part)) active.delete(part);
            else active.add(part);
            return null;
        }
        return part.trim() && <span key={i} className={Array.from(active, tag => 'bt-tip-' + tag).join(' ')}>{part.trim()}</span>;
    })}</span>;
}

export default function BacktestHelp({label, help, iconOnly}: {label: string; help: string; iconOnly?: boolean}) {
    const description = help.replace(/\{(title|content|sub|br)\}/g, ' ').replace(/\s+/g, ' ').trim();
    return <span className="tx-help">
        <Tooltip interactive={false} hoverOnly multiline size="medium" content={<BacktestTipText help={help}/>}>
            <button type="button" aria-label={label} aria-description={description}><CircleHelp size={14}/></button>
        </Tooltip>
        {!iconOnly && label}
    </span>;
}
