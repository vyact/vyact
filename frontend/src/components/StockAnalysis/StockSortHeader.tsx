import './StockSortHeader.css';

export type StockSort<K extends string> = {key: K; descending: boolean};

export default function StockSortHeader<K extends string>({column, label, sort, onSort}: {
    column: K;
    label: string;
    sort: StockSort<K> | null;
    onSort: (next: StockSort<K>) => void;
}) {
    const active = sort?.key === column;
    return <th scope="col" className="stock-sort-header"
        aria-sort={!active ? 'none' : sort.descending ? 'descending' : 'ascending'}>
        <button type="button" onClick={() => onSort({key: column, descending: !active || !sort.descending})}>
            {label}{active && <span aria-hidden="true">{sort.descending ? '↓' : '↑'}</span>}
        </button>
    </th>;
}
