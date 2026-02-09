import { Navigate, useLocation } from 'react-router-dom';
import AiAnalysisPage from './AiAnalysisPage';
import MriViewPage from './MriViewPage';

export default function DashboardShell() {
  const location = useLocation();
  const pathname = location.pathname;

  if (pathname === '/dashboard') {
    return <Navigate to="/dashboard/mri" replace />;
  }

  const active = pathname.includes('/analysis') ? 'analysis' : 'mri';

  return (
    <div className="relative min-h-screen">
      <div className={active === 'mri' ? 'block' : 'hidden'} aria-hidden={active !== 'mri'}>
        <MriViewPage isActive={active === 'mri'} />
      </div>
      <div className={active === 'analysis' ? 'block' : 'hidden'} aria-hidden={active !== 'analysis'}>
        <AiAnalysisPage isActive={active === 'analysis'} />
      </div>
    </div>
  );
}
