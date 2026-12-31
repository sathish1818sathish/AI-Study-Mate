import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  BookOpen,
  BrainCircuit,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  Cpu,
  FileText,
  GraduationCap,
  HelpCircle,
  History,
  Layers,
  LayoutDashboard,
  Lightbulb,
  Menu,
  MessageSquareText,
  Repeat,
  Settings,
  Target,
  TrendingDown,
  User,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { DEFAULT_AVATAR_URL, formatShortDate, safeImageUrl } from '../utils/format';
import { JarvisCore } from './JarvisCore';
import type { PageRoute, QuizResultRecord, StudyDocument } from '../types';

interface NavItem {
  id: PageRoute;
  label: string;
  mobileLabel: string;
  icon: typeof LayoutDashboard;
  group: 'core' | 'jarvis' | 'tools' | 'system';
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', mobileLabel: 'Home', icon: LayoutDashboard, group: 'core' },
  { id: 'documents', label: 'Documents', mobileLabel: 'Docs', icon: FileText, group: 'core' },
  { id: 'assistant', label: 'AI Assistant', mobileLabel: 'JARVIS', icon: Cpu, group: 'core' },
  { id: 'chat', label: 'Smart Q&A', mobileLabel: 'Q&A', icon: MessageSquareText, group: 'core' },
  { id: 'quiz', label: 'AI Quiz', mobileLabel: 'Quiz', icon: GraduationCap, group: 'core' },
  { id: 'flashcards', label: 'Flashcards', mobileLabel: 'Cards', icon: Layers, group: 'core' },
  { id: 'learning-path', label: 'Learning Path', mobileLabel: 'Path', icon: Compass, group: 'jarvis' },
  { id: 'tutor', label: 'Adaptive Tutor', mobileLabel: 'Tutor', icon: BrainCircuit, group: 'jarvis' },
  { id: 'weak-topics', label: 'Weak Topics', mobileLabel: 'Weak', icon: TrendingDown, group: 'jarvis' },
  { id: 'revision', label: 'Revision Centre', mobileLabel: 'Revise', icon: Repeat, group: 'jarvis' },
  { id: 'planner', label: 'Study Planner', mobileLabel: 'Plan', icon: CalendarClock, group: 'jarvis' },
  { id: 'exam-prep', label: 'Exam Prep Mode', mobileLabel: 'Exam', icon: Target, group: 'jarvis' },
  { id: 'doubt-solver', label: 'AI Doubt Solver', mobileLabel: 'Doubt', icon: HelpCircle, group: 'jarvis' },
  { id: 'gap-analysis', label: 'Learning Gaps', mobileLabel: 'Gaps', icon: AlertTriangle, group: 'jarvis' },
  { id: 'explainer', label: 'Concept Explainer', mobileLabel: 'Explain', icon: Lightbulb, group: 'tools' },
  { id: 'summarizer', label: 'Topic Summarizer', mobileLabel: 'Summary', icon: BookOpen, group: 'tools' },
  { id: 'progress', label: 'Analytics', mobileLabel: 'Stats', icon: BarChart3, group: 'tools' },
  { id: 'history', label: 'Learning History', mobileLabel: 'History', icon: History, group: 'tools' },
  { id: 'settings', label: 'Settings', mobileLabel: 'Settings', icon: Settings, group: 'system' },
  { id: 'profile', label: 'Profile', mobileLabel: 'Profile', icon: User, group: 'system' },
];

const MOBILE_PRIMARY_IDS: PageRoute[] = ['dashboard', 'documents', 'assistant', 'quiz', 'flashcards'];

