import {useState} from 'react';
import MarketFlowDialog, {type FlowView} from './MarketFlowDialog';
import {useTranslation} from 'react-i18next';
import type {KoreaSummary} from '../../services/stockAnalysis';

const investors = ['foreign', 'individual', 'institution'] as const;
const direction = (value: number) => value > 0 ? 'up' : value < 0 ? 'down' : 'flat';

export function QuarterReports({reports}: {reports: KoreaSummary['reports']}) {
    const {t, i18n} = useTranslation('main');
    const countFormat = new Intl.NumberFormat(i18n.resolvedLanguage);
    return <div className="stock-quarter-reports">
        <span>{t('stockAnalysis.koreaSummary.reports')}</span>
        {reports.map(({year, quarter, count}) =>
            <span key={year * 10 + quarter}>{quarter}Q{year % 100} <strong>{countFormat.format(count)}</strong></span>)}
    </div>;
}

export default function KoreaMarketSummary({summary}: {summary: KoreaSummary}) {
    const {t, i18n} = useTranslation('main');
    const [view, setView] = useState<FlowView>();
    const {k200, k200Future, flows} = summary;
    if (!(k200 && k200Future) && !flows) return null;
    const price = new Intl.NumberFormat(i18n.resolvedLanguage, {minimumFractionDigits: 2, maximumFractionDigits: 2});
    const percent = new Intl.NumberFormat(i18n.resolvedLanguage, {style: 'percent', minimumFractionDigits: 2, signDisplay: 'exceptZero'});
    const amount = new Intl.NumberFormat(i18n.resolvedLanguage, {signDisplay: 'exceptZero'});
    return <div className="stock-korea-summary"><div className="stock-korea-columns">
        {k200 && k200Future && <div className="stock-korea-quotes">
            {Object.entries({K200: k200, K200F: k200Future}).map(([name, quote]) =>
                <span key={name}>{name}
                    <span className="stock-korea-price"><strong>{price.format(quote.price)}</strong>
                        <span data-direction={direction(quote.changePercent)}>{percent.format(quote.changePercent / 100)}</span>
                    </span>
                </span>)}
        </div>}
        {flows && <div className="stock-korea-flows">{investors.map(key =>
            <span key={key}>
                <button type="button" aria-haspopup="dialog" onClick={() => setView({type: 'label', key})}>
                    {t(`stockAnalysis.koreaSummary.${key}`)}
                </button>
                <button type="button" aria-haspopup="dialog" onClick={event => setView({
                    type: 'amount', key, anchor: event.currentTarget.getBoundingClientRect(),
                })}>
                    <strong data-direction={direction(flows[key])}>
                        {amount.format(Math.round(flows[key]) || 0)}{t('stockAnalysis.koreaSummary.unit')}
                    </strong>
                </button>
            </span>)}</div>}
    </div>
        {view && <MarketFlowDialog view={view} close={() => setView(undefined)}/>}
    </div>;
}
