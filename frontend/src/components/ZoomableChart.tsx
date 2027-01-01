import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { ZoomOut } from 'lucide-react';
import { draggedPoints } from '../utils/chartZoom';

const DRAG_START = 6;
const HOLD_MS = 300;

interface ZoomableChartProps {
    className: string;
    label: string;
    title?: string;
    /** Each point's place across the plot, 0 to 1 (`pointPositions`). */
    positions: number[];
    rangeLabel: (first: number, last: number) => string;
    onZoom: (first: number, last: number) => void;
    /** Given while zoomed in. */
    onZoomOut?: () => void;
    children: ReactNode;
}

interface Press { id: number; x: number; y: number; left: number; width: number; offset: number; top: number; height: number; timer?: number; selecting: boolean }

/**
 * Press and drag across a chart to zoom into that stretch. Touch must hold first, so a swipe
 * still scrolls the page. A press without a drag stays a normal click on the chart.
 */
export const ZoomableChart = ({ className, label, title, positions, rangeLabel, onZoom, onZoomOut, children }: ZoomableChartProps) => {
    const rootRef = useRef<HTMLDivElement>(null);
    const pressRef = useRef<Press | null>(null);
    const skipClickRef = useRef(false);
    const [band, setBand] = useState<{ a: number; b: number; left: number; width: number; top: number; height: number } | null>(null);

    const cancel = () => {
        window.clearTimeout(pressRef.current?.timer);
        pressRef.current = null;
        setBand(null);
    };

    useEffect(() => {
        const root = rootRef.current;
        // React listens passively; only a non-passive listener can stop the page scrolling mid-drag.
        const holdPage = (event: Event) => { if (pressRef.current?.selecting) event.preventDefault(); };
        const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && pressRef.current) cancel(); };
        root?.addEventListener('touchmove', holdPage, { passive: false });
        root?.addEventListener('contextmenu', holdPage);
        window.addEventListener('keydown', onKey);
        return () => {
            window.clearTimeout(pressRef.current?.timer);
            root?.removeEventListener('touchmove', holdPage);
            root?.removeEventListener('contextmenu', holdPage);
            window.removeEventListener('keydown', onKey);
        };
    }, []);

    const at = (press: Press, x: number) => Math.min(1, Math.max(0, (x - press.left) / press.width));
    const select = (press: Press, x: number) => {
        press.selecting = true;
        setBand({ a: at(press, press.x), b: at(press, x), left: press.offset, width: press.width, top: press.top, height: press.height });
    };

    const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
        skipClickRef.current = false;
        if (pressRef.current) return cancel(); // a second finger
        if (event.button !== 0 || positions.length < 2 || (event.target as Element).closest('button')) return;
        const root = event.currentTarget;
        const plot = root.querySelector('.recharts-cartesian-grid-horizontal')?.getBoundingClientRect();
        if (!plot?.width || event.clientX < plot.left || event.clientX > plot.right || event.clientY > plot.bottom) return;
        const box = root.getBoundingClientRect();
        const press: Press = {
            id: event.pointerId, x: event.clientX, y: event.clientY, selecting: false,
            left: plot.left, width: plot.width, height: plot.height,
            offset: plot.left - box.left, top: plot.top - box.top,
        };
        if (event.pointerType === 'touch') press.timer = window.setTimeout(() => select(press, press.x), HOLD_MS);
        pressRef.current = press;
    };

    const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
        const press = pressRef.current;
        if (!press || press.id !== event.pointerId) return;
        if (!press.selecting) {
            if (Math.hypot(event.clientX - press.x, event.clientY - press.y) < DRAG_START) return;
            if (event.pointerType === 'touch') return cancel(); // moved before the hold: a scroll
        }
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.setPointerCapture(event.pointerId);
        select(press, event.clientX);
    };

    const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
        const press = pressRef.current;
        if (!press || press.id !== event.pointerId) return;
        const dragged = press.selecting && Math.abs(event.clientX - press.x) >= DRAG_START;
        skipClickRef.current = press.selecting;
        const [first, last] = draggedPoints(positions, at(press, press.x), at(press, event.clientX));
        cancel();
        if (dragged) onZoom(first, last);
    };

    const points = band && draggedPoints(positions, band.a, band.b);
    return (
        <div
            ref={rootRef}
            className={`${className} zoomable-chart${band ? ' is-selecting' : ''}`}
            title={title}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={cancel}
            onClickCapture={event => {
                if (skipClickRef.current && !(event.target as Element).closest('button')) event.stopPropagation();
                skipClickRef.current = false;
            }}
        >
            <div className="zoomable-chart-plot" role="img" aria-label={label}>{children}</div>
            {band && points && (
                <div className="chart-zoom-band" aria-hidden="true" style={{
                    left: band.left + Math.min(band.a, band.b) * band.width,
                    width: Math.abs(band.b - band.a) * band.width,
                    top: band.top,
                    height: band.height,
                }} />
            )}
            {band && points && <span className="chart-zoom-label" aria-hidden="true">{rangeLabel(points[0], points[1])}</span>}
            {onZoomOut && !band && (
                <button type="button" className="btn btn-secondary chart-zoom-out" onClick={onZoomOut}>
                    <ZoomOut size={16} aria-hidden="true" /> Zoom out
                </button>
            )}
        </div>
    );
};
