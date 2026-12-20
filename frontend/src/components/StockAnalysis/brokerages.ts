import type {Brokerage} from '../../services/manualTrade';

export const brokerSites: Record<string, string> = {
    LS: 'https://openapi.ls-sec.co.kr/intro',
    KIS: 'https://apiportal.koreainvestment.com/login',
    KIWOOM: 'https://openapi.kiwoom.com/main/home',
    TOSS: 'https://www.tossinvest.com/',
};

export type Account = Brokerage & {
    account: string; isActive: string; expireDate?: string; memo?: string;
    adminUser: {loginId?: string; name?: string};
};
export type AccountView = {mode: 'edit' | 'memo' | 'history'; account: Account} | {mode: 'add'; account?: undefined};
