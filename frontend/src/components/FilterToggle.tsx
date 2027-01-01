import { SlidersHorizontal } from 'lucide-react';

interface FilterToggleProps {
    open: boolean;
    onToggle: () => void;
    /** How many filters are narrowing the list, so hidden ones are not forgotten. */
    active: number;
    controls: string;
}

/** Shows or hides a page's filters on a phone; wider screens always show them. */
export const FilterToggle = ({ open, onToggle, active, controls }: FilterToggleProps) => (
    <button type="button" className={`btn btn-secondary filter-toggle${active ? ' is-active' : ''}`}
        aria-expanded={open} aria-controls={controls} onClick={onToggle}>
        <SlidersHorizontal size={16} aria-hidden="true" /> {active ? `Filters (${active})` : 'Filters'}
    </button>
);
