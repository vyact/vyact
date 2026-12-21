import type {ReactNode} from 'react';
import {useTranslation} from 'react-i18next';
import type {MovingAverage, movingAverage} from './chartData';

export type AverageLine = MovingAverage & {points: ReturnType<typeof movingAverage>};

export default function MovingAverageValues({lines, index, renderValue}: {
    lines: AverageLine[]; index: number; renderValue: (value: number) => ReactNode;
}) {
    const {t} = useTranslation('main');
    return <>{lines.map(({period, color, points}, lineIndex) => {
        const point = points[index - period + 1];
        return <div key={lineIndex} className="stock-quote-average">
            <dt style={{color}}>{t('stockAnalysis.maShort', {number: period})}</dt>
            <dd>{point ? renderValue(point.value) : '—'}</dd>
        </div>;
    })}</>;
}
