import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { StatisticsCharts } from '../components/StatisticsCharts';
import { FloatingTools } from '../components/FloatingTools';
import { useLedgerEntries } from '../context/useLedgerEntries';

export const Analysis = () => {
    const [params] = useSearchParams();
    const navigate = useNavigate();
    const parsedBankId = Number(params.get('bank'));
    const lockedBankId = Number.isSafeInteger(parsedBankId) && parsedBankId > 0 ? parsedBankId : undefined;
    const ledger = useLedgerEntries(lockedBankId);
    const lockedBank = lockedBankId !== undefined
        ? ledger.banks.find(bank => bank.id === lockedBankId)
        : undefined;

    return <main className="container page-layout-container with-floating-tools animate-fade-in analysis-page">
        <Link
            to={lockedBankId !== undefined ? `/piggybanks/${lockedBankId}` : '/'}
            className="back-to-dashboard-link"
        >
            ← Back to {lockedBankId !== undefined ? (lockedBank?.name ?? 'PiggyBank') : 'Dashboard'}
        </Link>
        <h1 className="dashboard-title">Graph Analysis</h1>
        <StatisticsCharts
            lockedBankId={lockedBankId}
            ledger={ledger}
            onOpenSettings={() => navigate('/settings')}
        />
        <FloatingTools bankId={lockedBankId} />
    </main>;
};