const PAGE_LABELS: Record<PageRoute, { title: string; code: string }> = {
  dashboard: { title: 'Command Centre', code: 'SYS-01' },
  documents: { title: 'Document Matrix', code: 'DOC-02' },
  assistant: { title: 'JARVIS AI Assistant', code: 'AI-03' },
  chat: { title: 'Smart Q&A Console', code: 'RAG-04' },
  explainer: { title: 'Concept Explainer', code: 'EXP-05' },
  summarizer: { title: 'Topic Summarizer', code: 'SUM-06' },
  quiz: { title: 'AI Quiz Engine', code: 'QIZ-07' },
  flashcards: { title: 'Flashcard Studio', code: 'MEM-08' },
  progress: { title: 'Study Analytics', code: 'ANL-09' },
  history: { title: 'Learning History', code: 'LOG-10' },
  settings: { title: 'System Settings', code: 'CFG-11' },
  profile: { title: 'Operator Profile', code: 'USR-12' },
  'learning-path': { title: 'Personalized Learning Path', code: 'LP-13' },
  tutor: { title: 'Adaptive AI Tutor', code: 'TUT-14' },
  'weak-topics': { title: 'Weak Topic Analysis', code: 'WTK-15' },
  revision: { title: 'Revision Centre (SM-2)', code: 'REV-16' },
  planner: { title: 'AI Study Planner', code: 'PLN-17' },
  'exam-prep': { title: 'Exam Preparation Mode', code: 'EXM-18' },
  'doubt-solver': { title: 'AI Doubt Solver', code: 'DBT-19' },
  'gap-analysis': { title: 'Learning Gap Analysis', code: 'GAP-20' },
};

interface LayoutProps {
  currentPage: PageRoute;
  onNavigate: (page: PageRoute) => void;
  documents?: StudyDocument[];
  quizResults?: QuizResultRecord[];
  systemBusy?: boolean;
  children: ReactNode;
}

