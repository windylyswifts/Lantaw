import { useState } from 'react';
import { supabase } from '../utils/SupabaseClient';

export default function Login({ onLoginSuccess }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const handleLogin = async (e) => {
    e.preventDefault();
    if (loading) return;

    if (!supabase) {
      setError('Database connection missing.');
      return;
    }

    setLoading(true);
    setError(null);

    const { data, error: authError } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });

    setLoading(false);

    if (authError) {
      setError(authError.message);
    } else if (onLoginSuccess) {
      onLoginSuccess(data.session);
    }
  };

  return (
    <div className="min-h-screen bg-base-200 flex items-center justify-center py-10 px-4">
      <div className="card w-full max-w-sm bg-base-100 shadow-lg border border-base-300 overflow-hidden">
        <div className="bg-neutral text-neutral-content px-6 py-4 text-center">
          <div className="text-[11px] uppercase tracking-widest opacity-75 font-semibold">
            Butuan City CDRRMD
          </div>
          <h2 className="text-xl font-bold mt-0.5">Responder Authentication</h2>
        </div>

        <div className="card-body p-6 space-y-4">
          {error && (
            <div role="alert" className="alert alert-error text-sm py-2.5">
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div className="form-control space-y-1">
              <label className="label py-0">
                <span className="label-text font-medium">Official Email</span>
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="responder@butuan.gov.ph"
                required
                className="input input-bordered w-full"
              />
            </div>

            <div className="form-control space-y-1">
              <label className="label py-0">
                <span className="label-text font-medium">Password</span>
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="input input-bordered w-full"
              />
            </div>

            <button type="submit" disabled={loading} className="btn btn-primary w-full font-semibold">
              {loading ? (
                <>
                  <span className="loading loading-spinner loading-xs"></span>
                  Authenticating...
                </>
              ) : (
                'Sign In to Command Center'
              )}
            </button>
          </form>

          <p className="text-[11px] text-center text-base-content/55">
            Authorized DRRM personnel only. Reporter contact details are logged under RA 10173.
          </p>
        </div>
      </div>
    </div>
  );
}