import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError, confirmPasswordResetOtp, requestPasswordResetOtp } from '../lib/api';

export default function ForgotPasswordPage() {
  const [step, setStep] = useState<'request' | 'confirm'>('request');
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [countdown, setCountdown] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);

  const navigate = useNavigate();

  useEffect(() => {
    if (countdown <= 0) return;
    const timer = setTimeout(() => setCountdown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [countdown]);

  const handleRequestOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);
    try {
      const res = await requestPasswordResetOtp(email.trim());
      setNotice(res.message || 'Password reset OTP sent.');
      setStep('confirm');
      setCountdown(30);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to send reset OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);
    try {
      const res = await confirmPasswordResetOtp({
        email: email.trim(),
        otp: Number(otp),
        new_password: newPassword,
      });
      setNotice(res.message || 'Password updated.');
      setTimeout(() => navigate('/login', { replace: true }), 900);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to reset password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-canvas px-4 py-12">
      <div className="w-full max-w-md bg-surface border border-hairline rounded-lg p-7 space-y-6 animate-page-enter shadow-sm">
        <div className="space-y-1">
          <Link to="/login" className="text-xs font-mono text-inkMuted hover:text-ink">
            &larr; Back to Sign In
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">Recover password</h1>
          <p className="text-sm text-inkMuted">
            {step === 'request'
              ? 'Enter your account email to receive a password reset OTP.'
              : 'Enter the OTP from your email and choose a new password.'}
          </p>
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

        {step === 'request' ? (
          <form key="forgot-request" onSubmit={handleRequestOtp} className="space-y-4 animate-fade-in">
            <label className="block space-y-1.5 text-xs font-medium text-ink">
              <span>Account Email</span>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="john@example.com"
                className="w-full rounded-md border border-hairline bg-canvas px-3 py-2 text-sm text-ink focus:outline-none focus:border-accent"
              />
            </label>
            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-md bg-accent hover:bg-accentHover disabled:opacity-60 text-white py-2 text-sm font-medium transition-colors"
            >
              {loading ? 'Sending OTP...' : 'Send Reset OTP'}
            </button>
          </form>
        ) : (
          <form key="forgot-confirm" onSubmit={handleConfirmReset} className="space-y-4 animate-fade-in">
            <label className="block space-y-1.5 text-xs font-medium text-ink">
              <span>Email</span>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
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
            <label className="block space-y-1.5 text-xs font-medium text-ink">
              <span>New Password</span>
              <input
                type="password"
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="New strong password"
                className="w-full rounded-md border border-hairline bg-canvas px-3 py-2 text-sm text-ink focus:outline-none focus:border-accent"
              />
            </label>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={loading}
                className="flex-1 rounded-md bg-accent hover:bg-accentHover disabled:opacity-60 text-white py-2 text-sm font-medium transition-colors"
              >
                {loading ? 'Updating...' : 'Reset Password'}
              </button>
              <button
                type="button"
                disabled={countdown > 0 || loading}
                onClick={() => handleRequestOtp()}
                className="px-3.5 py-2 rounded-md border border-hairline bg-surface hover:bg-mutedSurface disabled:opacity-50 text-xs font-medium text-ink"
              >
                {countdown > 0 ? `Resend (${countdown}s)` : 'Resend OTP'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
