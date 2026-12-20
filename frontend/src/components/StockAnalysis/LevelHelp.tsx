import {CircleHelp} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {Tooltip} from '../common/Tooltip/Tooltip';
import {LEVEL_STYLE, REACTION_WINDOW, VOLUME_PERIOD} from './levelStrength';

const fields = ['move', 'volume', 'center'] as const;

export default function LevelHelp({title, current}: {title: string; current: boolean}) {
    const {t} = useTranslation('main');
    const label = (key: string) => t(`stockAnalysis.strength.${key}`);
    return <Tooltip multiline size="medium" placement="below" content={<div className="rich-tooltip-content stock-indicator-help">
        <strong className="rich-tooltip-title">{title}</strong>
        <p className="rich-tooltip-description">{t(current ? 'stockAnalysis.levelHelp.current' : 'stockAnalysis.levelHelp.zones')}</p>
        <strong className="stock-indicator-help-heading">{t('stockAnalysis.indicatorHelp.reading')}</strong>
        <ul className="stock-indicator-help-list">
            {fields.map(key => <li key={key}>
                <strong>{label(key)}</strong> — {t(`stockAnalysis.levelHelp.${key}`, {period: VOLUME_PERIOD, window: REACTION_WINDOW})}
            </li>)}
        </ul>
        <div className="rich-tooltip-callout">
            {t('stockAnalysis.levelHelp.score')}<br/>
            {label('weak')} 0–{LEVEL_STYLE.medium.min - 1} · {label('medium')} {LEVEL_STYLE.medium.min}–{LEVEL_STYLE.strong.min - 1} · {label('strong')} {LEVEL_STYLE.strong.min}–100
        </div>
    </div>}>
        <button type="button" className="stock-indicator-help-button" onClick={event => event.stopPropagation()} aria-label={t('stockAnalysis.indicatorHelp.label', {name: title})}>
            <CircleHelp size={14} aria-hidden="true"/>
        </button>
    </Tooltip>;
}
