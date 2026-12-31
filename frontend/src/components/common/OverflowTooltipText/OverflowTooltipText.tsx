import {useLayoutEffect, useRef, useState} from 'react';
import {Tooltip} from '../Tooltip/Tooltip';

interface OverflowTooltipTextProps {
    text: string;
    className?: string;
    as?: 'strong' | 'span';
    align?: 'center' | 'start';
    focusable?: boolean;
    anchorWithinParent?: string;
    fontSize?: number;
    interactive?: boolean;
}

export default function OverflowTooltipText({text, fontSize, className, as: Tag = 'strong', align, anchorWithinParent, interactive, focusable = true}: OverflowTooltipTextProps) {
    const textRef = useRef<HTMLElement>(null);
    const [isOverflowing, setIsOverflowing] = useState(false);

    useLayoutEffect(() => {
        const element = textRef.current;
        if (!element) return;
        const updateOverflow = () => setIsOverflowing(element.scrollWidth > element.clientWidth);
        updateOverflow();
        const observer = new ResizeObserver(updateOverflow);
        observer.observe(element);
        return () => observer.disconnect();
    }, [text]);

    return <Tooltip fontSize={fontSize} content={isOverflowing ? text : ''} multiline size="medium" align={align} anchorWithinParent={anchorWithinParent} interactive={interactive}>
        <Tag className={className} ref={textRef} tabIndex={focusable ? (isOverflowing ? 0 : -1) : undefined}>{text}</Tag>
    </Tooltip>;
}
