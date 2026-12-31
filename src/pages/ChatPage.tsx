import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  AlertCircle,
  Check,
  Copy,
  Cpu,
  FileText,
  Globe,
  History,
  RotateCw,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { api } from '../services/api';
import { clearChatHistory, saveChatMessage } from '../services/firestoreService';
import { useAuth } from '../context/AuthContext';
import { copyToClipboard, formatDateTime } from '../utils/format';
import { JarvisCore, type JarvisCoreState } from '../components/JarvisCore';
import { HudPanel, TypingIndicator } from '../components/HudPrimitives';
import type { ChatMessage, Citation, PageRoute, StudyDocument } from '../types';

interface ChatPageProps {
  mode?: 'assistant' | 'qa';
  documents: StudyDocument[];
  messages: ChatMessage[];
  preselectedDocId: string | null;
  pendingQuestion?: string | null;
  onPendingQuestionConsumed?: () => void;
  onMessagesChanged: () => Promise<void>;
  onNavigate: (page: PageRoute) => void;
}

type DocScopeMode = 'general' | 'all' | 'selected';

function makeConversationId(uid: string): string {
  return `conv_${uid.slice(0, 8)}_${Date.now().toString(36)}`;
}

export function ChatPage({
  mode = 'qa',
  documents,
  messages,
  preselectedDocId,
  pendingQuestion,
  onPendingQuestionConsumed,
  onMessagesChanged,
  onNavigate,
}: ChatPageProps) {
  const { user } = useAuth();
  const isAssistant = mode === 'assistant';

  const indexedDocs = useMemo(
    () => documents.filter((d) => d.status === 'ready' && d.serverIndexed !== false),
    [documents],
  );
  const nonReadyDocs = useMemo(
    () => documents.filter((d) => d.status !== 'ready' || d.serverIndexed === false),
    [documents],
  );

  const [selectedDocIds, setSelectedDocIds] = useState<string[]>(() =>
    preselectedDocId ? [preselectedDocId] : [],
  );
  const [docScope, setDocScope] = useState<DocScopeMode>(() => {
    if (preselectedDocId) return 'selected';
    return documents.some((d) => d.status === 'ready' && d.serverIndexed !== false)
      ? 'all'
      : 'general';
  });
  const userTouchedScopeRef = useRef(false);

  const [conversationId, setConversationId] = useState<string>(
    () => messages[messages.length - 1]?.conversationId || makeConversationId(user?.uid ?? 'guest'),
  );
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [processingPhase, setProcessingPhase] = useState<
    'JARVIS IS ANALYSING YOUR REQUEST...' | 'GENERATING RESPONSE...'
  >('JARVIS IS ANALYSING YOUR REQUEST...');
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [localMessages, setLocalMessages] = useState<ChatMessage[]>(messages);
  const [showHistory, setShowHistory] = useState(false);
  const [selectedCitationMsgId, setSelectedCitationMsgId] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const lastConsumedRef = useRef<string | null>(null);

  useEffect(() => {
    setLocalMessages((prev) => {
      const failedItems = prev.filter((m) => m.failed);
      if (failedItems.length === 0) return messages;
      const msgIds = new Set(messages.map((m) => m.messageId));
      const preserved = failedItems.filter((f) => !msgIds.has(f.messageId));
      return [...messages, ...preserved];
    });
    const latestConv = messages[messages.length - 1]?.conversationId;
    if (latestConv) setConversationId(latestConv);
  }, [messages]);

  useEffect(() => {
    if (preselectedDocId && indexedDocs.some((d) => d.documentId === preselectedDocId)) {
      setSelectedDocIds([preselectedDocId]);
      setDocScope('selected');
      userTouchedScopeRef.current = true;
    }
  }, [preselectedDocId, indexedDocs]);

  useEffect(() => {
    setSelectedDocIds((prev) => {
      const valid = prev.filter((id) => indexedDocs.some((d) => d.documentId === id));
      if (docScope === 'selected' && valid.length === 0) {
        setDocScope(indexedDocs.length > 0 ? 'all' : 'general');
      }
      return valid;
    });
    if (!userTouchedScopeRef.current) {
      setDocScope(indexedDocs.length > 0 ? 'all' : 'general');
    } else if (indexedDocs.length === 0 && docScope !== 'general') {
      setDocScope('general');
    }
  }, [indexedDocs, docScope]);

  useEffect(() => {
    if (!asking) {
      setProcessingPhase('JARVIS IS ANALYSING YOUR REQUEST...');
      return;
    }
    setProcessingPhase('JARVIS IS ANALYSING YOUR REQUEST...');
    const timer = window.setTimeout(() => {
      setProcessingPhase('GENERATING RESPONSE...');
    }, 900);
    return () => window.clearTimeout(timer);
  }, [asking]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [localMessages.length, asking]);

  const selectGeneralMode = () => {
    userTouchedScopeRef.current = true;
    setDocScope('general');
    setSelectedDocIds([]);
    setError(null);
  };

  const selectAllDocsMode = () => {
    if (indexedDocs.length === 0) return;
    userTouchedScopeRef.current = true;
    setDocScope('all');
    setSelectedDocIds([]);
    setError(null);
  };

  const toggleDoc = (docId: string) => {
    userTouchedScopeRef.current = true;
    setError(null);
    setSelectedDocIds((prev) => {
      const next = prev.includes(docId) ? prev.filter((id) => id !== docId) : [...prev, docId];
      if (next.length > 0) {
        setDocScope('selected');
      } else {
        setDocScope(indexedDocs.length > 0 ? 'all' : 'general');
      }
      return next;
    });
  };

  const handleCopy = async (id: string, text: string) => {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1600);
    }
  };

  const handleClear = async () => {
    if (!user || localMessages.length === 0) return;
    setError(null);
    try {
      await api.deleteChatConversation('all').catch(() => {});
      if (user.emailVerified) {
        await clearChatHistory(localMessages.filter((m) => !m.failed));
      }
      setLocalMessages([]);
      setSelectedCitationMsgId(null);
      setConversationId(makeConversationId(user.uid));
      await onMessagesChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to clear conversation.');
    }
  };

  const runAsk = async (
    rawPrompt: string,
    options?: {
      clearComposerOnSuccess?: boolean;
      removeMessageIds?: string[];
      reuseUserBubble?: boolean;
    },
  ) => {
    const trimmed = rawPrompt.trim();
    if (!user || asking) return;
    if (!trimmed) {
      setError('Please enter a question before asking JARVIS.');
      inputRef.current?.focus();
      return;
    }

    setError(null);
    setAsking(true);

    const effectiveScope: 'none' | 'selected' | 'all' =
      docScope === 'general' || indexedDocs.length === 0
        ? 'none'
        : docScope === 'selected' && selectedDocIds.length > 0
          ? 'selected'
          : 'all';

    const requestDocIds = effectiveScope === 'selected' ? selectedDocIds : undefined;

    const cleanHistory = localMessages
      .filter((m) => !m.failed)
      .slice(-8)
      .map((m) => ({
        role: m.role,
        content: m.content.slice(0, 1200),
      }));

    const tempUserId = `tmp_u_${Date.now()}`;
    const tempUserMsg: ChatMessage = {
      messageId: tempUserId,
      conversationId,
      userId: user.uid,
      role: 'user',
      content: trimmed,
      documentIds: requestDocIds ?? [],
      citations: [],
      foundInDocuments: effectiveScope !== 'none',
      createdAt: new Date().toISOString(),
    };

    setLocalMessages((prev) => {
      const filtered = options?.removeMessageIds?.length
        ? prev.filter((m) => !options.removeMessageIds!.includes(m.messageId))
        : prev;
      return options?.reuseUserBubble ? filtered : [...filtered, tempUserMsg];
    });

    try {
      const res = await api.askQuestion({
        question: trimmed,
        documentIds: requestDocIds,
        documentScope: effectiveScope,
        mode,
        conversationId,
        history: cleanHistory,
      });

      if (options?.clearComposerOnSuccess !== false) {
        setQuestion('');
      }

      const activeConvId = res.conversationId || conversationId;
      setConversationId(activeConvId);

      const resolvedAnswerMode: 'document' | 'general' =
        res.answerMode ?? (effectiveScope === 'none' ? 'general' : 'document');
      const savedDocIds = resolvedAnswerMode === 'general' ? [] : requestDocIds ?? [];

      const newAssistantId = `tmp_a_${Date.now()}`;
      const assistantMsg: ChatMessage = {
        messageId: newAssistantId,
        conversationId: activeConvId,
        userId: user.uid,
        role: 'assistant',
        content: res.answer,
        documentIds: savedDocIds,
        citations: res.citations ?? [],
        foundInDocuments: res.foundInDocuments,
        answerMode: resolvedAnswerMode,
        createdAt: new Date().toISOString(),
      };
      setLocalMessages((prev) => [...prev, assistantMsg]);
      setSelectedCitationMsgId(newAssistantId);

      if (user.emailVerified) {
        try {
          await saveChatMessage({
            conversationId: activeConvId,
            userId: user.uid,
            role: 'user',
            content: trimmed,
            documentIds: savedDocIds,
            citations: [],
            foundInDocuments: resolvedAnswerMode !== 'general',
          });
          await saveChatMessage({
            conversationId: activeConvId,
            userId: user.uid,
            role: 'assistant',
            content: res.answer,
            documentIds: savedDocIds,
            citations: res.citations ?? [],
            foundInDocuments: res.foundInDocuments,
          });
        } catch (fsErr) {
          console.warn('Chat saved on server; Firestore sync warning:', fsErr);
        }
      }
      await onMessagesChanged();
    } catch (err) {
      const detail =
        err instanceof Error ? err.message : 'Unable to connect to the JARVIS AI backend.';
      setError(`JARVIS COULD NOT PROCESS YOUR REQUEST. PLEASE TRY AGAIN. (${detail})`);

      const failedAssistantMsg: ChatMessage = {
        messageId: `err_a_${Date.now()}`,
        conversationId,
        userId: user.uid,
        role: 'assistant',
        content: 'JARVIS COULD NOT PROCESS YOUR REQUEST. PLEASE TRY AGAIN.',
        documentIds: [],
        citations: [],
        foundInDocuments: false,
        failed: true,
        errorMessage: detail,
        retryQuestion: trimmed,
        createdAt: new Date().toISOString(),
      };
      setLocalMessages((prev) => [...prev, failedAssistantMsg]);
    } finally {
      setAsking(false);
    }
  };

  // Auto-run pendingQuestion sent from Dashboard Ask JARVIS bar (works with or without documents)
  useEffect(() => {
    if (!pendingQuestion) {
      lastConsumedRef.current = null;
      return;
    }
    if (asking) return;
    if (lastConsumedRef.current === pendingQuestion) return;
    lastConsumedRef.current = pendingQuestion;
    const toAsk = pendingQuestion;
    onPendingQuestionConsumed?.();
    void runAsk(toAsk, { clearComposerOnSuccess: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingQuestion, asking]);

  const handleAsk = async (e?: FormEvent, suggested?: string) => {
    if (e) e.preventDefault();
    const targetPrompt = suggested ?? question;
    await runAsk(targetPrompt, { clearComposerOnSuccess: suggested === undefined });
  };

  const handleRetryFailed = async (failedMsgId: string, retryText: string) => {
    if (asking || !retryText.trim()) return;
    await runAsk(retryText, {
      clearComposerOnSuccess: false,
      removeMessageIds: [failedMsgId],
      reuseUserBubble: true,
    });
  };

  const handleRegenerate = async () => {
    const lastUserMsg = [...localMessages].reverse().find((m) => m.role === 'user');
    if (!lastUserMsg || asking) return;
    await runAsk(lastUserMsg.content, { clearComposerOnSuccess: false });
  };

  const lastAssistantMsg = useMemo(() => {
    if (selectedCitationMsgId) {
      const found = localMessages.find(
        (m) => m.messageId === selectedCitationMsgId && m.role === 'assistant' && !m.failed,
      );
      if (found) return found;
    }
    return [...localMessages].reverse().find((m) => m.role === 'assistant' && !m.failed) ?? null;
  }, [localMessages, selectedCitationMsgId]);

  const activeCitations: Citation[] = lastAssistantMsg?.citations ?? [];
  const pastQuestions = useMemo(
    () => localMessages.filter((m) => m.role === 'user').slice(-10).reverse(),
    [localMessages],
  );

  const coreState: JarvisCoreState = error
    ? 'error'
    : asking
      ? 'processing'
      : 'idle';

  const quickPrompts =
    docScope === 'general' || indexedDocs.length === 0
      ? [
          'Explain the core principles of thermodynamics in simple terms.',
          'Compare supervised vs unsupervised machine learning with examples.',
          'Create a structured revision plan for a university exam.',
        ]
      : isAssistant
        ? [
            'Summarize the core concepts across my study documents.',
            'Generate a quick study briefing for my upcoming exam.',
            'Explain the most complex topic in simple terms.',
          ]
        : [
            'What are the most important definitions in this document?',
            'Explain the main process or algorithm step by step.',
            'List key formulas, facts, or theorems with page numbers.',
          ];

  const scopeLabel =
    docScope === 'general' || indexedDocs.length === 0
      ? 'General Academic Intelligence'
      : docScope === 'all'
        ? `All ${indexedDocs.length} indexed doc${indexedDocs.length === 1 ? '' : 's'}`
        : `${selectedDocIds.length} document${selectedDocIds.length === 1 ? '' : 's'} selected`;

  return (
    <div className="flex min-h-[calc(100vh-11rem)] flex-col gap-4 lg:h-[calc(100vh-8.25rem)]">
      {/* Top Knowledge Scope Bar */}
      <HudPanel className="flex flex-col justify-between gap-3 p-3.5 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1">
          <div className="mb-1.5 flex flex-wrap items-center gap-2">
            <span className="font-mono text-[10px] font-semibold tracking-[0.18em] text-[#00E5FF] uppercase">
              {isAssistant ? 'JARVIS Knowledge Scope' : 'Source Retrieval Scope'}
            </span>
            <span className="font-mono text-[10px] text-[#8BA8B8]">{scopeLabel}</span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={selectGeneralMode}
              className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 font-mono text-[11px] uppercase transition-colors ${
                docScope === 'general'
                  ? 'border-[#00E5FF]/60 bg-[#00E5FF]/18 text-[#EAFBFF]'
                  : 'border-[#00E5FF]/15 bg-[#02070D]/60 text-[#8BA8B8] hover:text-[#9CEFFF]'
              }`}
            >
              <Globe className="h-3 w-3" />
              General AI
            </button>

            {indexedDocs.length > 0 && (
              <button
                type="button"
                onClick={selectAllDocsMode}
                className={`rounded-md border px-2.5 py-1 font-mono text-[11px] uppercase transition-colors ${
                  docScope === 'all'
                    ? 'border-[#00E5FF]/60 bg-[#00E5FF]/18 text-[#EAFBFF]'
                    : 'border-[#00E5FF]/15 bg-[#02070D]/60 text-[#8BA8B8] hover:text-[#9CEFFF]'
                }`}
              >
                All Indexed
              </button>
            )}

            {indexedDocs.map((doc) => {
              const active = docScope === 'selected' && selectedDocIds.includes(doc.documentId);
              return (
                <button
                  key={doc.documentId}
                  type="button"
                  onClick={() => toggleDoc(doc.documentId)}
                  title={doc.fileName}
                  className={`max-w-[200px] truncate rounded-md border px-2.5 py-1 font-mono text-[11px] transition-colors ${
                    active
                      ? 'border-[#00E5FF]/60 bg-[#00E5FF]/18 text-[#EAFBFF]'
                      : 'border-[#00E5FF]/15 bg-[#02070D]/60 text-[#8BA8B8] hover:text-[#9CEFFF]'
                  }`}
                >
                  {doc.fileName}
                </button>
              );
            })}

            {nonReadyDocs.map((doc) => (
              <button
                key={doc.documentId}
                type="button"
                onClick={() => onNavigate('documents')}
                className="max-w-[200px] truncate rounded-md border border-dashed border-[#FFC857]/45 bg-[#FFC857]/8 px-2.5 py-1 font-mono text-[11px] text-[#FFC857]"
              >
                {doc.fileName} (needs index)
              </button>
            ))}

            {documents.length === 0 && (
              <button
                type="button"
                onClick={() => onNavigate('documents')}
                className="rounded-md border border-[#00E5FF]/20 bg-[#02070D]/50 px-2.5 py-1 font-mono text-[11px] text-[#00E5FF] hover:border-[#00E5FF]/50"
              >
                + Upload Docs for Citations
              </button>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2 self-start sm:self-center">
          {isAssistant && pastQuestions.length > 0 && (
            <button
              type="button"
              onClick={() => setShowHistory((s) => !s)}
              className="hud-btn-secondary inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-mono text-[11px] uppercase"
            >
              <History className="h-3.5 w-3.5" />
              History
            </button>
          )}
          {localMessages.length > 0 && (
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#FF5263]/30 bg-[#FF5263]/8 px-3 py-1.5 font-mono text-[11px] text-[#FF5263] uppercase hover:bg-[#FF5263]/16"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear
            </button>
          )}
        </div>
      </HudPanel>

      {/* Main Split Grid */}
      <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-12">
        {/* Conversation Viewport */}
        <HudPanel
          glow={isAssistant}
          className={`flex min-h-0 flex-col overflow-hidden ${
            isAssistant && !showHistory ? 'lg:col-span-12' : 'lg:col-span-8'
          }`}
        >
          {/* Compact Live Core Status Strip during active Assistant session */}
          {isAssistant && localMessages.length > 0 && (
            <div className="flex items-center justify-between border-b border-[#00E5FF]/14 bg-[#02070D]/55 px-4 py-2">
              <div className="flex items-center gap-3">
                <JarvisCore state={coreState} size="xs" />
                <div>
                  <p className="font-mono text-[10px] font-semibold tracking-[0.18em] text-[#00E5FF] uppercase">
                    {asking
                      ? processingPhase
                      : error
                        ? 'SYSTEM ALERT · RETRY AVAILABLE'
                        : 'JARVIS AI CORE · ONLINE'}
                  </p>
                  <p className="font-mono text-[10px] text-[#8BA8B8]">Scope: {scopeLabel}</p>
                </div>
              </div>
              <span className="hidden font-mono text-[10px] text-[#9CEFFF] sm:inline">
                {localMessages.filter((m) => m.role === 'user').length} queries logged
              </span>
            </div>
          )}

          <div className="flex-1 overflow-y-auto p-4 sm:p-6">
            {localMessages.length === 0 && !asking ? (
              <div className="flex h-full flex-col items-center justify-center py-6 text-center">
                {isAssistant ? (
                  <>
                    <JarvisCore state={coreState} size="lg" showTelemetry label="JARVIS AI CORE" />
                    <p className="mt-5 max-w-xl font-mono text-xs tracking-[0.16em] text-[#9CEFFF] uppercase sm:text-sm">
                      JARVIS ONLINE. KNOWLEDGE SYSTEM INITIALIZED. HOW MAY I ASSIST YOUR LEARNING TODAY?
                    </p>
                  </>
                ) : (
                  <>
                    <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[#00E5FF]/35 bg-[#00E5FF]/10 text-[#00E5FF] shadow-[0_0_24px_rgba(0,229,255,0.18)]">
                      <Cpu className="h-7 w-7" />
                    </div>
                    <h3 className="mt-4 font-display text-xl font-bold text-[#EAFBFF]">
                      {indexedDocs.length > 0 && docScope !== 'general'
                        ? 'Smart Q&A Retrieval Console'
                        : 'JARVIS Academic Q&A Console'}
                    </h3>
                    <p className="mt-1.5 max-w-md text-sm text-[#8BA8B8]">
                      {indexedDocs.length > 0 && docScope !== 'general'
                        ? 'Answers are retrieved strictly from your indexed documents with verified page/slide citations displayed in the Source Analysis panel.'
                        : 'Ask any university-level academic question directly, or upload documents to activate verified page-by-page citations.'}
                    </p>
                  </>
                )}

                <div className="mt-6 flex max-w-2xl flex-wrap justify-center gap-2">
                  {quickPrompts.map((p) => (
                    <button
                      key={p}
                      type="button"
                      disabled={asking}
                      onClick={() => void handleAsk(undefined, p)}
                      className="hud-btn-secondary inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium disabled:opacity-50"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-[#00E5FF]" />
                      {p}
                    </button>
                  ))}
                </div>

                {indexedDocs.length === 0 && (
                  <button
                    type="button"
                    onClick={() => onNavigate('documents')}
                    className="hud-btn-secondary mt-4 rounded-lg px-4 py-2 font-mono text-[11px] tracking-wider uppercase"
                  >
                    Upload Study Documents for Citations
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-5">
                {localMessages.map((msg, msgIdx) => {
                  const isLastAssistant =
                    msg.role === 'assistant' && !msg.failed && msgIdx === localMessages.length - 1;
                  const isGeneralMsg =
                    msg.answerMode === 'general' ||
                    (!msg.failed && !msg.foundInDocuments && msg.documentIds.length === 0);

                  return (
                    <div
                      key={msg.messageId}
                      className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        onClick={() => {
                          if (msg.role === 'assistant' && !msg.failed) {
                            setSelectedCitationMsgId(msg.messageId);
                          }
                        }}
                        className={`max-w-[90%] rounded-2xl px-4 py-3.5 sm:max-w-[82%] ${
                          msg.role === 'user'
                            ? 'border border-[#00E5FF]/50 bg-gradient-to-br from-[#00E5FF]/22 to-[#168BFF]/22 text-[#EAFBFF] shadow-[0_0_18px_rgba(0,229,255,0.12)]'
                            : msg.failed
                              ? 'border border-[#FF5263]/50 bg-[#1B0912]/90 text-[#EAFBFF] shadow-[0_0_18px_rgba(255,82,99,0.14)]'
                              : `cursor-pointer border bg-[#061321]/90 text-[#EAFBFF] transition-colors ${
                                  lastAssistantMsg?.messageId === msg.messageId
                                    ? 'border-[#00E5FF]/45 shadow-[0_0_18px_rgba(0,229,255,0.08)]'
                                    : 'border-[#00E5FF]/18 hover:border-[#00E5FF]/35'
                                }`
                        }`}
                      >
                        {msg.role === 'user' ? (
                          <div>
                            <div className="mb-1 flex items-center justify-between gap-3">
                              <p className="font-mono text-[9px] tracking-[0.18em] text-[#9CEFFF] uppercase">
                                Operator Query
                              </p>
                              {msg.createdAt && (
                                <span className="font-mono text-[9px] text-[#8BA8B8]">
                                  {formatDateTime(msg.createdAt)}
                                </span>
                              )}
                            </div>
                            <p className="whitespace-pre-wrap text-sm leading-relaxed">
                              {msg.content}
                            </p>
                          </div>
                        ) : msg.failed ? (
                          <div>
                            <div className="mb-2 flex items-center gap-2 font-mono text-[10px] tracking-[0.16em] text-[#FF5263] uppercase">
                              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                              Transmission Failed
                            </div>
                            <p className="font-mono text-xs font-semibold text-[#FFD0D6]">
                              {msg.content}
                            </p>
                            {msg.errorMessage && (
                              <p className="mt-1.5 text-xs text-[#FFB3BC]">{msg.errorMessage}</p>
                            )}
                            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#FF5263]/20 pt-2.5">
                              <span className="font-mono text-[10px] text-[#8BA8B8]">
                                {formatDateTime(msg.createdAt)}
                              </span>
                              {msg.retryQuestion && (
                                <button
                                  type="button"
                                  disabled={asking}
                                  onClick={() =>
                                    void handleRetryFailed(msg.messageId, msg.retryQuestion!)
                                  }
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#00E5FF]/45 bg-[#00E5FF]/15 px-3 py-1 font-mono text-[11px] font-semibold text-[#EAFBFF] uppercase transition-colors hover:bg-[#00E5FF]/25 disabled:opacity-50"
                                >
                                  <RotateCw className="h-3 w-3 text-[#00E5FF]" />
                                  Retry
                                </button>
                              )}
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] tracking-[0.18em] text-[#00E5FF] uppercase">
                              <span className="inline-flex items-center gap-2">
                                <span className="h-1.5 w-1.5 rounded-full bg-[#00E5FF] shadow-[0_0_6px_#00E5FF]" />
                                JARVIS Response
                              </span>
                              {isGeneralMsg && (
                                <span className="rounded border border-[#00E5FF]/30 bg-[#00E5FF]/10 px-1.5 py-0.5 text-[9px] text-[#9CEFFF]">
                                  General AI
                                </span>
                              )}
                            </div>

                            {!msg.foundInDocuments && !isGeneralMsg && (
                              <div className="mb-2.5 flex items-center gap-1.5 rounded-md border border-[#FFC857]/35 bg-[#FFC857]/8 px-2.5 py-1.5 text-xs text-[#FFC857]">
                                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                                <span>Not found in selected documents</span>
                              </div>
                            )}

                            <div className="prose prose-sm prose-hud max-w-none prose-p:leading-relaxed">
                              <ReactMarkdown remarkPlugins={[remarkGfm]}>
                                {msg.content}
                              </ReactMarkdown>
                            </div>

                            {/* Inline Citation Pills */}
                            {msg.citations && msg.citations.length > 0 && (
                              <div className="mt-4 border-t border-[#00E5FF]/14 pt-3">
                                <p className="mb-2 font-mono text-[10px] font-semibold tracking-[0.16em] text-[#9CEFFF] uppercase">
                                  Verified Sources ({msg.citations.length})
                                </p>
                                <div className="space-y-1.5">
                                  {msg.citations.slice(0, isAssistant ? 3 : 6).map((cite, idx) => (
                                    <div
                                      key={`${cite.documentId}-${cite.pageNumber}-${idx}`}
                                      className="flex items-start gap-2 rounded-lg border border-[#00E5FF]/15 bg-[#02070D]/60 p-2 text-xs"
                                    >
                                      <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#00E5FF]" />
                                      <div className="min-w-0">
                                        <p className="font-mono text-[11px] font-medium text-[#EAFBFF]">
                                          {cite.fileName} · {cite.unitLabel === 'slide' ? 'Slide' : 'Page'}{' '}
                                          {cite.pageNumber}
                                        </p>
                                        {cite.snippet && (
                                          <p className="mt-0.5 line-clamp-2 text-[11px] text-[#8BA8B8]">
                                            &ldquo;{cite.snippet}&rdquo;
                                          </p>
                                        )}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}

                            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#00E5FF]/10 pt-2 font-mono text-[10px] text-[#8BA8B8]">
                              <span>{formatDateTime(msg.createdAt)}</span>
                              <div className="flex items-center gap-3">
                                {isLastAssistant && (
                                  <button
                                    type="button"
                                    disabled={asking}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      void handleRegenerate();
                                    }}
                                    className="inline-flex items-center gap-1 text-[#9CEFFF] hover:text-[#00E5FF] disabled:opacity-50"
                                  >
                                    <RotateCw className="h-3 w-3" /> Retry / Regenerate
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleCopy(msg.messageId, msg.content);
                                  }}
                                  className="inline-flex items-center gap-1 text-[#9CEFFF] hover:text-[#00E5FF]"
                                >
                                  {copiedId === msg.messageId ? (
                                    <>
                                      <Check className="h-3 w-3 text-[#00F5B0]" /> Copied
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="h-3 w-3" /> Copy
                                    </>
                                  )}
                                </button>
                              </div>
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}

                {asking && (
                  <div className="flex items-center gap-3">
                    <JarvisCore state="processing" size="xs" />
                    <div className="rounded-2xl border border-[#00E5FF]/35 bg-[#061321]/95 px-4 py-3 shadow-[0_0_20px_rgba(0,229,255,0.12)]">
                      <TypingIndicator label={processingPhase} />
                    </div>
                  </div>
                )}
                <div ref={endRef} />
              </div>
            )}
          </div>

          {/* Input Composer */}
          <form onSubmit={handleAsk} className="border-t border-[#00E5FF]/15 bg-[#02070D]/60 p-3">
            {error && (
              <p className="mb-2 flex items-center gap-2 rounded-lg border border-[#FF5263]/40 bg-[#FF5263]/10 px-3 py-2 text-xs text-[#FF5263]">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>{error}</span>
              </p>
            )}
            <div className="flex items-end gap-2 rounded-xl border border-[#00E5FF]/28 bg-[#061321]/90 p-1.5 focus-within:border-[#00E5FF] focus-within:shadow-[0_0_16px_rgba(0,229,255,0.18)]">
              <textarea
                ref={inputRef}
                rows={1}
                value={question}
                readOnly={asking}
                onChange={(e) => {
                  setQuestion(e.target.value);
                  if (error) setError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleAsk();
                  }
                }}
                placeholder={
                  docScope === 'general' || indexedDocs.length === 0
                    ? 'Ask JARVIS any academic question (or press Shift+Enter for new line)...'
                    : isAssistant
                      ? 'Ask JARVIS about your documents or any study topic...'
                      : 'Ask a citation-backed question about your documents...'
                }
                className="max-h-32 flex-1 resize-none bg-transparent px-2.5 py-2 text-sm text-[#EAFBFF] placeholder-[#6B8899] outline-none"
              />
              <button
                type="submit"
                disabled={asking}
                aria-label="Ask JARVIS"
                className="hud-btn-primary inline-flex h-10 shrink-0 items-center gap-2 rounded-lg px-4 text-xs tracking-wider uppercase shadow-[0_0_18px_rgba(0,229,255,0.3)] disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                <span>{asking ? 'Processing...' : 'Ask JARVIS'}</span>
              </button>
            </div>
          </form>
        </HudPanel>

        {/* Right Side Panel: SOURCE ANALYSIS (Q&A mode) or History (Assistant mode) */}
        {(!isAssistant || showHistory) && (
          <HudPanel corners className="flex flex-col overflow-hidden p-4 lg:col-span-4">
            {isAssistant ? (
              <>
                <div className="border-b border-[#00E5FF]/15 pb-3">
                  <p className="font-mono text-[10px] tracking-[0.18em] text-[#00E5FF] uppercase">
                    Query Log
                  </p>
                  <h3 className="mt-0.5 font-display text-base font-bold text-[#EAFBFF]">
                    Conversation History
                  </h3>
                </div>
                <div className="mt-3 flex-1 space-y-2 overflow-y-auto">
                  {pastQuestions.length === 0 ? (
                    <p className="py-6 text-center text-xs text-[#8BA8B8]">No prior queries logged.</p>
                  ) : (
                    pastQuestions.map((m) => (
                      <button
                        key={m.messageId}
                        type="button"
                        disabled={asking}
                        onClick={() => void runAsk(m.content, { clearComposerOnSuccess: false })}
                        className="w-full rounded-lg border border-[#00E5FF]/15 bg-[#02070D]/55 p-3 text-left transition-colors hover:border-[#00E5FF]/40 disabled:opacity-50"
                      >
                        <p className="line-clamp-2 text-xs font-medium text-[#EAFBFF]">
                          {m.content}
                        </p>
                        <p className="mt-1 font-mono text-[10px] text-[#8BA8B8]">
                          {formatDateTime(m.createdAt)}
                        </p>
                      </button>
                    ))
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="border-b border-[#00E5FF]/15 pb-3">
                  <p className="font-mono text-[10px] tracking-[0.18em] text-[#00E5FF] uppercase">
                    RAG Verification
                  </p>
                  <h3 className="mt-0.5 font-display text-base font-bold text-[#EAFBFF]">
                    SOURCE ANALYSIS
                  </h3>
                </div>

                <div className="mt-3 flex-1 space-y-3 overflow-y-auto">
                  {activeCitations.length > 0 ? (
                    <>
                      <p className="font-mono text-[10px] tracking-[0.14em] text-[#00F5B0] uppercase">
                        {activeCitations.length} verified chunk{activeCitations.length === 1 ? '' : 's'} matched
                      </p>
                      {activeCitations.map((cite, idx) => (
                        <div
                          key={`${cite.documentId}-${cite.pageNumber}-${idx}`}
                          className="rounded-lg border border-[#00E5FF]/22 bg-[#02070D]/65 p-3"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="truncate font-display text-xs font-bold text-[#EAFBFF]">
                              {cite.fileName}
                            </span>
                            <span className="shrink-0 rounded border border-[#00E5FF]/35 bg-[#00E5FF]/10 px-1.5 py-0.5 font-mono text-[10px] text-[#00E5FF]">
                              {cite.unitLabel === 'slide' ? 'SL' : 'P'}.{cite.pageNumber}
                            </span>
                          </div>
                          {cite.snippet && (
                            <p className="mt-2 text-[11px] leading-relaxed text-[#8BA8B8]">
                              &ldquo;{cite.snippet}&rdquo;
                            </p>
                          )}
                        </div>
                      ))}
                    </>
                  ) : (
                    <div className="flex h-full flex-col items-center justify-center py-8 text-center">
                      <FileText className="h-8 w-8 text-[#00E5FF]/45" />
                      <p className="mt-3 text-xs font-medium text-[#EAFBFF]">
                        No source citations active
                      </p>
                      <p className="mt-1 text-[11px] text-[#8BA8B8]">
                        {docScope === 'general' || indexedDocs.length === 0
                          ? 'General AI mode answers directly without document citations. Select an indexed document above to see exact page references.'
                          : 'Ask a question or click any assistant response to inspect exact documents, pages, and retrieved snippets.'}
                      </p>
                    </div>
                  )}

                  {localMessages.length > 0 && (
                    <div className="border-t border-[#00E5FF]/15 pt-3">
                      <p className="mb-2 font-mono text-[10px] tracking-[0.14em] text-[#9CEFFF] uppercase">
                        Follow-up Suggestions
                      </p>
                      <div className="space-y-1.5">
                        {[
                          'Give me an exam-style example of this.',
                          'Summarize this in 5 bullet points.',
                          'What common mistakes should I avoid?',
                        ].map((s) => (
                          <button
                            key={s}
                            type="button"
                            disabled={asking}
                            onClick={() => void runAsk(s, { clearComposerOnSuccess: false })}
                            className="block w-full rounded-md border border-[#00E5FF]/15 bg-[#02070D]/45 px-2.5 py-1.5 text-left text-[11px] text-[#9CEFFF] hover:border-[#00E5FF]/40 disabled:opacity-50"
                          >
                            {s}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </HudPanel>
        )}
      </div>
    </div>
  );
}
