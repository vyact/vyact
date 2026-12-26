import {useTranslation} from 'react-i18next';
import ModalTabs, {type ModalTabItem} from '../common/ModalTabs/ModalTabs';

export type StockDetailTab = 'chart' | 'history' | 'financials' | 'news';

export default function StockDetailTabs({active, onChange, supportsFinancials = true}: {
    active: StockDetailTab; onChange: (tab: StockDetailTab) => void; supportsFinancials?: boolean;
}) {
    const {t} = useTranslation('main');
    const tabs: ModalTabItem<StockDetailTab>[] = [
        {key: 'chart', label: t('stockAnalysis.history.chart')},
        {key: 'history', label: t('stockAnalysis.history.tab')},
    ];
    if (supportsFinancials) tabs.push({key: 'financials', label: t('stockAnalysis.financials.tab')});
    tabs.push({key: 'news', label: t('stockAnalysis.news.tab')});
    return <div className="stock-analysis-detail-tabs">
        <ModalTabs tabs={tabs} activeKey={active} onChange={onChange}/>
    </div>;
}
