import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import IncidentForm from './components/IncidentForm';
import AdminDashboard from './components/AdminDashboard';

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<IncidentForm />} />
        <Route path="/admin" element={<AdminDashboard />} />
        <Route path="/map" element={<Navigate to="/admin" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}