import {useTranslation} from 'react-i18next';
import HelpIcon from '../common/HelpIcon';
import {Tooltip} from '../common/Tooltip/Tooltip';

export default function StockPromptHelp() {
    const {t} = useTranslation('main');
    const hint = t('stockAnalysis.discussion.commonPromptHint');
    return <Tooltip content={<span style={{fontSize: 13}}>{hint}</span>} multiline>
        <HelpIcon aria-label={hint}/>
    </Tooltip>;
}
