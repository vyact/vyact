import {useTranslation} from 'react-i18next';
import type {MovingAverage, movingAverage} from './chartData';

export type AverageLine = MovingAverage & {points: ReturnType<typeof movingAverage>};

export default function MovingAverageValues({lines, index, format}: {
    lines: AverageLine[]; index: number; format: (value: number) => string;
}) {
    const {t} = useTranslation('main');
    return <>{lines.map(({period, color, points}, lineIndex) => {
        const point = points[index - period + 1];
        return <div key={lineIndex} className="stock-quote-average">
            <dt style={{color}}>{t('stockAnalysis.maPeriod', {number: period})}</dt>
            <dd>{point ? format(point.value) : '—'}</dd>
        </div>;
    })}</>;
}
