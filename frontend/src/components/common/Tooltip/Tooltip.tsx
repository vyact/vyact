import {cloneElement, isValidElement, type ReactElement, type ReactNode, useCallback, useEffect, useId, useLayoutEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import './Tooltip.css';

type TooltipSize = 'small' | 'medium';
type TooltipProps = {content: ReactNode; multiline?: boolean; size?: TooltipSize; fontSize?: number; hoverOnly?: boolean; placement?: 'above' | 'below' | 'left'; align?: 'center' | 'start'; anchorWithinParent?: string; interactive?: boolean; children: ReactElement};
const tooltipContentRegistry = new Map<string, ReactNode>();
const copiedTooltipEvent = 'vyact:show-copied-tooltip';

export function showCopiedTooltip(target: HTMLElement, content: string) {
    requestAnimationFrame(() => {
        if (target.isConnected) window.dispatchEvent(new CustomEvent(copiedTooltipEvent, {detail: {target, content}}));
    });
}

export function Tooltip({content, multiline, size = 'small', fontSize, hoverOnly = false, placement = 'above', align = 'center', anchorWithinParent, interactive = false, children}: TooltipProps) {
    const tooltipId = useId();
    useEffect(() => {
        tooltipContentRegistry.set(tooltipId, content);
        return () => { tooltipContentRegistry.delete(tooltipId); };
    }, [content, tooltipId]);
    if (!isValidElement(children)) return children;
    return cloneElement(children, {
        'data-instant-tooltip': typeof content === 'string' ? content : '',
        'data-instant-tooltip-id': tooltipId,
        ...(multiline ? {'data-instant-tooltip-multiline': ''} : {}),
        'data-instant-tooltip-size': size,
        'data-instant-tooltip-font-size': fontSize,
        'data-instant-tooltip-placement': placement,
        'data-instant-tooltip-align': align,
        'data-instant-tooltip-anchor': anchorWithinParent,
        'data-instant-tooltip-passive': interactive ? undefined : '',
        'data-instant-tooltip-hover-only': hoverOnly ? '' : undefined,
        title: undefined,
    } as never);
}

type TooltipState = {content: ReactNode; x: number; y: number; targetTop: number; targetBottom: number; placement: 'above' | 'below' | 'left'; multiline: boolean; size: TooltipSize; fontSize?: number; alignStart: boolean; passive: boolean} | null;

const getTooltipTarget = (target: EventTarget | null) => {
    if (!(target instanceof Element) || target.closest('[data-tooltip-disabled]')) return null;
    return target.closest<HTMLElement>('[data-instant-tooltip], [title], [data-vyact-tooltip-title]');
};

const adoptNativeTitle = (target: Element) => {
    if (!(target instanceof HTMLElement)) return;
    const nativeTitle = target.getAttribute('title');
    if (!nativeTitle) return;
    target.dataset.vyactTooltipTitle = nativeTitle;
    target.removeAttribute('title');
};

export function TooltipProvider({children}: {children: ReactNode}) {
    const [tooltip, setTooltip] = useState<TooltipState>(null);
    const activeTargetRef = useRef<HTMLElement | null>(null);
    const clickedTargetRef = useRef<HTMLElement | null>(null);
    const tooltipRef = useRef<HTMLDivElement | null>(null);
    const hideTimer = useRef<number | undefined>(undefined);

    const show = useCallback((target: HTMLElement, contentOverride?: string) => {
        window.clearTimeout(hideTimer.current);
        adoptNativeTitle(target);
        const content = contentOverride || target.dataset.instantTooltip
            || tooltipContentRegistry.get(target.dataset.instantTooltipId || '')
            || target.dataset.vyactTooltipTitle;
        const rect = target.getBoundingClientRect();
        const isLongNativeTitle = Boolean(target.dataset.vyactTooltipTitle && target.dataset.vyactTooltipTitle.length > 48);
        const multiline = target.hasAttribute('data-instant-tooltip-multiline') || isLongNativeTitle;
        const size = target.dataset.instantTooltipSize === 'medium' ? 'medium' : 'small';
        const pixels = Number(target.dataset.instantTooltipFontSize);
        const fontSize = Number.isFinite(pixels) && pixels > 0 ? pixels : undefined;
        const alignStart = target.dataset.instantTooltipAlign === 'start';
        const anchorSelector = target.dataset.instantTooltipAnchor;
        const anchor = anchorSelector ? target.parentElement?.querySelector(anchorSelector) : null;
        const anchorRect = anchor?.getBoundingClientRect() ?? rect;
        const x = alignStart ? anchorRect.left : anchorRect.left + anchorRect.width / 2;
        if (!content && activeTargetRef.current === target) {
            activeTargetRef.current = null;
            setTooltip(null);
        }
        if (content) {
            const wasActive = activeTargetRef.current === target;
            activeTargetRef.current = target;
            const nextTooltip: NonNullable<TooltipState> = {
                content,
                x,
                y: target.dataset.instantTooltipPlacement === 'below' ? rect.bottom : rect.top,
                targetTop: rect.top,
                targetBottom: rect.bottom,
                placement: target.dataset.instantTooltipPlacement === 'left' ? 'left'
                    : target.dataset.instantTooltipPlacement === 'below' ? 'below' : 'above',
                multiline,
                size,
                fontSize,
                alignStart,
                passive: target.hasAttribute('data-instant-tooltip-passive'),
            };
            setTooltip(current => current && wasActive
                && current.content === content && current.fontSize === fontSize && current.x === x && current.targetTop === rect.top
                ? current : nextTooltip);
        }
    }, []);

    useEffect(() => {
        const onCopiedTooltip = (event: Event) => {
            const {target, content} = (event as CustomEvent<{target: HTMLElement; content: string}>).detail;
            if (target.isConnected) show(target, content);
        };
        window.addEventListener(copiedTooltipEvent, onCopiedTooltip);
        return () => window.removeEventListener(copiedTooltipEvent, onCopiedTooltip);
    }, [show]);

    useLayoutEffect(() => {
        const adoptTitlesWithin = (root: ParentNode) => {
            if (root instanceof Element && root.hasAttribute('title')) adoptNativeTitle(root);
            root.querySelectorAll?.('[title]').forEach(adoptNativeTitle);
        };
        adoptTitlesWithin(document.body);
        const observer = new MutationObserver(records => {
            // Removing a hovered trigger does not reliably emit pointerout/blur.
            if (activeTargetRef.current && !activeTargetRef.current.isConnected) {
                activeTargetRef.current = null;
                setTooltip(null);
            }
            if (clickedTargetRef.current && !clickedTargetRef.current.isConnected) clickedTargetRef.current = null;
            records.forEach(record => {
                if (record.type === 'attributes') {
                    if (record.attributeName === 'data-instant-tooltip-font-size') {
                        if (record.target === activeTargetRef.current) show(activeTargetRef.current);
                        return;
                    }
                    adoptNativeTitle(record.target as Element);
                    if (record.attributeName === 'data-instant-tooltip'
                        && record.target instanceof HTMLElement
                        && record.target === clickedTargetRef.current
                        && !record.target.hasAttribute('data-tooltip-show-on-change')) {
                        clickedTargetRef.current = null;
                        if (!record.target.matches(':hover') && activeTargetRef.current === record.target) {
                            activeTargetRef.current = null;
                            setTooltip(null);
                            return;
                        }
                    }
                    if (record.attributeName === 'data-instant-tooltip'
                        && record.target instanceof HTMLElement
                        && (document.activeElement === record.target || clickedTargetRef.current === record.target
                            || (record.target.dataset.instantTooltipAlign === 'start' && record.target.matches(':hover'))
                            || record.target.hasAttribute('data-tooltip-show-on-change'))) {
                        show(record.target);
                        if (record.target.hasAttribute('data-tooltip-show-on-change')) {
                            const copiedTarget = record.target;
                            const copiedLabel = copiedTarget.dataset.instantTooltip;
                            requestAnimationFrame(() => {
                                if (copiedTarget.isConnected && copiedTarget.dataset.instantTooltip === copiedLabel) show(copiedTarget);
                            });
                        }
                        return;
                    }
                    if (record.target === activeTargetRef.current) {
                        const label = activeTargetRef.current.dataset.instantTooltip
                            ?? activeTargetRef.current.dataset.vyactTooltipTitle;
                        if (label) setTooltip(current => current && current.content !== label
                            ? {...current, content: label} : current);
                    }
                    return;
                }
                record.addedNodes.forEach(node => {
                    if (node instanceof Element) adoptTitlesWithin(node);
                });
            });
        });
        observer.observe(document.body, {subtree: true, childList: true, attributes: true, attributeFilter: ['title', 'data-instant-tooltip', 'data-instant-tooltip-font-size']});
        return () => observer.disconnect();
    }, [show]);

    // Initially anchor to the trigger itself, then correct only when the rendered
    // tooltip would leave the viewport. Using a fixed maximum width here shifts
    // short tooltips too far from their trigger in narrow or zoomed windows.
    useLayoutEffect(() => {
        if (!tooltip || !tooltipRef.current) return;

        const rect = tooltipRef.current.getBoundingClientRect();
        const viewportMargin = 12;
        if (tooltip.placement === 'left') {
            const target = activeTargetRef.current?.getBoundingClientRect();
            const x = (target?.left ?? 0) - rect.width - 10;
            if (x < viewportMargin) {
                setTooltip({...tooltip, placement: 'below', y: tooltip.targetBottom});
                return;
            }
            const center = (tooltip.targetTop + tooltip.targetBottom) / 2;
            const y = Math.max(viewportMargin, Math.min(center - rect.height / 2, window.innerHeight - rect.height - viewportMargin));
            if (tooltip.x !== x || tooltip.y !== y) setTooltip({...tooltip, x, y});
            return;
        }
        const horizontalOffset = rect.right > window.innerWidth - viewportMargin
            ? window.innerWidth - viewportMargin - rect.right
            : rect.left < viewportMargin
                ? viewportMargin - rect.left
                : 0;

        const above = Math.max(0, tooltip.targetTop - viewportMargin - 10);
        const below = Math.max(0, window.innerHeight - tooltip.targetBottom - viewportMargin - 10);
        const preferredSpace = tooltip.placement === 'above' ? above : below;
        const otherSpace = tooltip.placement === 'above' ? below : above;
        const placement = rect.height > preferredSpace && otherSpace > preferredSpace
            ? tooltip.placement === 'above' ? 'below' : 'above'
            : tooltip.placement;
        const available = placement === 'above' ? above : below;
        tooltipRef.current.style.maxHeight = `${Math.min(available, tooltip.size === 'medium' ? 360 : window.innerHeight - 24)}px`;
        tooltipRef.current.style.overflowY = 'auto';
        const element = tooltipRef.current;
        element.toggleAttribute('data-scrollable', element.scrollHeight > element.clientHeight);
        if (horizontalOffset || placement !== tooltip.placement) {
            setTooltip(current => current && current.x === tooltip.x
                ? {...current, x: current.x + horizontalOffset, placement, y: placement === 'above' ? current.targetTop : current.targetBottom}
                : current);
        }
    }, [tooltip]);

    useEffect(() => {
        const hideTooltip = () => {
            activeTargetRef.current = null;
            setTooltip(null);
        };
        const hideOnScroll = (event: Event) => {
            if (tooltipRef.current?.contains(event.target as Node)) return;
            const target = activeTargetRef.current;
            if (target?.isConnected && (target.hasAttribute('data-tooltip-show-on-change') || clickedTargetRef.current === target)) show(target);
            else hideTooltip();
        };
        const closeOnEscape = (event: KeyboardEvent) => {
            if (event.key === 'Escape') hideTooltip();
        };
        window.addEventListener('scroll', hideOnScroll, true);
        window.addEventListener('resize', hideTooltip);
        window.addEventListener('keydown', closeOnEscape, true);
        const hideOnOutsideClick = (event: PointerEvent | MouseEvent) => {
            if (!activeTargetRef.current?.contains(event.target as Node) && !tooltipRef.current?.contains(event.target as Node)) {
                clickedTargetRef.current = null;
                hideTooltip();
            }
        };
        window.addEventListener('pointerdown', hideOnOutsideClick, true);
        window.addEventListener('click', hideOnOutsideClick, true);
        return () => {
            window.clearTimeout(hideTimer.current);
            window.removeEventListener('scroll', hideOnScroll, true);
            window.removeEventListener('resize', hideTooltip);
            window.removeEventListener('keydown', closeOnEscape, true);
            window.removeEventListener('pointerdown', hideOnOutsideClick, true);
            window.removeEventListener('click', hideOnOutsideClick, true);
        };
    }, [show]);

    return <>
        <div onPointerOver={event => { const target = getTooltipTarget(event.target); if (target) show(target); }}
             onPointerDownCapture={event => { const target = getTooltipTarget(event.target); if (target) { clickedTargetRef.current = target; show(target); } }}
             onClickCapture={event => { const target = getTooltipTarget(event.target); if (target) { clickedTargetRef.current = target; show(target); } }}
             onPointerOut={event => { const target = getTooltipTarget(event.target); if (target && target === activeTargetRef.current && !target.hasAttribute('data-tooltip-show-on-change') && !target.contains(event.relatedTarget as Node) && !tooltipRef.current?.contains(event.relatedTarget as Node) && !target.matches(':hover')) {
                 const hide = () => {
                     if (activeTargetRef.current !== target || target.matches(':hover') || tooltipRef.current?.matches(':hover')) return;
                     activeTargetRef.current = null;
                     if (clickedTargetRef.current === target) clickedTargetRef.current = null;
                     setTooltip(null);
                 };
                 const scrollable = tooltipRef.current?.hasAttribute('data-scrollable');
                 if (scrollable || (target.dataset.instantTooltipSize === 'medium' && !target.hasAttribute('data-instant-tooltip-passive'))) {
                     // Allow the pointer to cross the gap between the trigger and the tooltip.
                     window.clearTimeout(hideTimer.current);
                     hideTimer.current = window.setTimeout(hide, scrollable ? 300 : 150);
                 } else hide();
             } }}
             onFocusCapture={event => { const target = getTooltipTarget(event.target); if (target && !target.hasAttribute('data-instant-tooltip-hover-only')) show(target); }}
             onBlurCapture={event => {
                 if (tooltipRef.current?.matches('[data-scrollable]:hover')) return;
                 if (event.target === activeTargetRef.current && !activeTargetRef.current.hasAttribute('data-tooltip-show-on-change')) {
                     activeTargetRef.current = null;
                     setTooltip(null);
                 }
             }}>
            {children}
        </div>
        {tooltip && createPortal(
            <div ref={tooltipRef} role="tooltip"
                className={['instant-tooltip', 'tooltip-typography', tooltip.placement, `size-${tooltip.size}`,
                    tooltip.multiline && 'multiline', tooltip.multiline && tooltip.alignStart && 'align-start',
                    tooltip.multiline && tooltip.passive && 'passive'].filter(Boolean).join(' ')}
                style={{left: tooltip.x, top: tooltip.y, fontSize: tooltip.fontSize}}
                onPointerOver={() => window.clearTimeout(hideTimer.current)}
                onPointerLeave={() => {
                    if (!activeTargetRef.current?.matches(':hover') && document.activeElement !== activeTargetRef.current) {
                        activeTargetRef.current = null;
                        setTooltip(null);
                    }
                }}>
                {tooltip.content}
            </div>,
            document.body,
        )}
    </>;
}
