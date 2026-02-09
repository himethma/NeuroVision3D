import { Routes, Route, Navigate } from 'react-router-dom';
import UploadPage from './pages/UploadPage';
import DashboardShell from './pages/DashboardShell';
import './App.css';

function App() {
  return (
    <Routes>
      <Route path="/" element={<UploadPage />} />
      <Route path="/upload" element={<Navigate to="/" replace />} />
      <Route path="/dashboard/*" element={<DashboardShell />} />
    </Routes>
  );
}

export default App;
