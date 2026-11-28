import {useLayoutEffect, useRef, useState, type ReactNode} from 'react';

export interface ChartHoverPoint {
    x: number;
    y: number;
    chartWidth: number;
    chartHeight: number;
}

export default function ChartQuoteTooltip({point, children, className = ''}: {
    point: ChartHoverPoint;
    children: ReactNode;
    className?: string;
}) {
    const tooltip = useRef<HTMLDivElement>(null);
    const [{width, height}, setSize] = useState({width: 272, height: 240});

    useLayoutEffect(() => {
        const element = tooltip.current;
        if (!element) return;
        const measure = () => setSize({width: element.offsetWidth, height: element.offsetHeight});
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        return () => observer.disconnect();
    }, []);

    const left = Math.max(8, point.x + 40 + width <= point.chartWidth - 8
        ? point.x + 40 : point.x - width - 40);
    const top = Math.max(8, Math.min(
        (point.y - height - 18 >= 8 ? point.y - height - 18 : point.y + 18) - 50,
        point.chartHeight - height - 8,
    ));
    return <div ref={tooltip} className={`stock-chart-quote-tooltip ${className}`.trim()} style={{left, top}}>{children}</div>;
}
