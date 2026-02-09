import { Routes, Route, Navigate } from 'react-router-dom';
import UploadPage from './pages/UploadPage';
import MriViewPage from './pages/MriViewPage';
import AiAnalysisPage from './pages/AiAnalysisPage';
import './App.css';

function App() {
  return (
    <Routes>
      <Route path="/" element={<UploadPage />} />
      <Route path="/upload" element={<Navigate to="/" replace />} />
      <Route path="/dashboard" element={<Navigate to="/dashboard/mri" replace />} />
      <Route path="/dashboard/mri" element={<MriViewPage />} />
      <Route path="/dashboard/analysis" element={<AiAnalysisPage />} />
    </Routes>
  );
}

export default App;