export function Layout({
  currentPage,
  onNavigate,
  documents = [],
  quizResults = [],
  systemBusy = false,
  children,
}: LayoutProps) {
  const { profile, user, resendVerificationEmail, refreshAuthUser } = useAuth();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('studymate_sidebar_collapsed') === '1';
    } catch {
      return false;
    }
  });
  const [avatarBroken, setAvatarBroken] = useState(false);
  const [verifyNotice, setVerifyNotice] = useState<string | null>(null);
  const [notifOpen, setNotifOpen] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const notifRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const toggleCollapse = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('studymate_sidebar_collapsed', next ? '1' : '0');
      } catch {
        // Ignore storage error
      }
      return next;
    });
  };

  const displayName = profile?.displayName || user?.displayName || 'Student';
  const avatarSrc = !avatarBroken
    ? safeImageUrl(profile?.photoURL || user?.photoURL) || DEFAULT_AVATAR_URL
    : null;

  const notifications = useMemo(() => {
    const list: Array<{
      id: string;
      title: string;
      meta: string;
      tone: 'success' | 'warning' | 'error' | 'info';
      target: PageRoute;
    }> = [];

    if (user && !user.emailVerified) {
      list.push({
        id: 'verify',
        title: 'Email verification pending',
        meta: 'Verify to unlock full cross-device cloud sync',
        tone: 'warning',
        target: 'profile',
      });
    }

    for (const d of documents.filter((doc) => doc.status === 'failed' || doc.status === 'ocr_required').slice(0, 3)) {
      list.push({
        id: `doc_err_${d.documentId}`,
        title: `Action needed: ${d.fileName}`,
        meta: d.processingError ? d.processingError.slice(0, 68) : 'Retry OCR or indexing',
        tone: 'error',
        target: 'documents',
      });
    }

    for (const d of documents.filter((doc) => doc.status === 'ready').slice(0, 2)) {
      list.push({
        id: `doc_ok_${d.documentId}`,
        title: `${d.fileName} indexed`,
        meta: `${d.totalPages} ${d.unitLabel === 'slide' ? 'slides' : 'pages'} · ${d.chunkCount} chunks ready`,
        tone: 'success',
        target: 'documents',
      });
    }

    for (const q of quizResults.slice(0, 2)) {
      list.push({
        id: `quiz_${q.resultId}`,
        title: `Quiz complete: ${q.topic}`,
        meta: `Score ${q.scorePercent}% · ${formatShortDate(q.completedAt)}`,
        tone: 'info',
        target: 'quiz',
      });
    }

    return list.slice(0, 6);
  }, [user, documents, quizResults]);

  const alertCount = notifications.filter((n) => n.tone === 'error' || n.tone === 'warning').length;
  const readyDocCount = documents.filter((d) => d.status === 'ready').length;

  const formattedDate = now.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: '2-digit',
  });
  const formattedTime = now.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  const handleNav = (id: PageRoute) => {
    onNavigate(id);
    setDrawerOpen(false);
    setNotifOpen(false);
  };

  const renderNavSection = (
    group: NavItem['group'],
    heading: string,
    isMobileDrawer = false,
  ) => {
    const items = NAV_ITEMS.filter((i) => i.group === group);
    return (
      <div className="space-y-1">
        {(!collapsed || isMobileDrawer) && (
          <p className="px-3 pt-3 pb-1 font-mono text-[10px] font-medium tracking-[0.2em] text-[#8BA8B8]/70 uppercase">
            {heading}
          </p>
        )}
        {items.map((item) => {
          const Icon = item.icon;
          const active = currentPage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              title={collapsed && !isMobileDrawer ? item.label : undefined}
              onClick={() => handleNav(item.id)}
              className={`group relative flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium whitespace-nowrap transition-all ${
                active
                  ? 'border border-[#00E5FF]/40 bg-[#00E5FF]/12 text-[#EAFBFF] shadow-[0_0_16px_rgba(0,229,255,0.14)]'
                  : 'border border-transparent text-[#8BA8B8] hover:border-[#00E5FF]/20 hover:bg-[#0B1B2A]/80 hover:text-[#9CEFFF]'
              } ${collapsed && !isMobileDrawer ? 'justify-center px-2' : ''}`}
            >
              {active && (
                <span className="absolute top-1/2 left-0 h-5 w-0.5 -translate-y-1/2 rounded-full bg-[#00E5FF] shadow-[0_0_8px_#00E5FF]" />
              )}
              <Icon
                className={`h-4 w-4 shrink-0 ${
                  active ? 'text-[#00E5FF]' : 'text-[#8BA8B8] group-hover:text-[#00E5FF]'
                }`}
              />
              {(!collapsed || isMobileDrawer) && <span className="truncate">{item.label}</span>}
            </button>
          );
        })}
      </div>
    );
  };

  return (
    <div className="hud-grid-bg flex min-h-screen w-full overflow-x-clip text-[#EAFBFF]">
      {/* Desktop Collapsible Holographic Sidebar */}
      <aside
        className={`sticky top-0 hidden h-screen shrink-0 flex-col border-r border-[#00E5FF]/18 bg-[#061321]/92 backdrop-blur-xl transition-[width] duration-200 lg:flex ${
          collapsed ? 'w-[78px]' : 'w-64'
        }`}
      >
        {/* Brand Header */}
        <div className="flex h-16 shrink-0 items-center justify-between border-b border-[#00E5FF]/15 px-4">
          <button
            type="button"
            onClick={() => handleNav('dashboard')}
            className="flex min-w-0 items-center gap-2.5 text-left"
          >
            <JarvisCore state={systemBusy ? 'processing' : 'idle'} size="xs" />
            {!collapsed && (
              <div className="min-w-0">
                <p className="truncate font-display text-base font-bold tracking-[0.08em] text-[#EAFBFF]">
                  AI STUDYMATE
                </p>
                <p className="font-mono text-[9px] tracking-[0.2em] text-[#00E5FF] uppercase">
                  JARVIS OS v2.4
                </p>
              </div>
            )}
          </button>

          <button
            type="button"
            onClick={toggleCollapse}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#00E5FF]/20 text-[#8BA8B8] transition-colors hover:border-[#00E5FF]/50 hover:text-[#00E5FF] lg:flex"
          >
            {collapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronLeft className="h-3.5 w-3.5" />}
          </button>
        </div>

        {/* Mini System Status Card */}
        {!collapsed && (
          <div className="mx-3 mt-3 rounded-lg border border-[#00E5FF]/20 bg-[#0B1B2A]/65 p-3">
            <div className="flex items-center justify-between font-mono text-[10px] tracking-[0.14em] uppercase">
              <span className="flex items-center gap-1.5 text-[#00F5B0]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#00F5B0] shadow-[0_0_6px_#00F5B0]" />
                {systemBusy ? 'Processing' : 'Core Online'}
              </span>
              <span className="text-[#8BA8B8] tabular-nums">{readyDocCount} Docs</span>
            </div>
            <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-[#02070D]">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#168BFF] to-[#00E5FF] transition-all duration-500"
                style={{ width: readyDocCount > 0 ? `${Math.min(100, 35 + readyDocCount * 15)}%` : '20%' }}
              />
            </div>
          </div>
        )}

        {/* Navigation Links */}
        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-2" aria-label="Main navigation">
          {renderNavSection('core', 'Core Systems')}
          {renderNavSection('jarvis', 'JARVIS Learning Intelligence')}
          {renderNavSection('tools', 'Intelligence')}
          {renderNavSection('system', 'Operator')}
        </nav>

        {/* Bottom Operator Card */}
        <div className="shrink-0 border-t border-[#00E5FF]/15 p-3">
          <button
            type="button"
            onClick={() => handleNav('profile')}
            className={`flex w-full items-center gap-2.5 rounded-lg border border-transparent p-2 text-left transition-colors hover:border-[#00E5FF]/25 hover:bg-[#0B1B2A]/80 ${
              collapsed ? 'justify-center' : ''
            }`}
          >
            {avatarSrc ? (
              <img
                src={avatarSrc}
                alt={displayName}
                referrerPolicy="no-referrer"
                onError={() => setAvatarBroken(true)}
                className="h-9 w-9 shrink-0 rounded-full border border-[#00E5FF]/40 object-cover"
              />
            ) : (
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#00E5FF]/40 bg-[#00E5FF]/15 font-display text-sm font-bold text-[#9CEFFF]">
                {displayName.slice(0, 1).toUpperCase()}
              </span>
            )}
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-[#EAFBFF]">{displayName}</p>
                <p className="truncate font-mono text-[10px] text-[#8BA8B8]">
                  {profile?.department || user?.email || 'Authenticated'}
                </p>
              </div>
            )}
          </button>
        </div>
      </aside>

      {/* Mobile Slide-Out Drawer */}
      <AnimatePresence>
        {drawerOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="fixed inset-0 bg-[#02070D]/75 backdrop-blur-xs"
              onClick={() => setDrawerOpen(false)}
            />
            <motion.aside
              initial={{ x: -290 }}
              animate={{ x: 0 }}
              exit={{ x: -290 }}
              transition={{ type: 'spring', stiffness: 320, damping: 32 }}
              className="relative z-10 flex w-72 max-w-[84vw] flex-col border-r border-[#00E5FF]/30 bg-[#061321]/98 shadow-2xl"
            >
              <div className="flex h-14 items-center justify-between border-b border-[#00E5FF]/20 px-4">
                <div className="flex items-center gap-2.5">
                  <JarvisCore state={systemBusy ? 'processing' : 'idle'} size="xs" />
                  <div>
                    <p className="font-display text-sm font-bold tracking-[0.08em] text-[#EAFBFF]">
                      AI STUDYMATE
                    </p>
                    <p className="font-mono text-[9px] tracking-[0.18em] text-[#00E5FF] uppercase">
                      JARVIS CORE ONLINE
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label="Close navigation menu"
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#00E5FF]/20 text-[#9CEFFF] hover:bg-[#00E5FF]/10"
                >
                  <X className="h-4.5 w-4.5" />
                </button>
              </div>
              <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-3">
                {renderNavSection('core', 'Core Systems', true)}
                {renderNavSection('jarvis', 'JARVIS Learning Intelligence', true)}
                {renderNavSection('tools', 'Intelligence', true)}
                {renderNavSection('system', 'Operator', true)}
              </nav>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Command Bar */}
        <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[#00E5FF]/18 bg-[#02070D]/86 px-4 backdrop-blur-xl sm:px-6 lg:h-16">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open menu"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#00E5FF]/25 bg-[#0B1B2A]/80 text-[#9CEFFF] hover:border-[#00E5FF]/60 lg:hidden"
            >
              <Menu className="h-4.5 w-4.5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="hidden font-mono text-[10px] tracking-[0.18em] text-[#00E5FF] uppercase sm:inline">
                  AI STUDYMATE SYSTEM
                </span>
                <span className="hidden text-[#00E5FF]/35 sm:inline">/</span>
                <span className="font-mono text-[10px] tracking-[0.16em] text-[#8BA8B8] uppercase">
                  {PAGE_LABELS[currentPage].code}
                </span>
              </div>
              <h1 className="truncate font-display text-base font-bold tracking-wide text-[#EAFBFF] sm:text-lg">
                {PAGE_LABELS[currentPage].title}
              </h1>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            {/* Live Core Status Pill (desktop) */}
            <div className="hidden items-center gap-2 rounded-lg border border-[#00F5B0]/30 bg-[#00F5B0]/8 px-2.5 py-1.5 font-mono text-[10px] tracking-[0.14em] text-[#00F5B0] uppercase xl:flex">
              <span className="h-1.5 w-1.5 rounded-full bg-[#00F5B0] shadow-[0_0_8px_#00F5B0]" />
              {systemBusy ? 'JARVIS PROCESSING' : 'JARVIS CORE ONLINE'}
            </div>

            {/* Live Date & Time */}
            <div className="hidden flex-col items-end font-mono leading-tight md:flex">
              <span className="text-xs font-semibold tabular-nums text-[#9CEFFF]">
                {formattedTime}
              </span>
              <span className="text-[10px] tracking-[0.12em] text-[#8BA8B8] uppercase">
                {formattedDate}
              </span>
            </div>

            {/* Notifications Dropdown */}
            <div ref={notifRef} className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((o) => !o)}
                aria-label="Notifications"
                className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-[#00E5FF]/22 bg-[#0B1B2A]/80 text-[#9CEFFF] transition-colors hover:border-[#00E5FF]/55 hover:text-[#EAFBFF]"
              >
                <Bell className="h-4 w-4" />
                {alertCount > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#FF5263] px-1 font-mono text-[9px] font-bold text-white shadow-[0_0_8px_#FF5263]">
                    {alertCount}
                  </span>
                )}
              </button>

              <AnimatePresence>
                {notifOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 8, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 6, scale: 0.98 }}
                    transition={{ duration: 0.16 }}
                    className="hud-panel-glow absolute right-0 mt-2 w-80 max-w-[90vw] overflow-hidden rounded-xl z-50"
                  >
                    <div className="flex items-center justify-between border-b border-[#00E5FF]/20 px-4 py-3">
                      <span className="font-mono text-[11px] font-semibold tracking-[0.16em] text-[#9CEFFF] uppercase">
                        System Telemetry
                      </span>
                      <span className="font-mono text-[10px] text-[#8BA8B8]">
                        {notifications.length} event{notifications.length === 1 ? '' : 's'}
                      </span>
                    </div>
                    <div className="max-h-80 divide-y divide-[#00E5FF]/10 overflow-y-auto">
                      {notifications.length === 0 ? (
                        <p className="p-4 text-center text-xs text-[#8BA8B8]">
                          All systems nominal. No new alerts.
                        </p>
                      ) : (
                        notifications.map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => handleNav(n.target)}
                            className="flex w-full items-start gap-2.5 px-4 py-3 text-left transition-colors hover:bg-[#00E5FF]/8"
                          >
                            {n.tone === 'error' || n.tone === 'warning' ? (
                              <AlertTriangle
                                className={`mt-0.5 h-4 w-4 shrink-0 ${
                                  n.tone === 'error' ? 'text-[#FF5263]' : 'text-[#FFC857]'
                                }`}
                              />
                            ) : (
                              <CheckCircle2
                                className={`mt-0.5 h-4 w-4 shrink-0 ${
                                  n.tone === 'success' ? 'text-[#00F5B0]' : 'text-[#00E5FF]'
                                }`}
                              />
                            )}
                            <div className="min-w-0">
                              <p className="truncate text-xs font-medium text-[#EAFBFF]">{n.title}</p>
                              <p className="mt-0.5 text-[11px] text-[#8BA8B8]">{n.meta}</p>
                            </div>
                          </button>
                        ))
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Settings Shortcut */}
            <button
              type="button"
              onClick={() => handleNav('settings')}
              aria-label="System settings"
              className="hidden h-9 w-9 items-center justify-center rounded-lg border border-[#00E5FF]/22 bg-[#0B1B2A]/80 text-[#9CEFFF] transition-colors hover:border-[#00E5FF]/55 hover:text-[#EAFBFF] sm:flex"
            >
              <Settings className="h-4 w-4" />
            </button>

            {/* Profile Avatar Shortcut */}
            <button
              type="button"
              onClick={() => handleNav('profile')}
              aria-label="Open profile"
              className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-lg border border-[#00E5FF]/35 bg-[#0B1B2A] transition-colors hover:border-[#00E5FF]"
            >
              {avatarSrc ? (
                <img
                  src={avatarSrc}
                  alt={displayName}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarBroken(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className="font-display text-xs font-bold text-[#9CEFFF]">
                  {displayName.slice(0, 1).toUpperCase()}
                </span>
              )}
            </button>
          </div>
        </header>

        {/* Unverified Email Notice */}
        {user && !user.emailVerified && (
          <div className="border-b border-[#FFC857]/35 bg-[#FFC857]/10 px-4 py-2.5 text-xs text-[#FFC857] sm:px-6">
            <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
              <span>
                Verify email ({user.email}) to activate full cloud synchronization.
                {verifyNotice ? ` · ${verifyNotice}` : ''}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await resendVerificationEmail();
                    setVerifyNotice('Verification email sent.');
                  }}
                  className="rounded-md border border-[#FFC857]/40 bg-[#0B1B2A] px-2.5 py-1 font-medium text-[#FFC857] hover:bg-[#FFC857]/15"
                >
                  Resend
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await refreshAuthUser();
                    setVerifyNotice('Status checked.');
                  }}
                  className="rounded-md bg-[#FFC857] px-2.5 py-1 font-semibold text-[#02070D]"
                >
                  Verify Status
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Main Viewport */}
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 pb-24 sm:px-6 lg:px-8 lg:pb-10">
          {children}
        </main>
      </div>

      {/* Mobile Compact Bottom HUD Bar */}
      <nav
        aria-label="Mobile navigation"
        className="fixed right-0 bottom-0 left-0 z-30 border-t border-[#00E5FF]/22 bg-[#02070D]/95 px-2 pt-1.5 pb-safe backdrop-blur-xl lg:hidden"
      >
        <div className="grid grid-cols-5 gap-1">
          {MOBILE_PRIMARY_IDS.map((id) => {
            const item = NAV_ITEMS.find((n) => n.id === id)!;
            const Icon = item.icon;
            const active = currentPage === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => handleNav(id)}
                className={`relative flex min-h-[46px] flex-col items-center justify-center rounded-lg px-1 py-1 font-mono text-[10px] font-medium tracking-wider uppercase transition-colors ${
                  active ? 'text-[#00E5FF]' : 'text-[#8BA8B8] hover:text-[#9CEFFF]'
                }`}
              >
                {active && (
                  <span className="absolute top-0 h-0.5 w-8 rounded-full bg-[#00E5FF] shadow-[0_0_8px_#00E5FF]" />
                )}
                <Icon className="h-4.5 w-4.5" />
                <span className="mt-1 truncate">{item.mobileLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
