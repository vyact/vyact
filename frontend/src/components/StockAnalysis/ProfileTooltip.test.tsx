import {renderToStaticMarkup} from 'react-dom/server';
import {expect, it, vi} from 'vitest';
import ProfileTooltip from './ProfileTooltip';
import {crosshairPriceFormatter} from './chartPriceFormat';

vi.mock('react-i18next', () => ({useTranslation: () => ({t: (key: string) => key, i18n: {resolvedLanguage: 'ko'}})}));

it.each([true, false])('shows the current price badge independently of POC (current: %s)', isCurrent => {
    for (const rank of [1, 2]) {
        const profile = {isCurrent, rank, count: 32, share: 0.1, top: 20, height: 12, width: 90,
            chartWidth: 500, row: {low: 100, high: 110, volume: 100}};
        const html = renderToStaticMarkup(<ProfileTooltip profile={profile} formatPrice={crosshairPriceFormatter('ko', 0)}
            point={{x: 10, y: 25, chartWidth: 500, chartHeight: 400}} rise="red" fall="blue"/>);
        expect(html.includes('stockAnalysis.profile.current')).toBe(isCurrent);
        expect(html.includes('POC')).toBe(rank === 1);
        expect(html.includes('opacity:0.15')).toBe(isCurrent);
    }
});
