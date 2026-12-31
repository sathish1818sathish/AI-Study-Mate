import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase';
import { createOrEnsureUserProfile, updateUserProfile } from '../services/firestoreService';
import { applyHudPreferenceClasses, loadHudPreferences } from '../utils/preferences';
import type { UserProfile } from '../types';

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  authReady: boolean;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (name: string, email: string, password: string) => Promise<void>;
  sendResetEmail: (email: string) => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  refreshAuthUser: () => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: (updates?: Partial<UserProfile>) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function applyThemeClass(theme: 'light' | 'dark') {
  const root = document.documentElement;
  // Keep the holographic OS dark palette active while tracking user's mode preference
  root.classList.add('dark');
  root.classList.toggle('hud-calm', theme === 'light' || loadHudPreferences().calmHud);
  try {
    localStorage.setItem('studymate_theme', theme);
  } catch {
    // Ignore storage errors
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem('studymate_theme');
      if (saved === 'dark' || saved === 'light') return saved;
    } catch {
      // Ignore storage errors
    }
    return 'dark';
  });

  useEffect(() => {
    applyThemeClass(theme);
    applyHudPreferenceClasses(loadHudPreferences());
  }, [theme]);

  const hydrateProfile = useCallback(async (firebaseUser: User) => {
    const fallbackProfile: UserProfile = {
      userId: firebaseUser.uid,
      displayName: firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Student',
      email: firebaseUser.email || '',
      photoURL: firebaseUser.photoURL || '',
      institution: '',
      department: '',
      themePreference: 'dark',
    };

    if (!firebaseUser.emailVerified) {
      setProfile(fallbackProfile);
      return;
    }

    setProfile((prev) => prev ?? fallbackProfile);

    try {
      const prof = await createOrEnsureUserProfile({
        userId: firebaseUser.uid,
        displayName: fallbackProfile.displayName,
        email: fallbackProfile.email,
        photoURL: fallbackProfile.photoURL,
      });
      setProfile(prof);
    } catch (err) {
      console.warn('Using signed-in session profile while Firestore reconnects:', err);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      if (firebaseUser) {
        void hydrateProfile(firebaseUser);
      } else {
        setProfile(null);
      }
      setAuthReady(true);
    });
    return unsub;
  }, [hydrateProfile]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      if (auth.currentUser && auth.currentUser.emailVerified) {
        void updateUserProfile(auth.currentUser.uid, { themePreference: next }).catch(() => {});
      }
      return next;
    });
  }, []);

  const signInWithGoogle = useCallback(async () => {
    await signInWithPopup(auth, googleProvider);
  }, []);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    await signInWithEmailAndPassword(auth, email.trim(), password);
  }, []);

  const registerWithEmail = useCallback(async (name: string, email: string, password: string) => {
    const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
    if (name.trim()) {
      await updateProfile(cred.user, { displayName: name.trim() });
    }
    try {
      await sendEmailVerification(cred.user);
    } catch {
      // Verification email error handled softly
    }
  }, []);

  const sendResetEmail = useCallback(async (email: string) => {
    await sendPasswordResetEmail(auth, email.trim());
  }, []);

  const resendVerificationEmail = useCallback(async () => {
    if (auth.currentUser) {
      await sendEmailVerification(auth.currentUser);
    }
  }, []);

  const refreshAuthUser = useCallback(async () => {
    if (auth.currentUser) {
      await auth.currentUser.reload();
      await auth.currentUser.getIdToken(true);
      const updated = auth.currentUser;
      setUser({ ...updated } as User);
      await hydrateProfile(updated);
    }
  }, [hydrateProfile]);

  const logout = useCallback(async () => {
    await signOut(auth);
    setProfile(null);
  }, []);

  const refreshProfile = useCallback(
    async (updates?: Partial<UserProfile>) => {
      if (!auth.currentUser) return;
      if (updates) {
        await updateUserProfile(auth.currentUser.uid, updates);
        setProfile((prev) => (prev ? { ...prev, ...updates } : prev));
      } else {
        await hydrateProfile(auth.currentUser);
      }
    },
    [hydrateProfile],
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        authReady,
        theme,
        toggleTheme,
        signInWithGoogle,
        signInWithEmail,
        registerWithEmail,
        sendResetEmail,
        resendVerificationEmail,
        refreshAuthUser,
        logout,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
