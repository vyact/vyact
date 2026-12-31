import {useTranslation} from 'react-i18next';
import ModalTabs, {type ModalTabItem} from '../common/ModalTabs/ModalTabs';

export type StockDetailTab = 'chart' | 'journal' | 'history' | 'financials' | 'news' | 'monthlyTrend';

export default function StockDetailTabs({active, onChange, monthly = false, supportsNews = true, supportsFinancials = true}: {
    active: StockDetailTab; onChange: (tab: StockDetailTab) => void; monthly?: boolean; supportsNews?: boolean; supportsFinancials?: boolean;
}) {
    const {t} = useTranslation('main');
    const tabs: ModalTabItem<StockDetailTab>[] = [
        {key: 'chart', label: t('stockAnalysis.history.chart')},
        {key: 'history', label: t('stockAnalysis.history.tab')},
    ];
    if (supportsFinancials) tabs.push({key: 'journal', label: t('stockAnalysis.journal.title')});
    if (monthly) tabs.push({key: 'monthlyTrend', label: t('stockAnalysis.trade.monthlyTrend')});
    if (supportsFinancials) tabs.push({key: 'financials', label: t('stockAnalysis.financials.tab')});
    if (supportsNews) tabs.push({key: 'news', label: t('stockAnalysis.news.tab')});
    return <div className="stock-analysis-detail-tabs">
        <ModalTabs tabs={tabs} activeKey={active} onChange={onChange}/>
    </div>;
}
