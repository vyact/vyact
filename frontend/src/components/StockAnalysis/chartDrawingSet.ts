import {periodKey, type ChartInterval} from './chartData';
import type {DrawingPoint, Drawing, attachChartDrawings} from './chartDrawings';
import type {RulerSegment, attachChartRuler} from './chartRuler';

export type ChartMarks = {drawings: Drawing[]; measurements: RulerSegment[]};
export type DrawingSet = ChartMarks & {interval: ChartInterval; first: string; last: string; name: string};
export type DrawingSummary = Omit<DrawingSet, keyof ChartMarks> & {id: string};

export function earliestDay(data: DrawingSet) {
    let day = data.first;
    for (const item of [...data.drawings, ...data.measurements]) {
        if ('start' in item) {
            if (item.start.day < day) day = item.start.day;
            if (item.end.day < day) day = item.end.day;
        }
    }
    return day;
}

// A partial week/month can acquire a later trading date after it was saved.
export function alignDrawingSet(data: DrawingSet, bars: readonly {day: string}[]): DrawingSet | undefined {
    const days = new Map(bars.map(({day}) => [periodKey(day, data.interval), day]));
    const match = (day: string) => days.get(periodKey(day, data.interval));
    const first = match(data.first) ?? data.first;
    const last = match(data.last) ?? data.last;
    if (!bars.length || last < bars[0].day || first > bars[bars.length - 1].day) return;
    let missing = false;
    const point = (value: DrawingPoint) => {
        const day = match(value.day);
        if (!day) missing = true;
        return {...value, day: day ?? value.day};
    };
    const segment = <T extends RulerSegment>(item: T) => ({...item, start: point(item.start), end: point(item.end)});
    const measurements = data.measurements.map(segment);
    const drawings = data.drawings.map(item => item.kind === 'horizontal' ? item : segment(item));
    return missing ? undefined : {...data, first, last, drawings, measurements};
}

export function chartMarkStore(draw: ReturnType<typeof attachChartDrawings>, ruler: ReturnType<typeof attachChartRuler>) {
    let hidden: ChartMarks | undefined;
    const snapshot = () => hidden ?? {drawings: draw.snapshot(), measurements: ruler.snapshot()};
    const restore = (marks: ChartMarks) => {
        draw.restore(marks.drawings);
        ruler.restore(marks.measurements);
    };
    return {
        snapshot, restore,
        setHidden(value: boolean) {
            if (value && !hidden) {
                hidden = snapshot();
                draw.clear();
                ruler.clear();
            } else if (!value && hidden) {
                restore(hidden);
                hidden = undefined;
            }
        },
    };
}
