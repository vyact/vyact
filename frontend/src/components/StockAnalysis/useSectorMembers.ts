import {useEffect, useState} from 'react';
import {investorTrends, type TrendResult} from '../../services/investorTrends';
import {sectorMemberQuery, type periods} from './sectorRankingData';

export default function useSectorMembers(id: number, groupDay: typeof periods[number], enabled = true) {
    const [result, setResult] = useState<TrendResult | null>();
    useEffect(() => {
        if (!enabled || result !== undefined) return;
        const controller = new AbortController();
        const {signal} = controller;
        void investorTrends.rankings(sectorMemberQuery(id, groupDay), signal)
            .then(data => {if (!signal.aborted) setResult(data);})
            .catch(() => {if (!signal.aborted) setResult(null);});
        return () => controller.abort();
    }, [id, groupDay, enabled, result]);
    return {result, retry: () => setResult(undefined)};
}
