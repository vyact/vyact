export const patternColors = {
    dark: {
        inside: '#c3cbd9', ascending: '#47e3bf', descending: '#ffc35c', range: '#9985ee',
        doubleBottom: '#45fff5', continuationW: '#b3ff52', inverseHeadShoulders: '#ffee42',
    },
    light: {
        inside: '#566276', ascending: '#007c69', descending: '#a45b00', range: '#7054c2',
        doubleBottom: '#00676f', continuationW: '#467100', inverseHeadShoulders: '#865900',
    },
};

export function getPatternColors() {
    return typeof document !== 'undefined' && document.documentElement.dataset.theme === 'light'
        ? patternColors.light : patternColors.dark;
}
