import type { User } from '../types';

/** The account last used in this browser, so its unlock page needs only the password. */
export type RememberedAccount = Pick<User, 'email' | 'username'>;

const KEY = 'piggynest:account';

export const getRememberedAccount = (): RememberedAccount | null => {
    try {
        const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null');
        return typeof saved?.email === 'string' && typeof saved?.username === 'string'
            ? { email: saved.email, username: saved.username } : null;
    } catch {
        return null;
    }
};

/** Never stores the password. */
export const rememberAccount = ({ email, username }: RememberedAccount) => {
    try { localStorage.setItem(KEY, JSON.stringify({ email, username })); } catch { /* storage is optional */ }
};

export const forgetAccount = () => {
    try { localStorage.removeItem(KEY); } catch { /* storage is optional */ }
};
