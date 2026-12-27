import type {DailyDeciles} from './BacktestDeciles';
import {benchmark, type BacktestQuarter} from '../../services/backtest';
import {Rate, useBacktestValues} from './BacktestValues';

export default function BacktestDecileChart({row, timing, select}: {
    row: BacktestQuarter | DailyDeciles; timing: string; select: (n: number) => void;
}) {
    const {tr} = useBacktestValues();
    const daily = 'baseDate' in row;
    const groups = daily ? row.decileResults : row.decileRangeResults ?? [];
    const agg = daily ? undefined : row.agg;
    const lines = [
        {label: 'KOSPI', color: '#eab308', value: daily ? row.kospiChangeRate : agg?.buyKospi && agg.sellKospi ? benchmark(row,timing,agg.buyKospi,agg.sellKospi) : null},
        {label: 'KOSDAQ', color: '#23b692', value: daily ? row.kosdaqChangeRate : agg?.buyKosdaq && agg.sellKosdaq ? benchmark(row,timing,agg.buyKosdaq,agg.sellKosdaq) : null},
    ];
    const values = [...groups.flatMap(d => [d.changeRate, d.equalWeightRate]), ...lines.map(l => l.value ?? 0)];
    const top = Math.max(0,...values);
    const bottom = Math.min(0,...values);
    const rough = (top - bottom || 1) / 7;
    const scale = 10 ** Math.floor(Math.log10(rough));
    const step = Math.ceil(rough / scale) * scale;
    const min = Math.floor(bottom / step);
    const max = Math.ceil(top / step) || (min ? 0 : 1);
    const y = (value: number) => 18 + (max - value / step) * 294 / (max - min);
    const colors = ['#e66b68','#72adf4'];
    const best = Math.max(...groups.map(g => g.changeRate));
    return <>
        <div className="trade-line bt-legend">
            {[tr('weighted'),tr('equal')].map((label,i) => <span key={label}><i style={{background: colors[i]}}/>{label}</span>)}
            {lines.map(line => <span key={line.label}><i style={{background: line.color, height: 3}}/>{line.label} <Rate signed value={line.value}/></span>)}
        </div>
        <svg viewBox="0 0 720 347" className="bt-plot" aria-label={tr('comparison')}>
            {Array.from({length: max - min + 1}, (_,i) => {
                const n = (min + i) * step;
                return <g key={i} transform={'translate(0,' + y(n) + ')'}>
                    <path d="M58 0H662" stroke="currentColor" opacity={n === 0 ? .45 : .12}/>
                    {[0,1].map(j => <text key={j} x={j ? 668 : 52} y={4} textAnchor={j ? 'start' : 'end'} fill={colors[j]}>
                        {n > 0 && '+'}{Number(n.toPrecision(4))}%
                    </text>)}
                </g>;
            })}
            {groups.map((d,i) => {
                const x = 58 + (i + .5) * 604 / groups.length;
                return <g key={d.decileRank} role="button" tabIndex={0} onClick={() => select(d.decileRank)}
                    onKeyDown={e => {if (e.key === 'Enter' || e.key === ' ') select(d.decileRank);}}>
                    <title>{'D' + d.decileRank + ' · ' + d.changeRate.toFixed(2) + '% / ' + d.equalWeightRate.toFixed(2) + '%'}</title>
                    <rect x={x-29} y={15} width={58} height={324} fill="transparent"/>
                    {[d.changeRate,d.equalWeightRate].map((v,j) => <rect key={j} x={x + (j ? 1 : -21)}
                        width={20} y={Math.min(y(0),y(v))} height={Math.abs(y(v)-y(0))} rx={3}
                        fill={colors[j]} fillOpacity={.8} stroke={colors[j]}/>)}
                    <text x={x} y={334} textAnchor="middle" fill="currentColor">D{d.decileRank}{d.changeRate === best && '★'}</text>
                </g>;
            })}
            {lines.map(line => line.value != null && <path key={line.label} d={'M58 ' + y(line.value) + 'h604'}
                stroke={line.color} strokeWidth={2} strokeDasharray="5 4" pointerEvents="none"/>)}
        </svg>
    </>;
}
