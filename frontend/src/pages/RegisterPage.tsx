import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError, registerUser } from '../lib/api';

export default function RegisterPage() {
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [avatar, setAvatar] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const navigate = useNavigate();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await registerUser({
        username: username.trim(),
        email: email.trim(),
        password,
        ...(avatar.trim() ? { avatar: avatar.trim() } : {}),
      });
      navigate('/verify-otp', { state: { email: email.trim() } });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Registration failed.');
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
          <h1 className="text-2xl font-semibold tracking-tight">Create account</h1>
          <p className="text-sm text-inkMuted">We will send a 6-digit OTP to verify your email.</p>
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
            <span>Email</span>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="john@example.com"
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
              placeholder="Minimum 8 characters"
              className="w-full rounded-md border border-hairline bg-canvas px-3 py-2 text-sm text-ink focus:outline-none focus:border-accent"
            />
          </label>

          <label className="block space-y-1.5 text-xs font-medium text-ink">
            <span>Avatar URL (optional)</span>
            <input
              type="url"
              value={avatar}
              onChange={(e) => setAvatar(e.target.value)}
              placeholder="https://example.com/avatar.png"
              className="w-full rounded-md border border-hairline bg-canvas px-3 py-2 text-sm text-ink focus:outline-none focus:border-accent"
            />
          </label>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-md bg-accent hover:bg-accentHover disabled:opacity-60 text-white py-2 text-sm font-medium transition-colors"
          >
            {loading ? 'Creating account...' : 'Register'}
          </button>
        </form>

        <div className="flex items-center justify-between text-xs text-inkMuted pt-2 border-t border-hairline">
          <Link to="/verify-otp" className="hover:text-ink underline underline-offset-4">
            Already have an OTP?
          </Link>
          <Link to="/login" className="hover:text-ink underline underline-offset-4">
            Sign in
          </Link>
        </div>
      </div>
    </div>
  );
}
