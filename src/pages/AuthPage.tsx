import { useState, type FormEvent } from 'react';
import { motion } from 'framer-motion';
import { Cpu, Layers, Mail, ShieldCheck, Sparkles } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { JarvisCore } from '../components/JarvisCore';

type AuthTab = 'login' | 'register' | 'reset';

function mapAuthError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('auth/operation-not-allowed')) {
    return 'Email/Password sign-in is not enabled yet in Firebase Console. Use "Continue with Google" right now, or enable Email/Password under Firebase Console → Authentication → Sign-in method.';
  }
  if (raw.includes('auth/invalid-credential') || raw.includes('auth/wrong-password')) {
    return 'Incorrect email or password. Please check your credentials and try again.';
  }
  if (raw.includes('auth/email-already-in-use')) {
    return 'An account with this email already exists. Try signing in instead.';
  }
  if (raw.includes('auth/weak-password')) {
    return 'Please choose a stronger password with at least 6 characters.';
  }
  if (raw.includes('auth/popup-closed-by-user')) {
    return 'Sign-in window was closed before completing.';
  }
  return raw.replace(/^Firebase:\s*/i, '');
}

export function AuthPage() {
  const { signInWithGoogle, signInWithEmail, registerWithEmail, sendResetEmail } = useAuth();

  const [tab, setTab] = useState<AuthTab>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleGoogle = async () => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      if (tab === 'login') {
        await signInWithEmail(email, password);
      } else if (tab === 'register') {
        await registerWithEmail(name, email, password);
        setNotice(
          'Account created. Please check your inbox for a verification link before saving study data.',
        );
      } else {
        await sendResetEmail(email);
        setNotice('Password reset instructions have been sent to your email address.');
      }
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="hud-grid-bg relative flex min-h-screen w-full items-center justify-center overflow-x-clip px-4 py-8 sm:px-6">
      {/* Subtle decorative circuit frame lines */}
      <div className="pointer-events-none fixed inset-4 hidden rounded-2xl border border-[#00E5FF]/10 sm:block" />
      <div className="pointer-events-none fixed top-4 left-4 hidden h-8 w-8 border-t-2 border-l-2 border-[#00E5FF]/45 sm:block" />
      <div className="pointer-events-none fixed top-4 right-4 hidden h-8 w-8 border-t-2 border-r-2 border-[#00E5FF]/45 sm:block" />
      <div className="pointer-events-none fixed bottom-4 left-4 hidden h-8 w-8 border-b-2 border-l-2 border-[#00E5FF]/45 sm:block" />
      <div className="pointer-events-none fixed right-4 bottom-4 hidden h-8 w-8 border-r-2 border-b-2 border-[#00E5FF]/45 sm:block" />

      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        className="relative z-10 grid w-full max-w-5xl items-center gap-8 lg:grid-cols-12 lg:gap-12"
      >
        {/* Left: Cinematic JARVIS Core Visualization */}
        <div className="flex flex-col items-center text-center lg:col-span-6 lg:items-start lg:text-left">
          <p className="inline-flex items-center gap-2 font-mono text-[11px] font-medium tracking-[0.24em] text-[#00E5FF] uppercase">
            <span className="h-1.5 w-1.5 rounded-full bg-[#00F5B0] shadow-[0_0_8px_#00F5B0]" />
            Initializing Learning Intelligence
          </p>

          <h1 className="mt-3 font-display text-4xl font-bold tracking-[0.06em] text-[#EAFBFF] sm:text-5xl">
            AI STUDYMATE
          </h1>
          <p className="mt-2.5 max-w-md text-base text-[#9CEFFF]">
            Your personal AI-powered learning assistant.
          </p>

          <div className="my-7 flex w-full justify-center lg:justify-start">
            <JarvisCore
              state={busy ? 'processing' : error ? 'error' : 'idle'}
              size="xl"
              showTelemetry
              label="JARVIS AI CORE"
            />
          </div>

          <div className="grid w-full max-w-md grid-cols-3 gap-3 border-t border-[#00E5FF]/15 pt-5 text-left">
            <div className="space-y-1">
              <Cpu className="h-4 w-4 text-[#00E5FF]" />
              <p className="font-mono text-[10px] tracking-[0.12em] text-[#EAFBFF] uppercase">
                Cited RAG Q&amp;A
              </p>
            </div>
            <div className="space-y-1">
              <Sparkles className="h-4 w-4 text-[#00E5FF]" />
              <p className="font-mono text-[10px] tracking-[0.12em] text-[#EAFBFF] uppercase">
                Auto OCR &amp; Quiz
              </p>
            </div>
            <div className="space-y-1">
              <Layers className="h-4 w-4 text-[#00E5FF]" />
              <p className="font-mono text-[10px] tracking-[0.12em] text-[#EAFBFF] uppercase">
                3D Flashcards
              </p>
            </div>
          </div>
        </div>

        {/* Right: Holographic Access Panel */}
        <div className="hud-panel-glow relative rounded-2xl p-6 sm:p-8 lg:col-span-6">
          <span className="pointer-events-none absolute top-0 left-0 h-3 w-3 rounded-tl-2xl border-t-2 border-l-2 border-[#00E5FF]" />
          <span className="pointer-events-none absolute top-0 right-0 h-3 w-3 rounded-tr-2xl border-t-2 border-r-2 border-[#00E5FF]" />
          <span className="pointer-events-none absolute bottom-0 left-0 h-3 w-3 rounded-bl-2xl border-b-2 border-l-2 border-[#00E5FF]" />
          <span className="pointer-events-none absolute right-0 bottom-0 h-3 w-3 rounded-br-2xl border-r-2 border-b-2 border-[#00E5FF]" />

          <div className="flex items-center justify-between border-b border-[#00E5FF]/15 pb-4">
            <div>
              <p className="font-mono text-[10px] tracking-[0.2em] text-[#00E5FF] uppercase">
                Operator Authentication
              </p>
              <h2 className="mt-1 font-display text-2xl font-bold text-[#EAFBFF]">
                {tab === 'login' && 'Access Command Centre'}
                {tab === 'register' && 'Register New Profile'}
                {tab === 'reset' && 'Restore Access Key'}
              </h2>
            </div>
            <ShieldCheck className="h-6 w-6 shrink-0 text-[#00F5B0]" />
          </div>

          <button
            type="button"
            onClick={handleGoogle}
            disabled={busy}
            className="hud-btn-secondary mt-5 flex w-full items-center justify-center gap-3 rounded-lg px-4 py-2.5 text-sm font-medium disabled:opacity-60"
          >
            <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
              />
            </svg>
            <span>Continue with Google</span>
          </button>

          <div className="my-5 flex items-center gap-3">
            <div className="h-px flex-1 bg-[#00E5FF]/15" />
            <span className="font-mono text-[10px] tracking-[0.16em] text-[#8BA8B8] uppercase">
              or credentials
            </span>
            <div className="h-px flex-1 bg-[#00E5FF]/15" />
          </div>

          <div className="mb-4 grid grid-cols-2 rounded-lg border border-[#00E5FF]/20 bg-[#02070D]/60 p-1">
            <button
              type="button"
              onClick={() => {
                setTab('login');
                setError(null);
                setNotice(null);
              }}
              className={`rounded-md py-1.5 font-mono text-xs font-medium tracking-wider uppercase transition-all ${
                tab === 'login'
                  ? 'bg-[#00E5FF]/18 text-[#EAFBFF] shadow-[0_0_12px_rgba(0,229,255,0.2)]'
                  : 'text-[#8BA8B8] hover:text-[#9CEFFF]'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('register');
                setError(null);
                setNotice(null);
              }}
              className={`rounded-md py-1.5 font-mono text-xs font-medium tracking-wider uppercase transition-all ${
                tab === 'register'
                  ? 'bg-[#00E5FF]/18 text-[#EAFBFF] shadow-[0_0_12px_rgba(0,229,255,0.2)]'
                  : 'text-[#8BA8B8] hover:text-[#9CEFFF]'
              }`}
            >
              Register
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {tab === 'register' && (
              <div>
                <label className="mb-1.5 block font-mono text-[10px] tracking-[0.14em] text-[#9CEFFF] uppercase">
                  Full Name
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Priya Sharma"
                  className="hud-input w-full rounded-lg px-3.5 py-2.5 text-sm"
                />
              </div>
            )}

            <div>
              <label className="mb-1.5 block font-mono text-[10px] tracking-[0.14em] text-[#9CEFFF] uppercase">
                Student Email
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@college.edu"
                className="hud-input w-full rounded-lg px-3.5 py-2.5 text-sm"
              />
            </div>

            {tab !== 'reset' && (
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="font-mono text-[10px] tracking-[0.14em] text-[#9CEFFF] uppercase">
                    Password
                  </label>
                  {tab === 'login' && (
                    <button
                      type="button"
                      onClick={() => {
                        setTab('reset');
                        setError(null);
                        setNotice(null);
                      }}
                      className="text-xs font-medium text-[#00E5FF] hover:underline"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  className="hud-input w-full rounded-lg px-3.5 py-2.5 text-sm"
                />
              </div>
            )}

            {error && (
              <div className="rounded-lg border border-[#FF5263]/40 bg-[#FF5263]/10 p-3 text-xs text-[#FF5263]">
                {error}
              </div>
            )}

            {notice && (
              <div className="rounded-lg border border-[#00F5B0]/40 bg-[#00F5B0]/10 p-3 text-xs text-[#00F5B0]">
                {notice}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="hud-btn-primary flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm tracking-wide uppercase disabled:opacity-60"
            >
              <Mail className="h-4 w-4" />
              <span>
                {busy
                  ? 'Authenticating...'
                  : tab === 'login'
                    ? 'Initialize Session'
                    : tab === 'register'
                      ? 'Create Operator Profile'
                      : 'Transmit Reset Link'}
              </span>
            </button>

            {tab === 'reset' && (
              <button
                type="button"
                onClick={() => {
                  setTab('login');
                  setError(null);
                  setNotice(null);
                }}
                className="w-full text-center font-mono text-xs text-[#8BA8B8] hover:text-[#9CEFFF]"
              >
                Return to Sign In
              </button>
            )}
          </form>
        </div>
      </motion.div>
    </div>
  );
}
