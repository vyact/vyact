export const formatTradeTimestamp = (date?: string) => date?.replace('T', ' ').slice(0, 19) || '–';
