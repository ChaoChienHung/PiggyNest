import { useSyncExternalStore } from 'react';

// Keep in step with the phone layout block at the end of index.css.
const query = window.matchMedia('(max-width: 640px)');
const subscribe = (onChange: () => void) => {
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
};

/** Whether the window is narrow enough for the phone layout. */
export const usePhoneLayout = () => useSyncExternalStore(subscribe, () => query.matches);
