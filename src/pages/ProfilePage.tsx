import { useEffect, useState, type FormEvent } from 'react';
import { Bell, Check, Cpu, LogOut, Save, Settings, ShieldCheck, Sliders, User } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { DEFAULT_AVATAR_URL, safeImageUrl } from '../utils/format';
import {
  loadHudPreferences,
  saveHudPreferences,
  type HudPreferences,
} from '../utils/preferences';
import { HudPanel, HudSectionHeader } from '../components/HudPrimitives';
import type { Difficulty, Flashcard, QuizResultRecord, StudyDocument } from '../types';

interface ProfilePageProps {
  initialTab?: 'profile' | 'settings';
  documents: StudyDocument[];
  quizResults: QuizResultRecord[];
  flashcards: Flashcard[];
}

function HudSwitch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 shrink-0 rounded-full border transition-colors ${
        checked
          ? 'border-[#00E5FF] bg-[#00E5FF]/30 shadow-[0_0_12px_rgba(0,229,255,0.3)]'
          : 'border-[#00E5FF]/25 bg-[#02070D]'
      }`}
    >
      <span
        className={`absolute top-0.5 h-4.5 w-4.5 rounded-full transition-transform ${
          checked ? 'translate-x-5 bg-[#00E5FF]' : 'translate-x-0.5 bg-[#8BA8B8]'
        }`}
      />
    </button>
  );
}

export function ProfilePage({
  initialTab = 'profile',
  documents,
  quizResults,
  flashcards,
}: ProfilePageProps) {
  const { user, profile, refreshProfile, logout } = useAuth();
  const [tab, setTab] = useState<'profile' | 'settings'>(initialTab);
  const [displayName, setDisplayName] = useState(
    profile?.displayName || user?.displayName || 'Student',
  );
  const [institution, setInstitution] = useState(profile?.institution || '');
  const [department, setDepartment] = useState(profile?.department || '');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [imgBroken, setImgBroken] = useState(false);
  const [prefs, setPrefs] = useState<HudPreferences>(() => loadHudPreferences());
  const [prefsSaved, setPrefsSaved] = useState(false);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const avgScore =
    quizResults.length > 0
      ? Math.round(quizResults.reduce((s, r) => s + r.scorePercent, 0) / quizResults.length)
      : 0;

  const avatarSrc = !imgBroken
    ? safeImageUrl(profile?.photoURL || user?.photoURL) || DEFAULT_AVATAR_URL
    : null;

  const updatePref = <K extends keyof HudPreferences>(key: K, value: HudPreferences[K]) => {
    const next = { ...prefs, [key]: value };
    setPrefs(next);
    saveHudPreferences(next);
    setPrefsSaved(true);
    setTimeout(() => setPrefsSaved(false), 1200);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!user?.emailVerified) {
      setError('Verify your email address first to update your saved profile.');
      return;
    }
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      await refreshProfile({
        displayName: displayName.trim() || 'Student',
        institution: institution.trim(),
        department: department.trim(),
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile changes.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <HudSectionHeader
        eyebrow="Operator Control Panel"
        title={tab === 'profile' ? 'Operator Profile' : 'System Settings'}
        subtitle="Manage your academic identity, JARVIS AI defaults, notification rules, and HUD appearance."
        action={
          <div className="flex rounded-xl border border-[#00E5FF]/22 bg-[#061321]/85 p-1">
            <button
              type="button"
              onClick={() => setTab('profile')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 font-mono text-xs uppercase transition-colors ${
                tab === 'profile'
                  ? 'bg-[#00E5FF]/20 text-[#EAFBFF]'
                  : 'text-[#8BA8B8] hover:text-[#9CEFFF]'
              }`}
            >
              <User className="h-3.5 w-3.5" />
              Profile
            </button>
            <button
              type="button"
              onClick={() => setTab('settings')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 font-mono text-xs uppercase transition-colors ${
                tab === 'settings'
                  ? 'bg-[#00E5FF]/20 text-[#EAFBFF]'
                  : 'text-[#8BA8B8] hover:text-[#9CEFFF]'
              }`}
            >
              <Settings className="h-3.5 w-3.5" />
              Settings
            </button>
          </div>
        }
      />

      {tab === 'profile' ? (
        <div className="space-y-6">
          {/* Identity Card */}
          <HudPanel glow corners className="flex flex-col items-start justify-between gap-5 p-6 sm:flex-row sm:items-center">
            <div className="flex items-center gap-4">
              {avatarSrc ? (
                <img
                  src={avatarSrc}
                  alt={displayName}
                  referrerPolicy="no-referrer"
                  onError={() => setImgBroken(true)}
                  className="h-16 w-16 rounded-full border-2 border-[#00E5FF]/50 object-cover shadow-[0_0_20px_rgba(0,229,255,0.2)]"
                />
              ) : (
                <span className="flex h-16 w-16 items-center justify-center rounded-full border-2 border-[#00E5FF]/50 bg-[#00E5FF]/15 font-display text-2xl font-bold text-[#9CEFFF]">
                  {displayName.slice(0, 1).toUpperCase()}
                </span>
              )}
              <div>
                <h3 className="font-display text-xl font-bold text-[#EAFBFF]">
                  {profile?.displayName || user?.displayName || 'Student'}
                </h3>
                <p className="font-mono text-xs text-[#9CEFFF]">{user?.email}</p>
                <p
                  className={`mt-1 font-mono text-[10px] tracking-[0.14em] uppercase ${
                    user?.emailVerified ? 'text-[#00F5B0]' : 'text-[#FFC857]'
                  }`}
                >
                  {user?.emailVerified ? 'Verified Operator' : 'Verification Pending'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void logout()}
              className="inline-flex items-center gap-2 rounded-lg border border-[#FF5263]/40 bg-[#FF5263]/10 px-4 py-2 font-mono text-xs font-semibold text-[#FF5263] uppercase hover:bg-[#FF5263]/20"
            >
              <LogOut className="h-4 w-4" />
              Sign Out
            </button>
          </HudPanel>

          {/* Study Telemetry Summary */}
          <div className="grid grid-cols-3 gap-4">
            <HudPanel hover className="p-5 text-center">
              <p className="font-mono text-2xl font-bold tabular-nums text-[#EAFBFF]">
                {documents.length}
              </p>
              <p className="mt-1 font-mono text-[10px] tracking-[0.14em] text-[#8BA8B8] uppercase">
                Documents
              </p>
            </HudPanel>
            <HudPanel hover className="p-5 text-center">
              <p className="font-mono text-2xl font-bold tabular-nums text-[#EAFBFF]">
                {quizResults.length}
              </p>
              <p className="mt-1 font-mono text-[10px] tracking-[0.14em] text-[#8BA8B8] uppercase">
                Quizzes
              </p>
            </HudPanel>
            <HudPanel hover className="p-5 text-center">
              <p className="font-mono text-2xl font-bold tabular-nums text-[#00E5FF]">
                {quizResults.length > 0 ? `${avgScore}%` : '—'}
              </p>
              <p className="mt-1 font-mono text-[10px] tracking-[0.14em] text-[#8BA8B8] uppercase">
                Avg · {flashcards.length} Cards
              </p>
            </HudPanel>
          </div>

          {/* Academic Details Form */}
          <HudPanel corners className="p-6">
            <form onSubmit={handleSave} className="space-y-4">
              <h3 className="font-display text-base font-bold text-[#EAFBFF]">Academic Credentials</h3>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block font-mono text-[10px] tracking-[0.14em] text-[#9CEFFF] uppercase">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="hud-input w-full rounded-lg px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block font-mono text-[10px] tracking-[0.14em] text-[#9CEFFF] uppercase">
                    Department / Major
                  </label>
                  <input
                    type="text"
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    placeholder="e.g. Computer Science"
                    className="hud-input w-full rounded-lg px-3.5 py-2.5 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block font-mono text-[10px] tracking-[0.14em] text-[#9CEFFF] uppercase">
                  College / University
                </label>
                <input
                  type="text"
                  value={institution}
                  onChange={(e) => setInstitution(e.target.value)}
                  placeholder="e.g. National Institute of Technology"
                  className="hud-input w-full rounded-lg px-3.5 py-2.5 text-sm"
                />
              </div>

              {error && (
                <p className="rounded-lg border border-[#FF5263]/40 bg-[#FF5263]/10 px-3 py-2 text-xs text-[#FF5263]">
                  {error}
                </p>
              )}

              <div className="flex justify-end border-t border-[#00E5FF]/15 pt-4">
                <button
                  type="submit"
                  disabled={saving}
                  className="hud-btn-primary inline-flex items-center gap-2 rounded-lg px-5 py-2 text-xs tracking-wider uppercase disabled:opacity-55"
                >
                  {saved ? <Check className="h-4 w-4" /> : <Save className="h-4 w-4" />}
                  {saving ? 'Saving...' : saved ? 'Saved' : 'Save Changes'}
                </button>
              </div>
            </form>
          </HudPanel>
        </div>
      ) : (
        <div className="space-y-5">
          {/* AI Preferences */}
          <HudPanel corners className="space-y-4 p-6">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Cpu className="h-4 w-4 text-[#00E5FF]" />
                <h3 className="font-display text-base font-bold text-[#EAFBFF]">AI Preferences</h3>
              </div>
              {prefsSaved && (
                <span className="font-mono text-[10px] text-[#00F5B0] uppercase">Saved locally</span>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block font-mono text-[10px] tracking-[0.14em] text-[#9CEFFF] uppercase">
                  Default Difficulty
                </label>
                <select
                  value={prefs.defaultDifficulty}
                  onChange={(e) => updatePref('defaultDifficulty', e.target.value as Difficulty)}
                  className="hud-input w-full rounded-lg px-3 py-2 text-sm"
                >
                  <option value="beginner">Easy</option>
                  <option value="intermediate">Medium</option>
                  <option value="advanced">Hard</option>
                </select>
              </div>

              <div>
                <label className="mb-1.5 block font-mono text-[10px] tracking-[0.14em] text-[#9CEFFF] uppercase">
                  Default Quiz Length
                </label>
                <select
                  value={prefs.defaultQuizCount}
                  onChange={(e) => updatePref('defaultQuizCount', Number(e.target.value))}
                  className="hud-input w-full rounded-lg px-3 py-2 text-sm"
                >
                  {[5, 10, 15, 20].map((c) => (
                    <option key={c} value={c}>
                      {c} questions
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between gap-4 border-t border-[#00E5FF]/12 pt-4">
              <div>
                <p className="text-sm font-medium text-[#EAFBFF]">Enable Quiz Countdown Timer</p>
                <p className="text-xs text-[#8BA8B8]">
                  Automatically enable the optional exam timer ({prefs.quizTimerMinutes} min default)
                </p>
              </div>
              <HudSwitch
                checked={prefs.quizTimerEnabled}
                onChange={(v) => updatePref('quizTimerEnabled', v)}
                label="Toggle default quiz timer"
              />
            </div>

            {prefs.quizTimerEnabled && (
              <div className="flex items-center justify-between gap-4">
                <p className="text-xs text-[#9CEFFF]">Default Timer Duration</p>
                <select
                  value={prefs.quizTimerMinutes}
                  onChange={(e) => updatePref('quizTimerMinutes', Number(e.target.value))}
                  className="hud-input rounded-lg px-3 py-1.5 font-mono text-xs"
                >
                  {[5, 10, 15, 20, 30].map((m) => (
                    <option key={m} value={m}>
                      {m} min
                    </option>
                  ))}
                </select>
              </div>
            )}
          </HudPanel>

          {/* Appearance & HUD Controls */}
          <HudPanel corners className="space-y-4 p-6">
            <div className="flex items-center gap-2">
              <Sliders className="h-4 w-4 text-[#00E5FF]" />
              <h3 className="font-display text-base font-bold text-[#EAFBFF]">
                HUD Appearance &amp; Motion
              </h3>
            </div>

            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-[#EAFBFF]">Calm HUD Mode</p>
                <p className="text-xs text-[#8BA8B8]">
                  Reduce background grid lines and scanline beams for focused reading
                </p>
              </div>
              <HudSwitch
                checked={prefs.calmHud}
                onChange={(v) => updatePref('calmHud', v)}
                label="Toggle calm HUD mode"
              />
            </div>

            <div className="flex items-center justify-between gap-4 border-t border-[#00E5FF]/12 pt-4">
              <div>
                <p className="text-sm font-medium text-[#EAFBFF]">Reduced Motion</p>
                <p className="text-xs text-[#8BA8B8]">
                  Minimize orbital ring rotation and interface transitions
                </p>
              </div>
              <HudSwitch
                checked={prefs.reducedMotion}
                onChange={(v) => updatePref('reducedMotion', v)}
                label="Toggle reduced motion"
              />
            </div>

            <div className="flex items-center justify-between gap-4 border-t border-[#00E5FF]/12 pt-4">
              <div className="flex items-center gap-2.5">
                <Bell className="h-4 w-4 text-[#00E5FF]" />
                <div>
                  <p className="text-sm font-medium text-[#EAFBFF]">System Alerts</p>
                  <p className="text-xs text-[#8BA8B8]">
                    Highlight OCR alerts, quiz completions, and indexing status in the top bar
                  </p>
                </div>
              </div>
              <HudSwitch
                checked={prefs.notificationsEnabled}
                onChange={(v) => updatePref('notificationsEnabled', v)}
                label="Toggle system alerts"
              />
            </div>
          </HudPanel>

          {/* Privacy & Security */}
          <HudPanel className="space-y-3 p-6">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#00F5B0]" />
              <h3 className="font-display text-base font-bold text-[#EAFBFF]">
                Privacy &amp; Security
              </h3>
            </div>
            <p className="text-xs leading-relaxed text-[#8BA8B8]">
              Your uploaded documents, embeddings, quizzes, flashcards, and conversation history are
              strictly scoped to your authenticated Firebase user ID and verified on every backend
              API request.
            </p>
            <div className="flex flex-wrap gap-3 pt-1 font-mono text-[10px] text-[#00F5B0] uppercase">
              <span className="rounded border border-[#00F5B0]/30 bg-[#00F5B0]/8 px-2.5 py-1">
                Auth Token Verified
              </span>
              <span className="rounded border border-[#00E5FF]/30 bg-[#00E5FF]/8 px-2.5 py-1 text-[#9CEFFF]">
                Firestore Rules Enforced
              </span>
              <span className="rounded border border-[#00E5FF]/30 bg-[#00E5FF]/8 px-2.5 py-1 text-[#9CEFFF]">
                Server-Side AI Keys
              </span>
            </div>
          </HudPanel>
        </div>
      )}
    </div>
  );
}
