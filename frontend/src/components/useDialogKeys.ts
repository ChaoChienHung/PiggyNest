import { useEffect, type RefObject } from 'react';

/** Escape and Tab handling for a modal panel; layers opened above it keep their own keys. */
export const useDialogKeys = (panelRef: RefObject<HTMLElement | null>, onEscape: () => void) => {
    useEffect(() => {
        const handleKey = (event: KeyboardEvent) => {
            if (document.querySelector('.confirm-modal-backdrop')) return;
            if (event.key === 'Escape') {
                // An open dropdown or calendar takes Escape for itself.
                if (event.defaultPrevented || document.querySelector('.date-calendar-popover')) return;
                event.preventDefault();
                // Keep this same key press from reaching a confirmation it may open.
                event.stopPropagation();
                onEscape();
                return;
            }
            const panel = panelRef.current;
            if (event.key !== 'Tab' || !panel) return;
            const focusable = [...panel.querySelectorAll<HTMLElement>(
                'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
            )].filter(element => element.getClientRects().length > 0);
            if (!focusable.length) return;
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            const current = document.activeElement;
            if (event.shiftKey && (current === first || current === panel)) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && current === last) {
                event.preventDefault();
                first.focus();
            }
        };
        document.addEventListener('keydown', handleKey);
        return () => document.removeEventListener('keydown', handleKey);
    });
};
