import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ApiError, resendOtp, verifyOtp } from '../lib/api';

export default function VerifyOtpPage() {
  const location = useLocation();
  const initialEmail = (location.state as { email?: string } | null)?.email || '';

  const [email, setEmail] = useState(initialEmail);
  const [otp, setOtp] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);

  const navigate = useNavigate();

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);
    try {
      await verifyOtp(email.trim(), Number(otp));
      navigate('/login', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'OTP verification failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (!email.trim()) {
      setError('Enter your email address first.');
      return;
    }
    setError('');
    setNotice('');
    setResending(true);
    try {
      const res = await resendOtp(email.trim());
      setNotice(res.message || 'OTP resent.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to resend OTP.');
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-canvas px-4 py-12">
      <div className="w-full max-w-md bg-surface border border-hairline rounded-lg p-7 space-y-6 animate-page-enter shadow-sm">
        <div className="space-y-1">
          <Link to="/register" className="text-xs font-mono text-inkMuted hover:text-ink">
            &larr; Back to Register
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">Verify your email</h1>
          <p className="text-sm text-inkMuted">Enter the 6-digit verification code sent to your inbox.</p>
        </div>

        {error && (
          <div className="p-3 rounded-md border border-red-200 bg-red-50 text-red-700 text-xs animate-pop-in">
            {error}
          </div>
        )}
        {notice && (
          <div className="p-3 rounded-md border border-teal-200 bg-teal-50 text-teal-800 text-xs animate-pop-in">
            {notice}
          </div>
        )}

        <form onSubmit={handleVerify} className="space-y-4">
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
            <span>OTP Code</span>
            <input
              type="number"
              required
              value={otp}
              onChange={(e) => setOtp(e.target.value)}
              placeholder="123456"
              className="w-full rounded-md border border-hairline bg-canvas px-3 py-2 text-sm font-mono text-ink focus:outline-none focus:border-accent"
            />
          </label>

          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={loading}
              className="flex-1 rounded-md bg-accent hover:bg-accentHover disabled:opacity-60 text-white py-2 text-sm font-medium transition-colors"
            >
              {loading ? 'Verifying...' : 'Verify Account'}
            </button>
            <button
              type="button"
              onClick={handleResend}
              disabled={resending}
              className="px-3.5 py-2 rounded-md border border-hairline bg-surface hover:bg-mutedSurface text-xs font-medium text-ink transition-colors"
            >
              {resending ? 'Sending...' : 'Resend OTP'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
