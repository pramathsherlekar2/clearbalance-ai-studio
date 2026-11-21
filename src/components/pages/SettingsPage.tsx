import { useEffect, useState } from 'react';
import { Bell, CheckCircle2, LogOut, Sprout } from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import { importSampleFinancialDataset, updateUserProfile } from '../../lib/firestoreService';
import { CurrencyCode } from '../../types/finance';
import { Button, Card } from '../ui/Primitives';

export function SettingsPage() {
  const { user, profile, logout } = useFinance();
  const [currency, setCurrency] = useState<CurrencyCode>(profile?.currency ?? 'INR');
  const [notificationsEnabled, setNotificationsEnabled] = useState(
    profile?.notificationsEnabled ?? true
  );
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!profile) return;
    setCurrency(profile.currency);
    setNotificationsEnabled(profile.notificationsEnabled);
  }, [profile]);

  const handleSave = async () => {
    if (!user) return;
    setSaving(true);
    setMessage(null);
    try {
      await updateUserProfile(user.uid, { currency, notificationsEnabled });
      setMessage('Preferences updated and synchronized across your workspace.');
    } finally {
      setSaving(false);
    }
  };

  const handleImportSample = async () => {
    if (!user) return;
    setImporting(true);
    setMessage(null);
    try {
      await importSampleFinancialDataset(user.uid);
      setMessage('Sample financial dataset imported into your account.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-5">
      <Card>
        <h2 className="text-lg font-bold text-[#3B281B] mb-4">Workspace & Alert Settings</h2>
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">
              Display Currency
            </label>
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
              className="w-full sm:w-64 px-3.5 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm text-[#3B281B]"
            >
              <option value="INR">Indian Rupee (INR ₹)</option>
              <option value="USD">US Dollar (USD $)</option>
              <option value="EUR">Euro (EUR €)</option>
              <option value="GBP">British Pound (GBP £)</option>
            </select>
          </div>

          <label className="flex items-center gap-3 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={notificationsEnabled}
              onChange={(e) => setNotificationsEnabled(e.target.checked)}
              className="w-4 h-4 accent-[#5A3E2B]"
            />
            <span className="text-sm text-[#3B281B] inline-flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#D5851F]" />
              Enable proactive Spending Drift Nudges & renewal warnings
            </span>
          </label>

          {message && (
            <div className="p-3 rounded-xl bg-[#E4EEDB] border border-[#9BB983] text-xs font-medium text-[#3F592B] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4" />
              <span>{message}</span>
            </div>
          )}

          <div className="pt-2">
            <Button variant="primary" onClick={handleSave} disabled={saving}>
              {saving ? 'Saving...' : 'Save Preferences'}
            </Button>
          </div>
        </div>
      </Card>

      <Card>
        <h3 className="text-base font-bold text-[#3B281B] mb-1">Sample Test Dataset</h3>
        <p className="text-xs text-[#6B5342] mb-4">
          Populate sample transactions, subscriptions, goals, and rules to test all ClearBalance features interactively.
        </p>
        <Button variant="secondary" onClick={handleImportSample} disabled={importing}>
          <Sprout className="w-4 h-4 text-[#6E8F53]" />
          {importing ? 'Importing...' : 'Load Sample Financial Dataset'}
        </Button>
      </Card>

      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-[#3B281B]">Account Session</h3>
            <p className="text-xs text-[#6B5342]">Signed in as {user?.email}</p>
          </div>
          <Button variant="danger" size="sm" onClick={logout}>
            <LogOut className="w-4 h-4" />
            Sign Out
          </Button>
        </div>
      </Card>
    </div>
  );
}
