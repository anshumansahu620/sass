import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ImagePlus, KeyRound, Trash2, UserCircle2 } from 'lucide-react';
import AppLayout from '../layouts/AppLayout';
import { useAuth } from '../context/AuthContext';
import {
  ApiError,
  deleteAccount,
  removeProfileAvatar,
  resetPassword,
  setProfileAvatarUrl,
  updateMyProfile,
  uploadProfileAvatar,
} from '../lib/api';

export default function SecuritySettingsPage() {
  const { profile, reloadProfile } = useAuth();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [avatarUrlInput, setAvatarUrlInput] = useState('');
  const [profileError, setProfileError] = useState('');
  const [profileSuccess, setProfileSuccess] = useState('');
  const [profileLoading, setProfileLoading] = useState(false);
  const [avatarUploading, setAvatarUploading] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwError, setPwError] = useState('');
  const [pwSuccess, setPwSuccess] = useState('');
  const [pwLoading, setPwLoading] = useState(false);

  const [deletePassword, setDeletePassword] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [delError, setDelError] = useState('');
  const [delLoading, setDelLoading] = useState(false);

  const navigate = useNavigate();

  useEffect(() => {
    if (profile) {
      setFirstName(profile.first_name || '');
      setLastName(profile.last_name || '');
      setAvatarUrlInput(profile.avatar || '');
    }
  }, [profile]);

  const handleSaveProfileDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError('');
    setProfileSuccess('');
    setProfileLoading(true);
    try {
      await updateMyProfile({
        first_name: firstName.trim(),
        last_name: lastName.trim(),
      });
      await reloadProfile();
      setProfileSuccess('Profile details saved.');
    } catch (err) {
      setProfileError(err instanceof ApiError ? err.message : 'Unable to save profile.');
    } finally {
      setProfileLoading(false);
    }
  };

  const handleUploadAvatarFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setProfileError('');
    setProfileSuccess('');
    setAvatarUploading(true);
    try {
      const res = await uploadProfileAvatar(file);
      setAvatarUrlInput(res.avatar || '');
      await reloadProfile();
      setProfileSuccess(res.message || 'Profile picture uploaded to Cloudinary.');
    } catch (err) {
      setProfileError(err instanceof ApiError ? err.message : 'Cloudinary upload failed.');
    } finally {
      setAvatarUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSetAvatarUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!avatarUrlInput.trim()) {
      setProfileError('Enter a valid image URL or choose a file to upload.');
      return;
    }
    setProfileError('');
    setProfileSuccess('');
    setAvatarUploading(true);
    try {
      const res = await setProfileAvatarUrl(avatarUrlInput.trim());
      await reloadProfile();
      setProfileSuccess(res.message || 'Profile picture URL updated.');
    } catch (err) {
      setProfileError(err instanceof ApiError ? err.message : 'Unable to update avatar URL.');
    } finally {
      setAvatarUploading(false);
    }
  };

  const handleRemoveAvatar = async () => {
    setProfileError('');
    setProfileSuccess('');
    setAvatarUploading(true);
    try {
      await removeProfileAvatar();
      setAvatarUrlInput('');
      await reloadProfile();
      setProfileSuccess('Profile picture removed.');
    } catch (err) {
      setProfileError(err instanceof ApiError ? err.message : 'Unable to remove profile picture.');
    } finally {
      setAvatarUploading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError('');
    setPwSuccess('');
    setPwLoading(true);
    try {
      const res = await resetPassword(currentPassword, newPassword);
      setPwSuccess(res.message || 'Password reset successful.');
      setCurrentPassword('');
      setNewPassword('');
    } catch (err) {
      setPwError(err instanceof ApiError ? err.message : 'Unable to reset password.');
    } finally {
      setPwLoading(false);
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmDelete) {
      setDelError('Check the confirmation box before deleting your account.');
      return;
    }
    setDelError('');
    setDelLoading(true);
    try {
      await deleteAccount(deletePassword);
      navigate('/', { replace: true });
    } catch (err) {
      setDelError(err instanceof ApiError ? err.message : 'Unable to delete account.');
    } finally {
      setDelLoading(false);
    }
  };

  return (
    <AppLayout>
      <div className="max-w-3xl mx-auto w-full px-4 sm:px-6 py-8 space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Profile & Account Security</h1>
          <p className="text-sm text-inkMuted">
            Manage your profile picture, display details, password, and account settings.
          </p>
        </div>

        {/* Profile & Picture */}
        <section className="bg-surface border border-hairline rounded-lg p-6 space-y-5">
          <div className="flex items-center gap-2">
            <UserCircle2 className="h-4 w-4 text-accent" />
            <h2 className="text-base font-semibold">Profile & Picture</h2>
          </div>

          {profileError && (
            <div className="p-3 rounded-md border border-red-200 bg-red-50 text-red-700 text-xs animate-pop-in">
              {profileError}
            </div>
          )}
          {profileSuccess && (
            <div className="p-3 rounded-md border border-teal-200 bg-teal-50 text-teal-800 text-xs animate-pop-in">
              {profileSuccess}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-5 pb-4 border-b border-hairline">
            {profile?.avatar ? (
              <img
                src={profile.avatar}
                alt={profile.username}
                className="h-16 w-16 rounded-full object-cover border border-hairline bg-mutedSurface"
              />
            ) : (
              <div className="h-16 w-16 rounded-full border border-hairline bg-mutedSurface flex items-center justify-center text-lg font-semibold text-inkMuted uppercase">
                {(profile?.username || 'U').slice(0, 1)}
              </div>
            )}

            <div className="space-y-2">
              <div className="text-xs font-mono text-inkMuted">
                @{profile?.username || 'user'} {profile?.email ? `(${profile.email})` : ''}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={handleUploadAvatarFile}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={avatarUploading}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-accent hover:bg-accentHover text-white text-xs font-medium disabled:opacity-60"
                >
                  <ImagePlus className="h-3.5 w-3.5" />
                  {avatarUploading ? 'Uploading...' : 'Upload Image (Cloudinary)'}
                </button>
                {profile?.avatar && (
                  <button
                    type="button"
                    disabled={avatarUploading}
                    onClick={handleRemoveAvatar}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md border border-hairline bg-surface hover:bg-mutedSurface text-xs font-medium text-ink disabled:opacity-60"
                  >
                    <Trash2 className="h-3.5 w-3.5 text-inkMuted" />
                    Remove Picture
                  </button>
                )}
              </div>
              <p className="text-[11px] text-inkMuted">
                Accepted formats: JPEG, PNG, WEBP, GIF up to 5 MB.
              </p>
            </div>
          </div>

          <form onSubmit={handleSetAvatarUrl} className="space-y-2 max-w-lg">
            <label className="block space-y-1.5 text-xs font-medium text-ink">
              <span>Or set Avatar URL directly</span>
              <div className="flex gap-2">
                <input
                  type="url"
                  value={avatarUrlInput}
                  onChange={(e) => setAvatarUrlInput(e.target.value)}
                  placeholder="https://res.cloudinary.com/..."
                  className="flex-1 rounded-md border border-hairline bg-canvas px-3 py-2 text-sm focus:outline-none focus:border-accent"
                />
                <button
                  type="submit"
                  disabled={avatarUploading}
                  className="px-3.5 py-2 rounded-md border border-hairline bg-mutedSurface hover:bg-surface text-xs font-medium text-ink disabled:opacity-60"
                >
                  Apply URL
                </button>
              </div>
            </label>
          </form>

          <form onSubmit={handleSaveProfileDetails} className="space-y-4 max-w-md pt-2 border-t border-hairline">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1.5 text-xs font-medium text-ink">
                <span>First Name</span>
                <input
                  type="text"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  className="w-full rounded-md border border-hairline bg-canvas px-3 py-2 text-sm focus:outline-none focus:border-accent"
                />
              </label>
              <label className="block space-y-1.5 text-xs font-medium text-ink">
                <span>Last Name</span>
                <input
                  type="text"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  className="w-full rounded-md border border-hairline bg-canvas px-3 py-2 text-sm focus:outline-none focus:border-accent"
                />
              </label>
            </div>
            <button
              type="submit"
              disabled={profileLoading}
              className="px-4 py-2 rounded-md bg-accent hover:bg-accentHover text-white text-sm font-medium disabled:opacity-60"
            >
              {profileLoading ? 'Saving...' : 'Save Profile'}
            </button>
          </form>
        </section>

        {/* Change Password */}
        <section className="bg-surface border border-hairline rounded-lg p-6 space-y-4">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-accent" />
            <h2 className="text-base font-semibold">Reset Password</h2>
          </div>

          {pwError && (
            <div className="p-3 rounded-md border border-red-200 bg-red-50 text-red-700 text-xs animate-pop-in">
              {pwError}
            </div>
          )}
          {pwSuccess && (
            <div className="p-3 rounded-md border border-teal-200 bg-teal-50 text-teal-800 text-xs animate-pop-in">
              {pwSuccess}
            </div>
          )}

          <form onSubmit={handleResetPassword} className="space-y-4 max-w-md">
            <label className="block space-y-1.5 text-xs font-medium text-ink">
              <span>Current Password</span>
              <input
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full rounded-md border border-hairline bg-canvas px-3 py-2 text-sm focus:outline-none focus:border-accent"
              />
            </label>
            <label className="block space-y-1.5 text-xs font-medium text-ink">
              <span>New Password</span>
              <input
                type="password"
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full rounded-md border border-hairline bg-canvas px-3 py-2 text-sm focus:outline-none focus:border-accent"
              />
            </label>
            <button
              type="submit"
              disabled={pwLoading}
              className="px-4 py-2 rounded-md bg-accent hover:bg-accentHover disabled:opacity-60 text-white text-sm font-medium transition-colors"
            >
              {pwLoading ? 'Updating...' : 'Update Password'}
            </button>
          </form>
        </section>

        {/* Delete Account */}
        <section className="bg-surface border border-red-200 rounded-lg p-6 space-y-4">
          <div className="flex items-center gap-2 text-red-700">
            <Trash2 className="h-4 w-4" />
            <h2 className="text-base font-semibold">Delete Account</h2>
          </div>
          <p className="text-xs text-inkMuted leading-relaxed">
            This permanently deletes your user profile, owned organisations/groups, and personal storage messages.
          </p>

          {delError && (
            <div className="p-3 rounded-md border border-red-200 bg-red-50 text-red-700 text-xs">
              {delError}
            </div>
          )}

          <form onSubmit={handleDeleteAccount} className="space-y-4 max-w-md">
            <label className="block space-y-1.5 text-xs font-medium text-ink">
              <span>Confirm Current Password</span>
              <input
                type="password"
                required
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
                className="w-full rounded-md border border-hairline bg-canvas px-3 py-2 text-sm focus:outline-none focus:border-red-500"
              />
            </label>

            <label className="flex items-center gap-2 text-xs text-inkMuted cursor-pointer">
              <input
                type="checkbox"
                checked={confirmDelete}
                onChange={(e) => setConfirmDelete(e.target.checked)}
                className="rounded border-hairline"
              />
              <span>I understand this action cannot be undone.</span>
            </label>

            <button
              type="submit"
              disabled={delLoading}
              className="px-4 py-2 rounded-md bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-sm font-medium transition-colors"
            >
              {delLoading ? 'Deleting...' : 'Permanently Delete Account'}
            </button>
          </form>
        </section>
      </div>
    </AppLayout>
  );
}
