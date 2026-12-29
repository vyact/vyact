import {useTranslation} from 'react-i18next';
import {Tooltip} from '../common/Tooltip/Tooltip';
import '../common/HelpIcon.css';

export default function StockIndicatorHelp({title, translationKey}: {title: string; translationKey: string}) {
    const {t} = useTranslation('main');
    return <Tooltip interactive={false} multiline size="medium" placement="below" content={<span className="rich-tooltip-content">
        <strong className="rich-tooltip-title">{title}</strong>
        <span className="rich-tooltip-description">{t(`${translationKey}.description`)}</span>
        <span className="rich-tooltip-description"><strong>↑</strong> {t(`${translationKey}.up`)}</span>
        <span className="rich-tooltip-description"><strong>↓</strong> {t(`${translationKey}.down`)}</span>
        <span className="rich-tooltip-callout">{t(`${translationKey}.note`)}</span>
    </span>}>
        <button type="button" className="help-icon-button" aria-label={t('stockAnalysis.indicatorHelp.label', {name: title})}>?</button>
    </Tooltip>;
}
