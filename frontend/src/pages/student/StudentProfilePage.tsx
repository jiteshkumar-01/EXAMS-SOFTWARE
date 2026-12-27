import React, { useState } from 'react';
import { KeyRound, User } from 'lucide-react';
import { StudentLayout } from '../../components/layout/StudentLayout';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { api, ApiError } from '../../services/api';

export function StudentProfilePage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [saving, setSaving] = useState(false);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/api/auth/change-password', { currentPassword, newPassword });
      toast('success', 'Password updated');
      setCurrentPassword('');
      setNewPassword('');
    } catch (err) {
      toast('error', 'Update failed', err instanceof ApiError ? err.message : 'Error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <StudentLayout title="Profile & Security">
      <div className="max-w-xl space-y-6">
        <div className="rounded-lg border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-950/50">
              <User className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold">{user?.name}</h2>
              <p className="text-xs text-neutral-500">
                {user?.email} · {user?.studentCode}
              </p>
            </div>
          </div>
        </div>

        <form
          onSubmit={handleChangePassword}
          className="rounded-lg border border-neutral-200 bg-white p-5 space-y-4 dark:border-neutral-800 dark:bg-neutral-900"
        >
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-brand-600" />
            <h3 className="text-sm font-semibold">Change Password</h3>
          </div>
          <div>
            <label className="block text-xs font-medium">Current Password</label>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-1.5 text-sm dark:border-neutral-700 dark:bg-neutral-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium">New Password (min 8 characters)</label>
            <input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-1.5 text-sm dark:border-neutral-700 dark:bg-neutral-950"
            />
          </div>
          <button
            type="submit"
            disabled={saving}
            className="rounded-md bg-brand-600 px-4 py-2 text-xs font-medium text-white hover:bg-brand-700 disabled:opacity-50"
          >
            {saving ? 'Updating...' : 'Update Password'}
          </button>
        </form>
      </div>
    </StudentLayout>
  );
}
