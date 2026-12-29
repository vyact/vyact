import {MAX_EXTENSION, RANGE_MARGIN_PERCENT, type Pattern} from './chartPatterns';
import {CircleHelp} from 'lucide-react';
import {patternColors} from './patternColors';
import type {CSSProperties} from 'react';
import {Trans, useTranslation} from 'react-i18next';
import {Tooltip} from '../common/Tooltip/Tooltip';
import {LEVEL_STYLE, REACTION_WINDOW, VOLUME_PERIOD} from './levelStrength';

const fields = ['move', 'volume', 'center'] as const;

export default function PatternHelp({title, pattern}: {title: string; pattern: Pattern}) {
    const {t} = useTranslation('main');
    const label = (key: string) => t(`stockAnalysis.strength.${key}`);
    const isLevel = pattern === 'zones' || pattern === 'currentZones';
    const term = (key: keyof typeof patternColors.dark) => <strong className="stock-pattern-term" style={{
        '--term-dark': patternColors.dark[key], '--term-light': patternColors.light[key],
    } as CSSProperties}/>;
    const components = {
        rising: term('ascending'), falling: term('descending'), inside: term('inside'),
        markLine: term(pattern === 'trend' || isLevel ? 'inside' : pattern),
    };
    const help = (key: string) => <Trans t={t} components={components}
        i18nKey={isLevel ? `stockAnalysis.levelHelp.${key}` : `stockAnalysis.patternHelp.${pattern}.${key}`}
        values={{margin: RANGE_MARGIN_PERCENT, limit: MAX_EXTENSION, period: VOLUME_PERIOD, window: REACTION_WINDOW}}/>;
    return <Tooltip interactive={false} multiline size="medium" placement="below" content={<div className="rich-tooltip-content stock-indicator-help">
        <strong className="rich-tooltip-title">{title}</strong>
        <p className="rich-tooltip-description">{isLevel
            ? help(pattern === 'currentZones' ? 'current' : 'zones')
            : help('description')}</p>
        <strong className="stock-indicator-help-heading">{t('stockAnalysis.indicatorHelp.reading')}</strong>
        <ul className="stock-indicator-help-list">
            {isLevel ? fields.map(key => <li key={key}>
                <strong>{label(key)}</strong> — {help(key)}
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
