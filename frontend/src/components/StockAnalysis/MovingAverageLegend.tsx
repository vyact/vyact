import {useTranslation} from 'react-i18next';
import type {MovingAverage} from './chartData';

export default function MovingAverageLegend({averages}: {averages: MovingAverage[]}) {
    const {t} = useTranslation('main');
    if (!averages.length) return null;
    return <span className="stock-chart-ma-legend">
        {averages.map(({period, color}, index) => <span key={index}>
            <i aria-hidden="true" style={{backgroundColor: color}}/>
            {t('stockAnalysis.maShort', {number: period})}
        </span>)}
    </span>;
}
