import React, { useEffect, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../context/useAuth';
import { authApi } from '../api/auth';
import { getApiError } from '../api/client';
import { Lock, LogIn, Moon, Sun } from 'lucide-react';
import { PiggyAnimation } from '../components/PiggyCartoon';
import { useTheme } from '../context/ThemeContext';
import { forgetAccount, getRememberedAccount } from '../utils/rememberedAccount';

export const Login = () => {
    const [account, setAccount] = useState(getRememberedAccount);
    // Whether the server can be unlocked without naming an account; null until it answers.
    const [canUnlock, setCanUnlock] = useState<boolean | null>(null);
    const [byEmail, setByEmail] = useState(false);
    const [email, setEmail] = useState(account?.email ?? '');
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');
    const [isLoading, setIsLoading] = useState(false);

    const { login } = useAuth();
    const { theme, toggleTheme } = useTheme();
    const navigate = useNavigate();

    // The very first visit creates the account and its password instead.
    useEffect(() => {
        let active = true;
        authApi.setupStatus().then(status => {
            if (!active) return;
            if (status.needs_setup) navigate('/register', { replace: true, state: { firstAccount: true } });
            else setCanUnlock(!!status.can_unlock);
        }).catch(() => {
            // Signing in reports connection problems.
            if (active) setCanUnlock(false);
        });
        return () => { active = false; };
    }, [navigate]);

    const unlocking = !!account || (!!canUnlock && !byEmail);
    const checking = !account && canUnlock === null;

    const switchAccount = () => {
        forgetAccount();
        setByEmail(true);
        setAccount(null);
        setEmail('');
        setPassword('');
        setError('');
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError('');
        setIsLoading(true);

        try {
            const data = unlocking && !account ? await authApi.unlock(password) : await authApi.login(email, password);
            localStorage.setItem('piggy_token', data.access_token);
            const user = await authApi.testToken();
            login(data.access_token, user);
            navigate('/');
        } catch (err: unknown) {
            const message = getApiError(err, 'Could not reach PiggyNest. Check that it is running.');
            setError(account && message === 'Incorrect email or password' ? 'Incorrect password' : message);
            localStorage.removeItem('piggy_token');
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <div className="auth-page-wrapper">
            <button
                type="button"
                className="btn btn-secondary auth-theme-toggle"
                onClick={toggleTheme}
                aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            >
                {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            <div className="split-screen-card">
                {/* Left Side: Gorgeous Cartoon Animation Panel (Refactored) */}
                <PiggyAnimation 
                    title="PiggyNest" 
                    subtitle="Save your gold coins, build up your nests, and grow your wealth in the cutest way!" 
                />

                {/* Right Side: Clean Modern Form */}
                <div className="split-screen-right">
                    <div className="text-center mb-6">
                        <div 
                            style={{ 
                                display: 'inline-flex', 
                                alignItems: 'center', 
                                justifyContent: 'center', 
                                width: '52px', 
                                height: '52px', 
                                borderRadius: '50%',
                                backgroundColor: 'var(--accent-light)', 
                                color: 'var(--accent-primary)',
                                marginBottom: '0.75rem'
                            }}
                        >
                            {unlocking || checking ? <Lock size={24} /> : <LogIn size={24} />}
                        </div>
                        <h1 className="text-2xl font-bold" style={{ fontSize: '1.5rem', marginBottom: '0.25rem', overflowWrap: 'anywhere' }}>{account ? `Welcome back, ${account.username}` : 'Welcome Back'}</h1>
                        <p className="text-muted text-sm font-semibold">{checking ? 'Opening PiggyNest...' : unlocking ? 'Enter your password to unlock PiggyNest' : 'Sign in once; after that this browser only asks for your password'}</p>
                    </div>

                    {error && (
                        <div 
                            role="alert"
                            className="text-xs text-center font-semibold animate-fade-in"
                            style={{ 
                                color: 'var(--danger)',
                                marginBottom: '1.25rem'
                            }}
                        >
                            {error}
                        </div>
                    )}

                    {!checking && <><form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
                        {/* Kept in the form while hidden so password managers know which account this is. */}
                        {(account || !unlocking) && <div hidden={!!account}>
                            <label htmlFor="login-email" className="block text-xs font-semibold mb-2" style={{ color: 'var(--text-secondary)' }}>Email Address</label>
                            <input
                                id="login-email"
                                type="email"
                                autoComplete="username"
                                required
                                className="input-field"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                placeholder="you@example.com"
                                style={{ padding: '0.75rem 1rem' }}
                            />
                        </div>}
                        <div>
                            <label htmlFor="login-password" className="block text-xs font-semibold mb-2" style={{ color: 'var(--text-secondary)' }}>Password</label>
                            <input
                                id="login-password"
                                type="password"
                                autoComplete="current-password"
                                autoFocus={unlocking}
                                required
                                className="input-field"
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                placeholder="••••••••"
                                style={{ padding: '0.75rem 1rem' }}
                            />
                        </div>

                        <button
                            type="submit"
                            disabled={isLoading}
                            className="btn btn-primary w-full"
                            style={{ marginTop: '1.75rem', padding: '0.75rem 1.25rem', borderRadius: '14px' }}
                        >
                            {unlocking ? (isLoading ? 'Unlocking...' : 'Unlock') : (isLoading ? 'Signing in...' : 'Sign In')}
                        </button>
                    </form>

                    <div className="flex justify-center gap-4 text-xs font-semibold" style={{ marginTop: '1rem', color: 'var(--accent-primary)' }}>
                        {!unlocking && <Link to="/recover-username">Forgot username?</Link>}
                        <Link to="/reset-password">Forgot password?</Link>
                    </div>

                    {unlocking ? (
                        <button type="button" className="auth-text-button" onClick={switchAccount}>Use another account</button>
                    ) : canUnlock ? (
                        <button type="button" className="auth-text-button" onClick={() => { setByEmail(false); setError(''); }}>Unlock with only the password</button>
                    ) : (
                        <p className="text-center text-xs font-semibold" style={{ marginTop: '1.75rem', color: 'var(--text-secondary)' }}>
                            Don't have an account?{' '}
                            <Link to="/register" className="font-bold" style={{ color: 'var(--accent-primary)', textDecoration: 'underline' }}>
                                Create account
                            </Link>
                        </p>
                    )}</>}
                </div>
            </div>
        </div>
    );
};
