import {useTranslation} from 'react-i18next';
import type {KoreanIndex} from '../../services/stockAnalysis';
import {Tooltip} from '../common/Tooltip/Tooltip';

const compactLabels: Record<KoreanIndex, string> = {KOSPI200: '2', KOSDAQ150: '1', MSCI: 'M'};

export default function StockIndexBadges({indices, compact = false}: {indices?: KoreanIndex[]; compact?: boolean}) {
    const {t} = useTranslation('main');
    if (!indices?.length) return null;
    const labels = {
        KOSPI200: t('stockAnalysis.indexKospi') + ' 200',
        KOSDAQ150: t('stockAnalysis.indexKosdaq') + ' 150',
        MSCI: 'MSCI',
    };
    return <span className="stock-index-badges" data-compact={compact}>
        {Array.from(new Set(indices)).map(index => {
            const badge = <small key={index} data-index={index} aria-label={labels[index]}>
                {compact ? compactLabels[index] : labels[index]}
            </small>;
            return compact ? <Tooltip key={index} content={labels[index]}>{badge}</Tooltip> : badge;
        })}
    </span>;
}
