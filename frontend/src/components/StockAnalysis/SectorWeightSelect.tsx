import HelpIcon from '../common/HelpIcon';
import './SectorWeightSelect.css';
import {useTranslation} from 'react-i18next';
import {Tooltip} from '../common/Tooltip/Tooltip';
import {SECTOR_WEIGHTS, type SectorWeight} from '../../utils/stockSymbols';

export default function SectorWeightSelect({value, onChange, label}: {label?: string; value: SectorWeight; onChange: (weight: SectorWeight) => void}) {
    const {t} = useTranslation('main');
    const help = <Tooltip multiline hoverOnly placement="below" size="medium" content={<div className="sector-weight-guide">
            {SECTOR_WEIGHTS.map(({key, label}) => <div key={key}>
                <span className="sector-weight-bars" data-weight={key} aria-hidden="true"><i/><i/><i/></span>
                <strong>{t(`stockAnalysis.${label}`)}</strong>
                <p>{t(`stockAnalysis.${label}Help`)}</p>
            </div>)}
        </div>}>
            <HelpIcon as="span" role="img" aria-label={t('stockAnalysis.weightHelp')}/>
        </Tooltip>;
    return <>
        {label ? <span className="sector-weight-label">{help}{label}</span> : help}
        <div className="sector-weights" role="group" aria-label={t('stockAnalysis.weightHelp')}>
            {SECTOR_WEIGHTS.map(({key, label}) => <button key={key} type="button"
                aria-pressed={value === key}
                onClick={() => onChange(key)}>{t(`stockAnalysis.${label}`)}</button>)}
        </div>
    </>;
}
