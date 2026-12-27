import {useTranslation} from 'react-i18next';
import {balance, recoveryRate} from '../../services/manualTrade';

export default function AccountRecovery({funds}: {funds: ReturnType<typeof balance>}) {
    const {t, i18n} = useTranslation('main');
    if (!(funds.profit < 0)) return null;
    const rate = recoveryRate(funds);
    const value = rate === null ? '–' : rate < 0.01 ? '<0.01%' :
        '+' + rate.toLocaleString(i18n.language, {minimumFractionDigits: 2, maximumFractionDigits: 2}) + '%';
    return <span className="account-recovery">
        <span>{t('stockAnalysis.trade.recoveryRate')}</span>
        <b>{value}</b>
    </span>;
}
