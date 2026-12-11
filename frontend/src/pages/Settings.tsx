import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/useAuth';
import { useTheme, type ThemeMode } from '../context/ThemeContext';
import { authApi } from '../api/auth';
import { User, AlertTriangle, Download, Upload, LayoutList, SlidersHorizontal } from 'lucide-react';
import { backupApi } from '../api/backup';
import { getApiError } from '../api/client';
import type { User as UserProfile } from '../types';
import { DATE_FORMATS, asDateFormat, formatDate, todayIsoDate } from '../utils/dates';
import { ThemedSelect } from '../components/ThemedSelect';
import { piggybanksApi } from '../api/piggybanks';
import { useRates } from '../context/useRates';
import { displayCurrencyOptions } from '../utils/currency';

export const Settings = () => {
    const { user, logout, updateUser } = useAuth();
    const { theme, setTheme } = useTheme();
    const { rates, saveRate } = useRates();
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
    const [moduleMessage, setModuleMessage] = useState('');
    const [moduleError, setModuleError] = useState('');
    const [isSavingModule, setIsSavingModule] = useState(false);

    const toggleModule = async (
        field: 'monthly_planning_enabled' | 'finance_notes_enabled',
        nextValue: boolean,
    ) => {
        setModuleMessage('');
        setModuleError('');
        setIsSavingModule(true);
        try {
            const updatedUser = await authApi.updateFeatureFlags({ [field]: nextValue });
            updateUser(updatedUser);
            setModuleMessage('Module preferences saved.');
        } catch (err: unknown) {
            setModuleError(getApiError(err, 'Could not update module setting.'));
        } finally {
            setIsSavingModule(false);
        }
    };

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
            setRateDrafts(current => ({ ...current, [currency]: value }));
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
        setIsExporting(true);
        try {
            await backupApi.export();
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
            setBackupMessage(`Imported ${result.piggy_banks_imported} piggy banks, ${result.transactions_imported} transactions, and ${result.categories_imported} categories. Return to Dashboard to see them.`);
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
                    <h3 className="font-semibold">Fixed exchange rates</h3>
                    <p className="text-sm text-text-secondary">Rates are for display only. Enter how many NTD one unit of each currency is worth.</p>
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
                                placeholder="23.50"
                                value={rateDrafts[currency] ?? saved?.rate_to_ntd.toString() ?? ''}
                                onChange={event => setRateDrafts(current => ({ ...current, [currency]: event.target.value }))}
                                aria-invalid={!!rateErrors[currency]}
                                aria-describedby={rateErrors[currency] ? `rate-error-${currency}` : undefined}
                            />
                            <span>NTD</span>
                            <button type="button" className="btn btn-secondary" disabled={savingRate !== null} onClick={() => saveCurrencyRate(currency)}>
                                {savingRate === currency ? 'Saving…' : 'Save'}
                            </button>
                            {saved && <span className="text-xs text-muted">Updated {formatDate(saved.updated_at, asDateFormat(user?.date_format))}</span>}
                            {rateErrors[currency] && <span id={`rate-error-${currency}`} className="text-sm text-danger" role="alert">{rateErrors[currency]}</span>}
                        </div>;
                    })}
                </div>
            </div>

            <div className="glass-panel p-8 mb-8">
                <h2 className="text-xl font-semibold mb-2 flex items-center gap-2">
                    <SlidersHorizontal size={20} className="text-accent-primary" /> Optional Modules
                </h2>
                <p className="text-text-secondary text-sm mb-6">
                    Enable extra planning tools when you want them. Turning a module off only hides it; your saved data stays intact.
                </p>
                {moduleMessage && <p className="mb-4 text-success" role="status">{moduleMessage}</p>}
                {moduleError && <p className="mb-4 text-danger" role="alert">{moduleError}</p>}
                <div className="module-toggle-list">
                    <label className="module-toggle-row" htmlFor="toggle-monthly-planning">
                        <div>
                            <div className="module-toggle-title">Monthly Savings &amp; Budget Planning</div>
                            <p className="text-xs text-muted">
                                Allocate monthly income percentages to savings and spending buckets with live progress bars.
                            </p>
                        </div>
                        <span className="toggle-switch">
                            <input
                                id="toggle-monthly-planning"
                                type="checkbox"
                                role="switch"
                                checked={Boolean(user?.monthly_planning_enabled)}
                                disabled={isSavingModule}
                                onChange={(event) => toggleModule('monthly_planning_enabled', event.target.checked)}
                            />
                            <span className="toggle-switch-slider" aria-hidden="true" />
                        </span>
                    </label>
                    <label className="module-toggle-row" htmlFor="toggle-finance-notes">
                        <div>
                            <div className="module-toggle-title">Finance Notes</div>
                            <p className="text-xs text-muted">
                                Keep personal financial rules, monthly review reflections, and pin important notes to the top.
                            </p>
                        </div>
                        <span className="toggle-switch">
                            <input
                                id="toggle-finance-notes"
                                type="checkbox"
                                role="switch"
                                checked={Boolean(user?.finance_notes_enabled)}
                                disabled={isSavingModule}
                                onChange={(event) => toggleModule('finance_notes_enabled', event.target.checked)}
                            />
                            <span className="toggle-switch-slider" aria-hidden="true" />
                        </span>
                    </label>
                </div>
            </div>

            <div className="glass-panel p-8 mb-8">
                <h2 className="text-xl font-semibold mb-2">Backup your Piggy Banks</h2>
                <p className="text-text-secondary text-sm mb-6">
                    Export all your piggy banks and transactions to one Excel file. Import adds the banks in a backup to this account. If a bank name already exists, the whole import is rejected; no existing data is replaced.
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
