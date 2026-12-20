import {MAX_EXTENSION, RANGE_MARGIN_PERCENT, type Pattern} from './chartPatterns';
import {CircleHelp} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {Tooltip} from '../common/Tooltip/Tooltip';
import {LEVEL_STYLE, REACTION_WINDOW, VOLUME_PERIOD} from './levelStrength';

const fields = ['move', 'volume', 'center'] as const;

export default function PatternHelp({title, pattern}: {title: string; pattern: Pattern}) {
    const {t} = useTranslation('main');
    const label = (key: string) => t(`stockAnalysis.strength.${key}`);
    const isLevel = pattern === 'zones' || pattern === 'currentZones';
    const help = (key: string) => t(`stockAnalysis.patternHelp.${pattern}.${key}`, {
        margin: RANGE_MARGIN_PERCENT, limit: MAX_EXTENSION,
    });
    return <Tooltip multiline size="medium" placement="below" content={<div className="rich-tooltip-content stock-indicator-help">
        <strong className="rich-tooltip-title">{title}</strong>
        <p className="rich-tooltip-description">{isLevel
            ? t(pattern === 'currentZones' ? 'stockAnalysis.levelHelp.current' : 'stockAnalysis.levelHelp.zones')
            : help('description')}</p>
        <strong className="stock-indicator-help-heading">{t('stockAnalysis.indicatorHelp.reading')}</strong>
        <ul className="stock-indicator-help-list">
            {isLevel ? fields.map(key => <li key={key}>
                <strong>{label(key)}</strong> — {t(`stockAnalysis.levelHelp.${key}`, {period: VOLUME_PERIOD, window: REACTION_WINDOW})}
            </li>) : ['first', 'second'].map(key => <li key={key}>{help(key)}</li>)}
        </ul>
        <div className="rich-tooltip-callout">
            {isLevel ? <>{t('stockAnalysis.levelHelp.score')}<br/>
            {label('medium')} {LEVEL_STYLE.medium.min}–{LEVEL_STYLE.strong.min - 1} · {label('strong')} {LEVEL_STYLE.strong.min}–100</> : help('note')}
        </div>
    </div>}>
        <button type="button" className="stock-indicator-help-button" onClick={event => event.stopPropagation()} aria-label={t('stockAnalysis.indicatorHelp.label', {name: title})}>
            <CircleHelp size={14} aria-hidden="true"/>
        </button>
    </Tooltip>;
}
