import { BrowserRouter as Router, Routes, Route, Link } from 'react-router-dom';
import IncidentForm from './components/IncidentForm';
import AdminDashboard from './components/AdminDashboard';

function App() {
  return (
    <Router>
      <div className="min-h-screen flex flex-col bg-base-200">
        <header className="navbar bg-base-100 border-b border-base-300 px-4 sm:px-6">
          <div className="flex-1">
            <Link to="/" className="btn btn-ghost text-xl font-bold tracking-tight">
              Lantaw
            </Link>
          </div>
          <nav className="flex-none flex items-center gap-2">
            <Link to="/" className="btn btn-ghost btn-sm">
              Report Incident
            </Link>
            <Link to="/admin" className="btn btn-primary btn-sm">
              Admin / Login
            </Link>
          </nav>
        </header>

        <main className="flex-1">
          <Routes>
            {/* Route 1: The Public Reporting Interface */}
            <Route
              path="/"
              element={
                <div className="max-w-2xl mx-auto px-4 py-8 sm:py-12">
                  <div className="card bg-base-100 shadow-lg border border-base-300">
                    <div className="card-body">
                      <IncidentForm />
                    </div>
                  </div>
                </div>
              }
            />

            {/* Route 2: The DRRM Command Center */}
            <Route path="/admin" element={<AdminDashboard />} />
          </Routes>
        </main>
      </div>
    </Router>
  );
}

export default App;