import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ApiError, loginUser } from '../lib/api';

export default function LoginPage() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from || '/workspaces';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await loginUser(username.trim(), password);
      navigate(from, { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to sign in.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-canvas px-4 py-12">
      <div className="w-full max-w-md bg-surface border border-hairline rounded-lg p-7 space-y-6 animate-page-enter shadow-sm">
        <div className="space-y-1">
          <Link to="/" className="text-xs font-mono text-inkMuted hover:text-ink">
            &larr; Synapse
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>
          <p className="text-sm text-inkMuted">Access your workspaces, messages, and PERT graphs.</p>
        </div>

        {error && (
          <div className="p-3 rounded-md border border-red-200 bg-red-50 text-red-700 text-xs animate-pop-in">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <label className="block space-y-1.5 text-xs font-medium text-ink">
            <span>Username</span>
            <input
              type="text"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="john_doe"
              className="w-full rounded-md border border-hairline bg-canvas px-3 py-2 text-sm text-ink focus:outline-none focus:border-accent"
            />
          </label>

          <label className="block space-y-1.5 text-xs font-medium text-ink">
            <span>Password</span>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              className="w-full rounded-md border border-hairline bg-canvas px-3 py-2 text-sm text-ink focus:outline-none focus:border-accent"
            />
          </label>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-md bg-accent hover:bg-accentHover disabled:opacity-60 text-white py-2 text-sm font-medium transition-colors"
          >
            {loading ? 'Signing in...' : 'Sign In'}
          </button>
        </form>

        <div className="flex items-center justify-between text-xs text-inkMuted pt-2 border-t border-hairline">
          <Link to="/forgot-password" className="hover:text-ink underline underline-offset-4">
            Forgot password?
          </Link>
          <Link to="/register" className="hover:text-ink underline underline-offset-4">
            Create an account
          </Link>
        </div>
      </div>
    </div>
  );
}
