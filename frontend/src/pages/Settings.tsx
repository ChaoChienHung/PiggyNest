import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/useAuth';
import { useTheme, type ThemeMode } from '../context/ThemeContext';
import { authApi } from '../api/auth';
import { User, AlertTriangle, Download, Upload, LayoutList } from 'lucide-react';
import { backupApi } from '../api/backup';
import { getApiError } from '../api/client';
import type { User as UserProfile } from '../types';
import { DATE_FORMATS, asDateFormat, formatDate, todayIsoDate } from '../utils/dates';
import { ThemedSelect } from '../components/ThemedSelect';
import { forgetAccount } from '../utils/rememberedAccount';
import { CategorySettings } from '../components/CategorySettings';
import { piggybanksApi } from '../api/piggybanks';
import { useRates } from '../context/useRates';
import { displayCurrencyOptions } from '../utils/currency';

export const Settings = () => {
    const { user, logout, updateUser } = useAuth();
    const { theme, setTheme } = useTheme();
    const { rates, saveRate, restoreWebRate } = useRates();
    const [heldCurrencies, setHeldCurrencies] = useState<string[]>([]);
    const [rateDrafts, setRateDrafts] = useState<Record<string, string>>({});
    const [rateErrors, setRateErrors] = useState<Record<string, string>>({});
    const [savingRate, setSavingRate] = useState<string | null>(null);

    useEffect(() => {
        let active = true;
        piggybanksApi.list().then((banks: { currency: string }[]) => {
            if (active) setHeldCurrencies([...new Set(banks.map(bank => bank.currency))].sort());
        }).catch(error => console.error('Could not load held currencies', error));
        return () => { active = false; };
    }, []);

    const [username, setUsername] = useState(user?.username || '');
    const [isUpdating, setIsUpdating] = useState(false);
    const [message, setMessage] = useState('');
    const [error, setError] = useState('');
    const [backupMessage, setBackupMessage] = useState('');
    const [backupError, setBackupError] = useState('');
    const [isImporting, setIsImporting] = useState(false);
    const [isExporting, setIsExporting] = useState(false);
    const importInputRef = useRef<HTMLInputElement>(null);
    const [displayMessage, setDisplayMessage] = useState('');
    const [displayError, setDisplayError] = useState('');
    const [isSavingDisplay, setIsSavingDisplay] = useState(false);

    const saveDisplay = async (save: () => Promise<UserProfile>) => {
        setDisplayMessage('');
        setDisplayError('');
        setIsSavingDisplay(true);
        try {
            const updatedUser = await save();
            updateUser(updatedUser);
            setDisplayMessage('Display preference saved.');
        } catch (err: unknown) {
            setDisplayError(getApiError(err, 'Could not save this preference.'));
        } finally {
            setIsSavingDisplay(false);
        }
    };

    const clearRateDraft = (currency: string) => setRateDrafts(current => {
        const next = { ...current };
        delete next[currency];
        return next;
    });

    const switchToWebRate = async (currency: string) => {
        setSavingRate(currency);
        setRateErrors(current => ({ ...current, [currency]: '' }));
        try {
            await restoreWebRate(currency);
            clearRateDraft(currency);
        } catch (err) {
            setRateErrors(current => ({ ...current, [currency]: getApiError(err, 'Could not switch to the web rate.') }));
        } finally {
            setSavingRate(null);
        }
    };

    const saveCurrencyRate = async (currency: string) => {
        const value = (rateDrafts[currency] ?? rates.find(rate => rate.currency === currency)?.rate_to_ntd.toString() ?? '').trim();
        if (!/^\d+(?:\.\d{1,4})?$/.test(value) || Number(value) <= 0 || !Number.isFinite(Number(value))) {
            setRateErrors(current => ({ ...current, [currency]: 'Enter a positive rate with up to four decimal places.' }));
            return;
        }
        setSavingRate(currency);
        setRateErrors(current => ({ ...current, [currency]: '' }));
        try {
            await saveRate(currency, Number(value));
            clearRateDraft(currency);
        } catch (err) {
            setRateErrors(current => ({ ...current, [currency]: getApiError(err, 'Could not save this rate.') }));
        } finally {
            setSavingRate(null);
        }
    };

    // NTD is the common reference, even when another display currency is selected.
    const rateCurrencies = [...new Set([...heldCurrencies, user?.display_currency ?? 'NTD'])]
        .filter(currency => currency !== 'NTD').sort();

    const handleExport = async () => {
        setBackupError('');
        setBackupMessage('');
        setIsExporting(true);
        try {
            await backupApi.export();
            setBackupMessage('Backup exported to piggynest-backup.xlsx.');
        } catch (err) {
            console.error(err);
            setBackupError('Could not export your backup.');
        } finally {
            setIsExporting(false);
        }
    };

    const handleImport = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file) return;
        setBackupError('');
        setBackupMessage('');
        setIsImporting(true);
        try {
            const result = await backupApi.import(file);
            setBackupMessage(`Imported ${result.piggy_banks_imported} piggy banks, ${result.transactions_imported} transactions, ${result.categories_imported} categories, ${result.plans_imported} plans, and ${result.notes_imported} notes. Return to Dashboard to see them.`);
        } catch (err: unknown) {
            setBackupError(getApiError(err, 'Could not import this backup.'));
        } finally {
            setIsImporting(false);
        }
    };

    const handleUpdate = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsUpdating(true);
        setMessage('');
        setError('');

        try {
            const updatedUser = await authApi.updateProfile(username);
            updateUser(updatedUser);
            setMessage('Profile updated successfully!');
        } catch (err: unknown) {
            console.error(err);
            setError(getApiError(err, 'Failed to update profile'));
        } finally {
            setIsUpdating(false);
        }
    };

    const handleDeleteAccount = async () => {
        const confirmMsg = "Are you absolutely sure you want to delete your entire PiggyNest account? This will permanently delete all your PiggyBanks, Transactions, and Categories. This action cannot be undone.";
        if (window.confirm(confirmMsg)) {
            try {
                await authApi.deleteAccount();
                alert('Your account has been successfully deleted. We are sorry to see you go!');
                logout();
                forgetAccount();
            } catch (err) {
                console.error(err);
                alert('Failed to delete account.');
            }
        }
    };

    return (
        <div className="settings-content animate-fade-in">
            <header className="mb-10">
                <h1 id="settings-dialog-title" className="text-3xl font-bold">Account Settings</h1>
                <p className="text-muted mt-1">Manage your profile and account preferences</p>
            </header>

            <div className="glass-panel p-8 mb-8">
                <h2 className="text-xl font-semibold mb-6 flex items-center gap-2">
                    <User size={20} className="text-accent-primary" /> Profile Settings
                </h2>

                {message && <div className="p-3 mb-4 text-sm text-success bg-success bg-opacity-10 border border-success border-opacity-20 rounded">{message}</div>}
                {error && <div className="p-3 mb-4 text-sm text-danger bg-danger bg-opacity-10 border border-danger border-opacity-20 rounded">{error}</div>}

                <form onSubmit={handleUpdate} className="flex flex-col gap-4">
                    <div>
                        <label className="block text-sm font-medium text-text-secondary mb-1">Email</label>
                        <input
                            type="email"
                            disabled
                            className="input-field opacity-50 cursor-not-allowed"
                            value={user?.email || ''}
                        />
                        <p className="text-xs text-muted mt-1">Email addresses cannot be changed currently.</p>
                    </div>
                    <div>
                        <label className="block text-sm font-medium text-text-secondary mb-1">Username</label>
                        <input
                            type="text"
                            required
                            className="input-field"
                            value={username}
                            onChange={(e) => setUsername(e.target.value)}
                        />
                    </div>

                    <div className="pt-2">
                        <button
                            type="submit"
                            disabled={isUpdating || username === user?.username}
                            className="btn btn-primary"
                        >
                            {isUpdating ? 'Saving...' : 'Save Changes'}
                        </button>
                    </div>
                </form>
            </div>

            <div className="glass-panel p-8 mb-8">
                <h2 className="text-xl font-semibold mb-2 flex items-center gap-2">
                    <LayoutList size={20} className="text-accent-primary" /> Display
                </h2>
                <p className="text-text-secondary text-sm mb-6">
                    These preferences are saved to your account and apply in the browser and the CLI.
                </p>
                {displayMessage && <p className="mb-4 text-success" role="status">{displayMessage}</p>}
                {displayError && <p className="mb-4 text-danger" role="alert">{displayError}</p>}
                <div className="settings-fields">
                    <div className="settings-field">
                        <label htmlFor="transactions-per-page" className="text-sm font-medium text-text-secondary">Transactions per page</label>
                        <ThemedSelect
                            id="transactions-per-page"
                            className="settings-select"
                            value={String(user?.transactions_per_page ?? 20)}
                            onChange={(value) => saveDisplay(() => authApi.updateTransactionsPerPage(Number(value)))}
                            disabled={isSavingDisplay}
                            options={[
                                { value: '10', label: '10' },
                                { value: '20', label: '20' },
                                { value: '50', label: '50' },
                                { value: '0', label: 'All' },
                            ]}
                        />
                    </div>
                    <div className="settings-field">
                        <label htmlFor="date-format" className="text-sm font-medium text-text-secondary">Date format</label>
                        <ThemedSelect
                            id="date-format"
                            className="settings-select"
                            value={asDateFormat(user?.date_format)}
                            onChange={(value) => saveDisplay(() => authApi.updateDateFormat(value))}
                            disabled={isSavingDisplay}
                            options={DATE_FORMATS.map(format => ({ value: format, label: format }))}
                        />
                        <p className="text-xs text-muted">
                            Example: {formatDate(todayIsoDate(), asDateFormat(user?.date_format))}. Dates are typed in this format too.
                        </p>
                    </div>
                    <div className="settings-field">
                        <label htmlFor="display-currency" className="text-sm font-medium text-text-secondary">Display currency</label>
                        <ThemedSelect
                            id="display-currency"
                            className="settings-select"
                            value={user?.display_currency ?? 'NTD'}
                            onChange={(value) => saveDisplay(() => authApi.updateDisplayCurrency(value))}
                            disabled={isSavingDisplay}
                            options={displayCurrencyOptions(heldCurrencies, user?.display_currency)}
                        />
                    </div>
                    <div className="settings-field">
                        <label htmlFor="app-theme" className="text-sm font-medium text-text-secondary">Appearance</label>
                        <ThemedSelect
                            id="app-theme"
                            className="settings-select"
                            value={theme}
                            onChange={(value) => setTheme(value as ThemeMode)}
                            options={[
                                { value: 'light', label: 'Light (Soft Pastel)' },
                                { value: 'dark', label: 'Dark (Soft Dark-Plum)' },
                            ]}
                        />
                    </div>
                </div>
                <div className="settings-rates">
                    <h3 className="font-semibold">Exchange rates</h3>
                    <p className="text-sm text-text-secondary">Rates update daily from <a className="text-accent-primary" href="https://frankfurter.dev" target="_blank" rel="noreferrer">Frankfurter</a>.
                        Save your own to use it instead. Rates are for display and estimates only.</p>
                    {rateCurrencies.length === 0 && <p className="text-sm text-muted">No other currencies need a rate yet.</p>}
                    {rateCurrencies.map(currency => {
                        const saved = rates.find(rate => rate.currency === currency);
                        return <div key={currency} className="settings-rate-row">
                            <label htmlFor={`rate-${currency}`}>1 {currency} =</label>
                            <input
                                id={`rate-${currency}`}
                                className="input-field"
                                type="text"
                                inputMode="decimal"
                                placeholder="0.00"
                                value={rateDrafts[currency] ?? saved?.rate_to_ntd.toString() ?? ''}
                                onChange={event => setRateDrafts(current => ({ ...current, [currency]: event.target.value }))}
                                aria-invalid={!!rateErrors[currency]}
                                aria-describedby={rateErrors[currency] ? `rate-error-${currency}` : undefined}
                            />
                            <span>NTD</span>
                            <button type="button" className="btn btn-secondary" disabled={savingRate !== null || rateDrafts[currency] === undefined} onClick={() => saveCurrencyRate(currency)}>
                                {savingRate === currency ? 'Saving…' : 'Save'}
                            </button>
                            {saved?.source === 'manual' && saved.web_rate_to_ntd !== null && (
                                <button type="button" className="btn btn-secondary" disabled={savingRate !== null} onClick={() => switchToWebRate(currency)}>
                                    Use web rate ({saved.web_rate_to_ntd})
                                </button>
                            )}
                            {saved && <span className="text-xs text-muted">
                                {{ manual: 'Your rate', web: 'Web rate', default: 'Default rate' }[saved.source]} · {formatDate(saved.updated_at, asDateFormat(user?.date_format))}
                            </span>}
                            {rateErrors[currency] && <span id={`rate-error-${currency}`} className="text-sm text-danger" role="alert">{rateErrors[currency]}</span>}
                        </div>;
                    })}
                </div>
            </div>

            <CategorySettings />

            <div className="glass-panel p-8 mb-8">
                <h2 className="text-xl font-semibold mb-2">Backup your Piggy Banks</h2>
                <p className="text-text-secondary text-sm mb-6">
                    Export all your piggy banks, transactions, categories, financial plans, and finance notes to one Excel file. Import adds the backup contents to this account (imported plans stay disabled if an active plan already exists). If a bank name already exists, the whole import is rejected; no existing data is replaced.
                </p>
                {backupMessage && <p className="mb-4 text-success" role="status">{backupMessage}</p>}
                {backupError && <p className="mb-4 text-danger" role="alert">{backupError}</p>}
                <div className="backup-actions">
                    <button type="button" className="btn btn-secondary backup-action-button" onClick={handleExport} disabled={isExporting}>
                        <Download size={18} /> {isExporting ? 'Exporting...' : 'Export Excel'}
                    </button>
                    <button
                        type="button"
                        className="btn btn-primary backup-action-button"
                        onClick={() => importInputRef.current?.click()}
                        disabled={isImporting}
                    >
                        <Upload size={18} /> {isImporting ? 'Importing...' : 'Import Excel'}
                    </button>
                    <input
                        ref={importInputRef}
                        type="file"
                        accept=".xlsx"
                        className="backup-file-input"
                        aria-label="Select an Excel backup to import"
                        onChange={handleImport}
                        disabled={isImporting}
                    />
                </div>
            </div>

            <div className="glass-panel p-8 border border-danger border-opacity-30 border-t-4 border-t-danger">
                <h2 className="text-xl font-semibold mb-2 flex items-center gap-2 text-danger">
                    <AlertTriangle size={20} /> Danger Zone
                </h2>
                <p className="text-text-secondary text-sm mb-6">
                    Deleting your account will permanently eradicate all data associated with it, including PiggyBanks, savings, transactions, and categories.
                </p>
                <button
                    onClick={handleDeleteAccount}
                    className="btn bg-danger hover:bg-red-600 text-white border-0"
                >
                    Delete Account Permanently
                </button>
            </div>
        </div>
    );
};
