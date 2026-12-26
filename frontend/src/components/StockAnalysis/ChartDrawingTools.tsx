import {ArrowUpDown, ChartNoAxesGantt, Eraser, Minus, Ruler, Trash2, TrendingUp} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {Tooltip} from '../common/Tooltip/Tooltip';
import ChartToolShortcuts from './ChartToolShortcuts';
import type {DrawingMode} from './chartDrawings';

const drawingIcons = {horizontal: Minus, trend: TrendingUp, swing: ArrowUpDown, fibonacci: ChartNoAxesGantt};

interface Props {
    measuring: boolean;
    drawingMode: DrawingMode;
    rise: string;
    fall: string;
    disabled?: boolean;
    showPriceDifference?: boolean;
    hasOhlc?: boolean;
    toggleMeasuring: () => void;
    toggleDrawing: (mode: NonNullable<DrawingMode>) => void;
    onUndo: () => void;
    onClear: () => void;
}

export default function ChartDrawingTools({measuring, drawingMode, rise, fall, disabled, showPriceDifference, hasOhlc,
    toggleMeasuring, toggleDrawing, onUndo, onClear}: Props) {
    const {t} = useTranslation('main');
    return <>
        <Tooltip multiline hoverOnly content={
            <ChartToolShortcuts title={t('stockAnalysis.ruler')}
                hint={t(showPriceDifference ? 'stockAnalysis.priceRulerPurpose' : 'stockAnalysis.rulerPurpose')} rise={rise} fall={fall} hasOhlc={hasOhlc}/>
        }>
            <button type="button" className="modal-action-cancel stock-chart-tool stock-chart-tool-ruler" disabled={disabled} aria-pressed={measuring}
                    aria-label={t('stockAnalysis.ruler')} onClick={toggleMeasuring}><Ruler size={17}/></button>
        </Tooltip>
        {(Object.keys(drawingIcons) as (keyof typeof drawingIcons)[]).map(mode => {
            if (mode === 'swing' && !showPriceDifference) return null;
            const Icon = drawingIcons[mode];
            return <Tooltip key={mode} multiline hoverOnly content={<ChartToolShortcuts title={t(`stockAnalysis.chartTools.${mode}`)} rise={rise} fall={fall} hasOhlc={hasOhlc} hint={mode === 'swing' || mode === 'fibonacci' ? t(`stockAnalysis.chartTools.${mode}Hint`) : undefined} mode={mode}/>}>
                <button type="button" className="modal-action-cancel stock-chart-tool stock-chart-tool-drawing" disabled={disabled} aria-pressed={drawingMode === mode}
                    aria-label={t(`stockAnalysis.chartTools.${mode}`)} onClick={() => toggleDrawing(mode)}>
                    <Icon size={17} aria-hidden="true"/>
                </button>
            </Tooltip>;
        })}
        <button type="button" disabled={disabled} className="modal-action-cancel stock-chart-tool stock-chart-tool-undo" aria-label={t('stockAnalysis.chartTools.undo')}
                title={t('stockAnalysis.chartTools.undo')} onClick={onUndo}><Eraser size={17}/></button>
        <button type="button" disabled={disabled} className="modal-action-cancel stock-chart-tool stock-chart-tool-clear" aria-label={t('stockAnalysis.chartTools.clear')}
                title={t('stockAnalysis.chartTools.clear')} onClick={onClear}><Trash2 size={17}/></button>
    </>;
}
