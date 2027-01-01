import React, { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/useAuth';
import { piggybanksApi } from '../api/piggybanks';
import type { PiggyBank, Balance, SavingsGoal } from '../types';
import { Plus, Lock, ArrowRight, Settings, Eye, EyeOff, Pin } from 'lucide-react';
import { FloatingTools } from '../components/FloatingTools';
import { HeaderQuickTools } from '../components/HeaderQuickTools';
import { ThemedSelect } from '../components/ThemedSelect';
import { AddTransactionDialog } from '../components/AddTransactionDialog';
import { SettingsDialog } from '../components/SettingsDialog';
import { ConfirmModal, type ModalVariant } from '../components/ConfirmModal';
import { formatMoney } from '../utils/money';
import { useRates } from '../context/useRates';
import { goalsApi } from '../api/goals';
import { convertAmount, displayCurrencyOptions } from '../utils/currency';
import { savingsPool } from '../utils/goals';
import { authApi } from '../api/auth';
import { ADD_ENTRY_EVENT, announceLedgerChange } from '../utils/ledgerEvents';

interface PiggyBankWithBalance extends PiggyBank {
    details?: Balance;
}

/**
 * Primary user interface displayed upon successful login.
 * Manages the aggregation of PiggyBanks, total Net Worth calculation, and Analytics mounting.
 */
export const Dashboard = () => {
    const { user, logout, updateUser } = useAuth();
    const { rates, isLoading: ratesLoading } = useRates();

    const [piggyBanks, setPiggyBanks] = useState<PiggyBankWithBalance[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [showCreate, setShowCreate] = useState(false);
    const [newName, setNewName] = useState('');
    const [goals, setGoals] = useState<SavingsGoal[]>([]);
    const [newCurrency, setNewCurrency] = useState('USD');
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [addOpen, setAddOpen] = useState(false);
    const [editingBanks, setEditingBanks] = useState(false);
    const [addedMessage, setAddedMessage] = useState('');
    const [quickToolsRefresh, setQuickToolsRefresh] = useState(0);
    const addButtonRef = React.useRef<HTMLButtonElement>(null);
    const settingsButtonRef = React.useRef<HTMLButtonElement>(null);

    // Modal state
    const [modalOpen, setModalOpen] = useState(false);
    const [modalConfig, setModalConfig] = useState<{
        title: string; message: string; variant: ModalVariant;
        confirmText?: string; alertOnly?: boolean;
        onConfirm: () => void;
    }>({ title: '', message: '', variant: 'info', onConfirm: () => {} });

    const showModal = useCallback((cfg: typeof modalConfig) => {
        setModalConfig(cfg);
        setModalOpen(true);
    }, []);
    const closeModal = useCallback(() => setModalOpen(false), []);

    const carouselRef = React.useRef<HTMLDivElement>(null);

    const scrollCarousel = (direction: 'left' | 'right') => {
        if (carouselRef.current) {
            const scrollAmount = direction === 'left' ? -340 : 340;
            carouselRef.current.scrollBy({ left: scrollAmount, behavior: 'smooth' });
        }
    };

    /**
     * Fetches all PiggyBanks belonging to the user and their respective current balances.
     * Maps these together into the `piggyBanks` state array.
     */
    const loadData = async () => {
        try {
            const pbs = await piggybanksApi.list();

            // Fetch balance for each piggy bank
            const pbsWithBalance = await Promise.all(
                pbs.map(async (pb: PiggyBank) => {
                    const details = await piggybanksApi.getBalance(pb.id);
                    return { ...pb, details };
                })
            );

            setPiggyBanks(pbsWithBalance);
            // Shown only as an extra line, so a failure must not hide the balances.
            setGoals(await goalsApi.list().catch(() => []));
        } catch (err) {
            console.error("Failed to load dashboard data", err);
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => {
        loadData();
    }, []);

    // The phone's bottom bar adds through this page's dialog, or its first PiggyBank form.
    const hasBanks = piggyBanks.length > 0;
    useEffect(() => {
        const openAdd = (event: Event) => {
            event.preventDefault();
            if (isLoading) return;
            setAddedMessage('');
            if (hasBanks) setAddOpen(true);
            else setShowCreate(true);
        };
        window.addEventListener(ADD_ENTRY_EVENT, openAdd);
        return () => window.removeEventListener(ADD_ENTRY_EVENT, openAdd);
    }, [hasBanks, isLoading]);

    /**
     * Form submission handler to dispatch the create API call for a new PiggyBank.
     * Prevents empty names and re-fetches the Dashboard state upon success.
     */
    const handleCreate = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!newName.trim()) return;

        try {
            await piggybanksApi.create(newName, newCurrency);
            setNewName('');
            setNewCurrency('USD');
            setShowCreate(false);
            loadData();
        } catch (err) {
            console.error("Failed to create piggy bank", err);
            showModal({ title: 'Creation Failed', message: 'Failed to create piggy bank. Please use alphanumeric names.', variant: 'warning', alertOnly: true, onConfirm: closeModal });
        }
    };

    /** Sum original balances by currency before converting each currency group. */
    const balancesByCurrency = piggyBanks.reduce((acc, pb) => {
        const bal = pb.details?.balance || 0;
        acc[pb.currency] = (acc[pb.currency] || 0) + bal;
        return acc;
    }, {} as Record<string, number>);
    const availableByCurrency = piggyBanks.reduce((acc, pb) => {
        const avail = pb.details?.available_balance ?? pb.details?.balance ?? 0;
        acc[pb.currency] = (acc[pb.currency] || 0) + avail;
        return acc;
    }, {} as Record<string, number>);
    const pendingByCurrency = piggyBanks.reduce((acc, pb) => {
        const pend = pb.details?.pending_amount || 0;
        acc[pb.currency] = (acc[pb.currency] || 0) + pend;
        return acc;
    }, {} as Record<string, number>);
    const totalPendingCount = piggyBanks.reduce((sum, pb) => sum + (pb.details?.pending_count ?? 0), 0);

    const displayCurrency = user?.display_currency ?? 'NTD';
    const currencyRows = Object.entries(balancesByCurrency).map(([currency, original]) => ({
        currency, original, converted: convertAmount(original, currency, displayCurrency, rates),
    })).sort((a, b) => (b.converted?.amount ?? -Infinity) - (a.converted?.amount ?? -Infinity));
    const missingRates = currencyRows.filter(row => !row.converted).map(row => row.currency);
    const netWorth = missingRates.length === 0 ? currencyRows.reduce((sum, row) => sum + (row.converted?.amount ?? 0), 0) : null;
    const availableNetWorth = missingRates.length === 0
        ? Object.entries(availableByCurrency).reduce((sum, [currency, amt]) => {
            const conv = convertAmount(amt, currency, displayCurrency, rates);
            return sum + (conv?.amount ?? 0);
        }, 0)
        : null;
    const pendingNetWorth = missingRates.length === 0
        ? Object.entries(pendingByCurrency).reduce((sum, [currency, amt]) => {
            const conv = convertAmount(amt, currency, displayCurrency, rates);
            return sum + (conv?.amount ?? 0);
        }, 0)
        : null;
    const hidden = user?.net_worth_hidden ?? false;
    const pool = savingsPool(currencyRows.map(row => ({ currency: row.currency, amount: row.original })), goals, displayCurrency, rates);
    const rateTooltip = currencyRows.map(row => row.converted && row.currency !== displayCurrency
        ? `${row.currency}: ${row.converted.explanation}; ${row.converted.rateSource}` : '').filter(Boolean).join('\n');
    const convertedByBank = new Map(piggyBanks.map(bank => [bank.id,
        convertAmount(bank.details?.balance ?? 0, bank.currency, displayCurrency, rates)]));
    const convertedAvailableByBank = new Map(piggyBanks.map(bank => [bank.id,
        convertAmount(bank.details?.available_balance ?? bank.details?.balance ?? 0, bank.currency, displayCurrency, rates)]));

    const changeDisplayCurrency = async (currency: string) => {
        try { updateUser(await authApi.updateDisplayCurrency(currency)); }
        catch (error) { console.error('Could not save display currency', error); }
    };
    const toggleNetWorth = async () => {
        try { updateUser(await authApi.updateNetWorthHidden(!hidden)); }
        catch (error) { console.error('Could not save net worth visibility', error); }
    };

    const closeAdd = () => {
        setAddOpen(false);
        addButtonRef.current?.focus();
    };

    if (isLoading) {
        return <div className="p-8 text-center text-muted animate-fade-in">Loading dashboard...</div>;
    }

    return (
        <div className="container page-layout-container animate-fade-in with-floating-tools">
            <header className="flex justify-between items-center mb-10 dashboard-header">
                <div>
                    <h1 className="dashboard-title">Dashboard</h1>
                    <p className="welcome-subtext">Welcome back, {user?.username || user?.email}</p>
                </div>
                <div className="flex gap-3 dashboard-header-actions">
                    <HeaderQuickTools refreshSignal={quickToolsRefresh}>
                        <button ref={settingsButtonRef} type="button" onClick={() => setSettingsOpen(true)} className="btn btn-secondary dashboard-nav-btn">
                            <Settings size={18} /> Settings
                        </button>
                        <button onClick={logout} className="btn btn-secondary dashboard-nav-btn">
                            <Lock size={18} /> Lock
                        </button>
                    </HeaderQuickTools>
                </div>
            </header>

            <div className="glass-panel p-8 mb-10 networth-card piggy-card">
                <div className="networth-main">
                    <div className="networth-top-row">
                        <div className="networth-metrics">
                            <div className="networth-metric-col">
                                <p className="networth-label">Total Net Worth</p>
                                <div className="networth-headline">
                                    <h2 className="networth-amount" title={!hidden ? rateTooltip : undefined}>
                                        {hidden ? '****' : ratesLoading ? 'Loading rates…' : netWorth === null ? 'Rate needed' : formatMoney(netWorth, displayCurrency)}
                                    </h2>
                                </div>
                                {!ratesLoading && goals.length > 0 && pool && <p className="networth-goals">
                                    <span>Reserved: {hidden ? '****' : formatMoney(pool.setAside, displayCurrency)}</span>
                                    <span>Unassigned: {hidden ? '****' : formatMoney(pool.unassigned, displayCurrency)}</span>
                                </p>}
                                {!ratesLoading && currencyRows.length > 0 && <div className="networth-breakdown">
                                    {currencyRows.slice(0, 5).map(row => <div className="networth-breakdown-row" key={row.currency} title={!hidden && row.converted ? `${row.converted.explanation}${row.converted.rateSource ? `; ${row.converted.rateSource}` : ''}` : undefined}>
                                        <span>{row.currency}</span>
                                        <strong>{hidden ? '****' : formatMoney(row.original, row.currency)}</strong>
                                        <span>{hidden ? '****' : netWorth !== null && row.converted && netWorth !== 0 ? `${(row.converted.amount / netWorth * 100).toFixed(1)}%` : '—'}</span>
                                    </div>)}
                                </div>}
                            </div>
                            <div className="networth-metric-col networth-metric-secondary">
                                <p className="networth-label">Available Net Worth</p>
                                <div className="networth-headline">
                                    <h2 className="networth-amount" title={!hidden ? rateTooltip : undefined}>
                                        {hidden ? '****' : ratesLoading ? 'Loading rates…' : availableNetWorth === null ? 'Rate needed' : formatMoney(availableNetWorth, displayCurrency)}
                                    </h2>
                                </div>
                                <p className="balance-pending-note">
                                    {hidden ? (
                                        totalPendingCount > 0 ? 'Pending: ****' : <span className="text-muted">No pending items</span>
                                    ) : totalPendingCount === 0 ? (
                                        <span className="text-muted">No pending items</span>
                                    ) : !ratesLoading && pendingNetWorth !== null ? (
                                        <>
                                            Pending:{' '}
                                            <span className={pendingNetWorth < 0 ? 'text-danger' : pendingNetWorth > 0 ? 'text-success' : ''}>
                                                {formatMoney(pendingNetWorth, displayCurrency, true)}
                                            </span>{' '}
                                            ({totalPendingCount} {totalPendingCount === 1 ? 'item' : 'items'})
                                        </>
                                    ) : !ratesLoading ? (
                                        <span className="text-muted">{totalPendingCount} pending {totalPendingCount === 1 ? 'item' : 'items'} (rate needed)</span>
                                    ) : null}
                                </p>
                            </div>
                        </div>
                        <div className="networth-controls">
                            <ThemedSelect
                                ariaLabel="Net worth display currency"
                                className="networth-currency-select"
                                value={displayCurrency}
                                onChange={changeDisplayCurrency}
                                options={displayCurrencyOptions(piggyBanks.map(bank => bank.currency), displayCurrency)}
                            />
                            <button type="button" className="btn btn-secondary networth-eye" onClick={toggleNetWorth} aria-label={hidden ? 'Show net worth amounts' : 'Hide net worth amounts'}>
                                {hidden ? <Eye size={18} /> : <EyeOff size={18} />}
                            </button>
                        </div>
                    </div>
                    {!ratesLoading && missingRates.length > 0 && !hidden && <p className="text-sm text-danger">
                        Rate needed for {missingRates.join(', ')}. <button type="button" className="networth-settings-link" onClick={() => setSettingsOpen(true)}>Open Settings</button>
                    </p>}
                </div>
            </div>


            <div className="dashboard-section-bar">
                <h3 className="dashboard-section-title">Piggy Banks</h3>
                <div className="dashboard-section-actions">
                    {piggyBanks.length > 0 && (
                        <button ref={addButtonRef} type="button" onClick={() => { setAddedMessage(''); setAddOpen(true); }} className="btn btn-primary page-add-btn">
                            <Plus size={18} /> Add Transaction
                        </button>
                    )}
                    {piggyBanks.length > 0 && (
                        <button type="button" className="btn btn-secondary piggybank-edit-btn" aria-pressed={editingBanks}
                            onClick={() => setEditingBanks(current => !current)}>
                            {editingBanks ? 'Done' : 'Edit'}
                        </button>
                    )}
                    <button
                        onClick={() => setShowCreate(!showCreate)}
                        className={`btn ${piggyBanks.length > 0 ? 'btn-secondary' : 'btn-primary'}`}
                    >
                        <Plus size={18} /> New PiggyBank
                    </button>
                </div>
            </div>

            {addedMessage && <p className="mb-4 text-success" role="status">{addedMessage}</p>}

            {showCreate && (
                <form onSubmit={handleCreate} className="glass-panel p-6 mb-8 flex flex-wrap gap-4 items-end animate-fade-in">
                    <div className="flex-1 flex gap-3 items-end" style={{ minWidth: '240px' }}>
                        <div className="flex-1">
                            <label htmlFor="new-piggybank-name" className="block text-sm font-medium text-text-secondary mb-1">PiggyBank Name</label>
                            <input
                                id="new-piggybank-name"
                                type="text"
                                required
                                className="input-field"
                                value={newName}
                                onChange={(e) => setNewName(e.target.value)}
                                placeholder="e.g. Travel Fund"
                            />
                        </div>
                        <div>
                            <label htmlFor="new-piggybank-currency" className="block text-sm font-medium text-text-secondary mb-1">Currency</label>
                            <ThemedSelect
                                id="new-piggybank-currency"
                                ariaLabel="Currency"
                                className="w-24"
                                value={newCurrency}
                                onChange={setNewCurrency}
                                options={['USD', 'EUR', 'GBP', 'JPY', 'NTD', 'SGD'].map(currency => ({ value: currency, label: currency }))}
                            />
                        </div>
                    </div>
                    <button type="submit" className="btn btn-primary">Create</button>
                    <button type="button" onClick={() => setShowCreate(false)} className="btn btn-secondary">Cancel</button>
                </form>
            )}

            {piggyBanks.length > 0 ? (
                <div className="carousel-wrapper">
                    {/* Floating Glass Arrows */}
                    <button 
                        onClick={() => scrollCarousel('left')} 
                        className="carousel-arrow left" 
                        title="Scroll Left"
                        type="button"
                    >
                        ⟨
                    </button>
                    <button 
                        onClick={() => scrollCarousel('right')} 
                        className="carousel-arrow right" 
                        title="Scroll Right"
                        type="button"
                    >
                        ⟩
                    </button>

                    {/* Smooth Horizontal Carousel Scrollbar Container */}
                    <div className={`carousel-container${editingBanks ? ' is-editing' : ''}`} ref={carouselRef}>
                        {piggyBanks.map((pb) => (
                            <Link
                                key={pb.id}
                                to={`/piggybanks/${pb.id}`}
                                className={`glass-panel hover-bounce p-6 group block carousel-card${pb.is_pinned ? ' carousel-card-pinned' : ''}`}
                            >
                                <div className="flex justify-between items-start mb-4 carousel-card-head">
                                    <h4 className="font-semibold text-text-primary carousel-card-name">{pb.name}{!!pb.is_pinned && <Pin className="carousel-card-pin-mark" size={13} role="img" aria-label="Pinned" />}</h4>
                                    <ArrowRight size={18} className="text-muted group-hover:text-accent-primary transition-colors" />
                                </div>

                                <p className="text-text-secondary mb-1 carousel-card-label">Current Balance</p>
                                <p className="font-bold text-text-primary carousel-card-balance">{formatMoney(pb.details?.balance ?? 0, pb.currency)}</p>
                                {pb.currency !== displayCurrency && <p className="text-sm text-text-secondary carousel-card-converted" title={convertedByBank.get(pb.id)?.explanation && convertedByBank.get(pb.id)?.rateSource
                                    ? `${convertedByBank.get(pb.id)?.explanation}; ${convertedByBank.get(pb.id)?.rateSource}` : undefined}>
                                    {ratesLoading ? 'Loading rate…' : convertedByBank.get(pb.id)
                                        ? `≈ ${formatMoney(convertedByBank.get(pb.id)!.amount, displayCurrency)}` : 'Rate needed in Settings'}
                                </p>}

                                <div className={`carousel-card-available${(pb.details?.pending_count ?? 0) > 0 ? '' : ' has-no-pending'}`}>
                                    <p className="carousel-card-available-label">Available Balance</p>
                                    <p className="carousel-card-available-amount">
                                        {formatMoney(pb.details?.available_balance ?? pb.details?.balance ?? 0, pb.currency)}
                                    </p>
                                    {pb.currency !== displayCurrency && <p className="text-sm text-text-secondary" title={convertedAvailableByBank.get(pb.id)?.explanation && convertedAvailableByBank.get(pb.id)?.rateSource
                                        ? `${convertedAvailableByBank.get(pb.id)?.explanation}; ${convertedAvailableByBank.get(pb.id)?.rateSource}` : undefined}>
                                        {ratesLoading ? 'Loading rate…' : convertedAvailableByBank.get(pb.id)
                                            ? `≈ ${formatMoney(convertedAvailableByBank.get(pb.id)!.amount, displayCurrency)}` : 'Rate needed in Settings'}
                                    </p>}
                                    <p className="carousel-card-pending-note">
                                        {(pb.details?.pending_count ?? 0) > 0 ? (
                                            <>
                                                Pending:{' '}
                                                <span className={(pb.details?.pending_amount ?? 0) < 0 ? 'text-danger' : (pb.details?.pending_amount ?? 0) > 0 ? 'text-success' : ''}>
                                                    {formatMoney(pb.details?.pending_amount ?? 0, pb.currency, true)}
                                                </span>{' '}
                                                ({pb.details?.pending_count} {pb.details?.pending_count === 1 ? 'item' : 'items'})
                                            </>
                                        ) : (
                                            <span className="text-muted">No pending items</span>
                                        )}
                                    </p>
                                </div>

                                <div className="flex justify-between items-center pt-4 carousel-card-foot">
                                    <p className="text-muted carousel-card-count">
                                        {pb.details?.transaction_count || 0} transactions
                                    </p>
                                    <div className="flex items-center gap-2">
                                        <button
                                            type="button"
                                            onClick={async (e) => {
                                                e.preventDefault();
                                                e.stopPropagation();
                                                try {
                                                    await piggybanksApi.setPinned(pb.id, !pb.is_pinned);
                                                    await loadData();
                                                } catch (err) {
                                                    console.error(err);
                                                    showModal({ title: 'Error', message: 'Failed to update pin status.', variant: 'danger', alertOnly: true, onConfirm: closeModal });
                                                }
                                            }}
                                            className={`piggybank-pin-btn${pb.is_pinned ? ' is-pinned' : ''}`}
                                            aria-label={pb.is_pinned ? `Unpin ${pb.name}` : `Pin ${pb.name}`}
                                            aria-pressed={!!pb.is_pinned}
                                            title={pb.is_pinned ? 'Unpin PiggyBank' : 'Pin PiggyBank'}
                                        >
                                            <Pin size={15} />
                                        </button>
                                        <button
                                            type="button"
                                            onClick={(e) => {
                                                e.preventDefault();
                                                e.stopPropagation();
                                                showModal({
                                                    title: 'Delete PiggyBank',
                                                    message: `Are you sure you want to delete "${pb.name}" and all its transactions? This action cannot be undone.`,
                                                    variant: 'danger',
                                                    confirmText: 'Delete',
                                                    onConfirm: () => {
                                                        closeModal();
                                                        piggybanksApi.remove(pb.id)
                                                            .then(() => loadData())
                                                            .catch((err: unknown) => {
                                                                console.error(err);
                                                                showModal({ title: 'Error', message: 'Failed to delete piggy bank.', variant: 'danger', alertOnly: true, onConfirm: closeModal });
                                                            });
                                                    },
                                                });
                                            }}
                                            className="text-muted hover:text-danger p-1 rounded transition-colors"
                                            aria-label={`Delete ${pb.name}`}
                                            title="Delete PiggyBank"
                                            style={{ border: 'none', background: 'none', cursor: 'pointer' }}
                                        >
                                            ✕
                                        </button>
                                    </div>
                                </div>
                            </Link>
                        ))}
                    </div>
                </div>
            ) : (
                !showCreate && (
                    <div className="text-center p-12 glass-panel border-dashed text-text-muted mb-10">
                        <p>You don't have any PiggyBanks yet. Create one to start saving!</p>
                    </div>
                )
            )}

            <FloatingTools />

            {addOpen && (
                <AddTransactionDialog
                    banks={piggyBanks}
                    onClose={closeAdd}
                    onSaved={message => {
                        closeAdd();
                        setAddedMessage(message);
                        setQuickToolsRefresh(current => current + 1);
                        announceLedgerChange();
                        loadData();
                    }}
                />
            )}

            {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} opener={settingsButtonRef.current} />}

            <ConfirmModal
                isOpen={modalOpen}
                title={modalConfig.title}
                message={modalConfig.message}
                variant={modalConfig.variant}
                confirmText={modalConfig.confirmText}
                alertOnly={modalConfig.alertOnly}
                onConfirm={modalConfig.onConfirm}
                onCancel={closeModal}
            />
        </div>
    );
};
