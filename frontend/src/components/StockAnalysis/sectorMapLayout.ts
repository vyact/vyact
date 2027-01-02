import {hierarchy, type HierarchyRectangularNode} from 'd3-hierarchy';
import type {MarketSector, SectorStock} from '../../services/stockAnalysis';
import {SECTOR_MAP_STOCK_LIMIT, sortPreviewStocks} from './sectorPreviewSort';

export const UNCLASSIFIED_INDUSTRY = '__unclassified__';
export const MIN_INDUSTRY_CAP_SHARE = 0.01;
export const MIN_INDUSTRY_AREA = 16000;
export const SECTOR_HEADER_HEIGHT = 24;
export const INDUSTRY_HEADER_HEIGHT = 24;
const DEFAULT_VIEWPORT = {width: 1600, height: 900};
const OVERVIEW_EQUAL_AREA_SHARE = 0.3;
const OVERVIEW_WEIGHT_EXPONENT = 0.75;
const OVERVIEW_STOCK_EQUAL_SHARE = 0.15;
const ZOOM_EQUAL_WEIGHT_SHARE = 0.35;
export interface IndustryGroup {name: string; sector: MarketSector; stocks: SectorStock[]}
export interface MapNode {
    sector?: MarketSector;
    industry?: IndustryGroup;
    remainder?: boolean;
    stock?: SectorStock;
    weight?: number;
    children?: MapNode[];
}

export function stockIndustry(stock: SectorStock): string {
    return stock.industry?.trim() || UNCLASSIFIED_INDUSTRY;
}

function stockNodes(entries: SectorStock[]): MapNode[] {
    return entries.map(stock => ({stock, weight: stock.weight}));
}

function sectorNode(sector: MarketSector, stocks: SectorStock[], stockLimit: number, remainder = false): MapNode {
    const entries = sortPreviewStocks(stocks, false, stockLimit);
    const weight = entries.reduce((total, stock) => total + stock.weight, 0);
    const quoted = entries.filter(stock => stock.change != null);
    const quotedWeight = quoted.reduce((total, stock) => total + stock.weight, 0);
    return {sector: {...sector, stocks: entries, stockCount: entries.length, weight,
        change: quotedWeight ? quoted.reduce((total, stock) => total + stock.weight * stock.change!, 0) / quotedWeight : null},
    remainder, children: stockNodes(entries)};
}

export interface MapSearchEntry {
    symbol: string;
    name: string;
    sector: MarketSector;
    industryName?: string;
    count: number;
}

export function mapSearchEntries(tree: MapNode, sectorName: (name: string) => string, industryName: (name: string) => string,
    expandedParent?: string) {
    const entries: MapSearchEntry[] = [];
    for (const node of tree.children ?? []) {
        const {industry} = node;
        const sector = industry?.sector ?? node.sector;
        if (!sector || (industry && sector.name === expandedParent)) continue;
        entries.push({
            symbol: JSON.stringify([sector.name, industry?.name]),
            name: industry ? industryName(industry.name) : sectorName(sector.name),
            sector, industryName: industry?.name, count: (industry ?? sector).stocks.length,
        });
    }
    return entries;
}

function displayGroups(sector: MarketSector, withIndustries: boolean, totalWeight: number, area: number, stockLimit: number): MapNode[] {
    if (!withIndustries) return [sectorNode(sector, sector.stocks, stockLimit)];
    if (!totalWeight || !sector.stocks.some(stock => stock.industry?.trim())) return [sectorNode(sector, sector.stocks, stockLimit)];
    const groups = new Map<string, SectorStock[]>();
    for (const stock of sector.stocks) {
        const name = stockIndustry(stock);
        const entries = groups.get(name) ?? [];
        entries.push(stock);
        groups.set(name, entries);
    }
    const result: MapNode[] = [];
    const remaining: SectorStock[] = [];
    for (const [name, entries] of groups) {
        const share = entries.reduce((total, stock) => total + stock.weight, 0) / totalWeight;
        if (name !== UNCLASSIFIED_INDUSTRY && share >= MIN_INDUSTRY_CAP_SHARE && share * area >= MIN_INDUSTRY_AREA) {
            const stocks = sortPreviewStocks(entries, false, stockLimit);
            result.push({industry: {name, sector, stocks}, children: stockNodes(stocks)});
        } else remaining.push(...entries);
    }
    if (!result.length) return [sectorNode(sector, sector.stocks, stockLimit)];
    if (remaining.length) result.push(sectorNode(sector, remaining, stockLimit, true));
    return result;
}

export function buildSectorMapTree(sectors: MarketSector[], selected: MarketSector | undefined, withIndustries: boolean,
    viewport = DEFAULT_VIEWPORT, fixedGroups = false, stockLimit = SECTOR_MAP_STOCK_LIMIT): MapNode {
    const sector = selected && sectors.find(item => item.name === selected.name);
    const visible = sector ? [sector] : sectors;
    const totalWeight = (fixedGroups ? sectors : visible).reduce((sum, item) => sum + item.stocks.reduce((total, stock) => total + stock.weight, 0), 0);
    const children = visible.flatMap(item => displayGroups(item, withIndustries, totalWeight, viewport.width * viewport.height, stockLimit));
    // A sector that has not been split already has its name in the page heading when zoomed.
    return {children: sector && children.length === 1 && children[0].sector && !children[0].remainder
        ? children[0].children : children};
}

export function mapHeaderHeight(node: HierarchyRectangularNode<MapNode>): number {
    if (node.data.sector) return node.y1 - node.y0 >= 34 ? SECTOR_HEADER_HEIGHT : 0;
    if (node.data.industry) return node.x1 - node.x0 >= 28 && node.y1 - node.y0 >= INDUSTRY_HEADER_HEIGHT + 8 ? INDUSTRY_HEADER_HEIGHT : 0;
    return 0;
}

export function weightSectorMapTree(tree: MapNode, zoomed: boolean) {
    const root = hierarchy(tree).sum(node => node.weight ?? 0);
    if (zoomed) {
        const stockCount = root.leaves().filter(node => node.data.stock).length;
        const equalWeight = stockCount ? (root.value ?? 0) * ZOOM_EQUAL_WEIGHT_SHARE / stockCount : 0;
        root.sum(node => node.stock ? (node.weight ?? 0) * (1 - ZOOM_EQUAL_WEIGHT_SHARE) + equalWeight : 0);
    } else {
        const groups = root.children?.filter(group => group.children && (group.value ?? 0) > 0) ?? [];
        if (groups.length) {
            // Compress large groups while keeping a baseline area for even the smallest group.
            const adjusted = groups.map(group => (group.value ?? 0) ** OVERVIEW_WEIGHT_EXPONENT);
            const total = adjusted.reduce((sum, value) => sum + value, 0);
            const baseline = OVERVIEW_EQUAL_AREA_SHARE / groups.length;
            const weights = new Map<MapNode, number>();
            for (const [index, group] of groups.entries()) {
                const share = baseline + (1 - OVERVIEW_EQUAL_AREA_SHARE) * adjusted[index] / total;
                const area = (root.value ?? 0) * share;
                const leaves = group.leaves();
                const equalArea = area * OVERVIEW_STOCK_EQUAL_SHARE / leaves.length;
                const scale = area * (1 - OVERVIEW_STOCK_EQUAL_SHARE) / group.value!;
                for (const leaf of leaves) weights.set(leaf.data, (leaf.value ?? 0) * scale + equalArea);
            }
            root.sum(node => weights.get(node) ?? node.weight ?? 0);
        }
    }
    return root.sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
}
