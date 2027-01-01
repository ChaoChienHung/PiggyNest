import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { StatisticsCharts } from '../components/StatisticsCharts';
import { useLedgerEntries } from '../context/useLedgerEntries';

export const Analysis = () => {
    const [params] = useSearchParams();
    const navigate = useNavigate();
    const fromMore = (useLocation().state as { from?: string } | null)?.from === '/more';
    const parsedBankId = Number(params.get('bank'));
    const lockedBankId = Number.isSafeInteger(parsedBankId) && parsedBankId > 0 ? parsedBankId : undefined;
    const ledger = useLedgerEntries(lockedBankId);
    const lockedBank = lockedBankId !== undefined
        ? ledger.banks.find(bank => bank.id === lockedBankId)
        : undefined;

    return <main className="container page-layout-container animate-fade-in analysis-page">
        <Link
            to={lockedBankId !== undefined ? `/piggybanks/${lockedBankId}` : fromMore ? '/more' : '/'}
            className="back-to-dashboard-link"
        >
            ← Back to {lockedBankId !== undefined ? (lockedBank?.name ?? 'PiggyBank') : fromMore ? 'More' : 'Dashboard'}
        </Link>
        <h1 className="dashboard-title">Graph Analysis</h1>
        <StatisticsCharts
            lockedBankId={lockedBankId}
            ledger={ledger}
            onOpenSettings={() => navigate('/settings')}
        />
    </main>;
};
