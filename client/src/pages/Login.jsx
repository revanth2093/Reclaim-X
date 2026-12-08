import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowRight, KeyRound, UserPlus } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';

const DEMO_ACCOUNTS = [
  { label: 'Student 1 (Aarav)', email: 'aarav@niat.edu' },
  { label: 'Student 2 (Meera)', email: 'meera@niat.edu' },
  { label: 'Finder (Rohan)', email: 'rohan.finder@niat.edu' },
  { label: 'Staff Admin', email: 'staff@niat.edu' },
];

export default function Login() {
  const [params] = useSearchParams();
  const [mode, setMode] = useState(params.get('mode') === 'signup' ? 'signup' : 'login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const { login, signup } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const user =
        mode === 'signup'
          ? await signup({ name, email, password })
          : await login({ email, password });
      navigate(user.role === 'admin' ? '/admin/disputes' : '/dashboard');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-12">
      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
        className="w-full max-w-lg"
      >
        <Link to="/" className="mb-6 flex items-center justify-center gap-3">
          <div
            className="flex h-10 w-10 items-center justify-center rounded-xl text-ivory font-editorial font-bold text-xl"
            style={{ background: 'linear-gradient(135deg,#5B4632,#C8792C)' }}
          >
            R
          </div>
          <span className="font-editorial text-2xl font-bold text-espresso">
            RECLAIM <span className="text-amberburn">X</span>
          </span>
        </Link>

        <div className="rx-card rounded-3xl p-8">
          <div className="mb-6 flex rounded-xl border border-walnut/20 bg-champagne/25 p-1">
            <button
              type="button"
              onClick={() => setMode('login')}
              className={`flex-1 rounded-lg py-2 text-sm font-semibold transition ${
                mode === 'login' ? 'bg-walnut text-ivory shadow-sm' : 'text-walnut'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => setMode('signup')}
              className={`flex-1 rounded-lg py-2 text-sm font-semibold transition ${
                mode === 'signup' ? 'bg-walnut text-ivory shadow-sm' : 'text-walnut'
              }`}
            >
              Student Sign Up
            </button>
          </div>

          <h1 className="font-editorial text-2xl font-bold text-espresso">
            {mode === 'login' ? 'Access Investigation Desk' : 'Create Student Case Account'}
          </h1>
          <p className="mt-1 text-sm text-walnut/85">
            {mode === 'login'
              ? 'Campus-scoped JWT session for private evidence and custody recovery.'
              : 'All public registrations create a standard student account.'}
          </p>

          {error && (
            <div className="mt-4 rounded-xl border border-red-800/30 bg-red-900/10 px-4 py-2.5 text-sm text-red-950">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            {mode === 'signup' && (
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-walnut">
                  Full Name
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Aarav Kulkarni"
                  className="w-full rounded-xl border border-walnut/25 bg-ivory px-3.5 py-2.5 text-sm focus:border-amberburn focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-walnut">
                Campus Email
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="student@niat.edu"
                className="w-full rounded-xl border border-walnut/25 bg-ivory px-3.5 py-2.5 text-sm focus:border-amberburn focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-walnut">
                Password
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                className="w-full rounded-xl border border-walnut/25 bg-ivory px-3.5 py-2.5 text-sm focus:border-amberburn focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className="rx-btn-primary flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold"
            >
              {mode === 'login' ? (
                <>
                  <KeyRound className="h-4 w-4" /> {busy ? 'Signing in...' : 'Sign In'}
                </>
              ) : (
                <>
                  <UserPlus className="h-4 w-4" /> {busy ? 'Creating account...' : 'Create Account'}
                </>
              )}
            </button>
          </form>

          {mode === 'login' && (
            <div className="mt-6 border-t border-walnut/15 pt-5">
              <p className="mb-2.5 text-[11px] font-semibold uppercase tracking-widest text-walnut/75">
                Quick Fill · Local Seeded Demo Accounts
              </p>
              <p className="mb-2.5 text-xs text-walnut/80">
                Enter the locally configured seed password after selecting an account.
              </p>
              <div className="grid grid-cols-2 gap-2">
                {DEMO_ACCOUNTS.map((acc) => (
                  <button
                    key={acc.email}
                    type="button"
                    onClick={() => {
                      setEmail(acc.email);
                      setPassword('');
                    }}
                    className="rounded-xl border border-walnut/20 bg-champagne/25 px-3 py-2 text-left text-xs hover:bg-champagne/50"
                  >
                    <p className="font-semibold text-espresso">{acc.label}</p>
                    <p className="truncate text-[11px] text-walnut/80">{acc.email}</p>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
}
