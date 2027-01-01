import React, { useState } from 'react';
import { useLocation, useNavigate, Link } from 'react-router-dom';
import { authApi } from '../api/auth';
import { getApiError } from '../api/client';
import { UserPlus } from 'lucide-react';
import { useAuth } from '../context/useAuth';
import { PiggyAnimation } from '../components/PiggyCartoon';

export const Register = () => {
    const [username, setUsername] = useState('');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [error, setError] = useState('');
    const [isLoading, setIsLoading] = useState(false);

    const navigate = useNavigate();
    const { login } = useAuth();
    const firstAccount = useLocation().state?.firstAccount === true;

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError('');

        if (password !== confirmPassword) {
            setError('Passwords do not match');
            return;
        }

        setIsLoading(true);

        try {
            await authApi.register(username, email, password);
        } catch (err: unknown) {
            setError(getApiError(err, 'Could not create the account.'));
            setIsLoading(false);
            return;
        }

        try {
            // Open PiggyNest at once; the password was typed twice already.
            const { access_token } = await authApi.login(email, password);
            localStorage.setItem('piggy_token', access_token);
            login(access_token, await authApi.testToken());
            navigate('/');
        } catch {
            localStorage.removeItem('piggy_token');
            navigate('/login');
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <div className="auth-page-wrapper">
            <div className="split-screen-card">
                {/* Left Side: Gorgeous Cartoon Animation Panel (Refactored) */}
                <PiggyAnimation 
                    title="PiggyNest" 
                    subtitle="Save your gold coins, build up your nests, and grow your wealth in the cutest way!" 
                />

                {/* Right Side: Clean Modern Form */}
                <div className="split-screen-right">
                    <div className="text-center mb-5">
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
                            <UserPlus size={24} />
                        </div>
                        <h1 className="text-2xl font-bold" style={{ fontSize: '1.5rem', marginBottom: '0.25rem' }}>{firstAccount ? 'Set Up PiggyNest' : 'Create Account'}</h1>
                        <p className="text-muted text-sm font-semibold">{firstAccount ? 'Choose a password; after this you only need it to unlock' : 'Start your savings journey with PiggyNest'}</p>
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

                    <form onSubmit={handleSubmit} className="flex flex-col gap-3">
                        <div>
                            <label htmlFor="register-username" className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--text-secondary)' }}>Username</label>
                            <input
                                id="register-username"
                                autoComplete="nickname"
                                type="text"
                                required
                                className="input-field"
                                value={username}
                                onChange={(e) => setUsername(e.target.value)}
                                placeholder="PiggyLover99"
                                style={{ padding: '0.7rem 0.95rem' }}
                            />
                        </div>
                        <div>
                            <label htmlFor="register-email" className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--text-secondary)' }}>Email Address</label>
                            <input
                                id="register-email"
                                autoComplete="username"
                                type="email"
                                required
                                className="input-field"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                placeholder="you@example.com"
                                style={{ padding: '0.7rem 0.95rem' }}
                            />
                        </div>
                        <div>
                            <label htmlFor="register-password" className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--text-secondary)' }}>Password</label>
                            <input
                                id="register-password"
                                autoComplete="new-password"
                                type="password"
                                required
                                className="input-field"
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                placeholder="••••••••"
                                style={{ padding: '0.7rem 0.95rem' }}
                            />
                        </div>
                        <div>
                            <label htmlFor="register-confirm" className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--text-secondary)' }}>Confirm Password</label>
                            <input
                                id="register-confirm"
                                autoComplete="new-password"
                                type="password"
                                required
                                className="input-field"
                                value={confirmPassword}
                                onChange={(e) => setConfirmPassword(e.target.value)}
                                placeholder="••••••••"
                                style={{ padding: '0.7rem 0.95rem' }}
                            />
                        </div>

                        <button
                            type="submit"
                            disabled={isLoading}
                            className="btn btn-primary w-full"
                            style={{ marginTop: '1.75rem', padding: '0.7rem 1.25rem', borderRadius: '14px' }}
                        >
                            {isLoading ? 'Creating...' : 'Create Account'}
                        </button>
                    </form>

                    {!firstAccount && (
                        <p className="text-center text-xs font-semibold" style={{ marginTop: '1.75rem', color: 'var(--text-secondary)' }}>
                            Already have an account?{' '}
                            <Link to="/login" className="font-bold" style={{ color: 'var(--accent-primary)', textDecoration: 'underline' }}>
                                Sign in
                            </Link>
                        </p>
                    )}
                </div>
            </div>
        </div>
    );
};
