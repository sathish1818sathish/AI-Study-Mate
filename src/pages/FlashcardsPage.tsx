import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Layers,
  Loader2,
  Pencil,
  Repeat,
  RotateCw,
  Shuffle,
  Star,
  Trash2,
  Trophy,
  X,
} from 'lucide-react';
import { api } from '../services/api';
import {
  deleteFlashcard,
  deleteFlashcardSetWithCards,
  renameFlashcardSet,
  saveFlashcardsBatch,
  saveFlashcardSet,
  touchFlashcardSet,
  updateFlashcardFlags,
} from '../services/firestoreService';
import { useAuth } from '../context/AuthContext';
import { CircularGauge, HudPanel, HudSectionHeader } from '../components/HudPrimitives';
import type {
  Difficulty,
  Flashcard,
  FlashcardSet,
  PageRoute,
  ReviewRating,
  StudyDocument,
} from '../types';

type CardFilter = 'all' | 'review' | 'learned' | 'difficult' | 'favorites';

interface FlashcardsPageProps {
  documents: StudyDocument[];
  flashcardSets: FlashcardSet[];
  flashcards: Flashcard[];
  preselectedDocId: string | null;
  onFlashcardsChanged: () => Promise<void>;
  onNavigate: (page: PageRoute) => void;
}

const CARD_COUNTS = [5, 10, 15, 20] as const;

const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  beginner: 'Easy',
  intermediate: 'Medium',
  advanced: 'Hard',
};

export function FlashcardsPage({
  documents,
  flashcardSets,
  flashcards,
  preselectedDocId,
  onFlashcardsChanged,
  onNavigate,
}: FlashcardsPageProps) {
  const { user } = useAuth();
  const indexedDocs = useMemo(
    () => documents.filter((d) => d.status === 'ready' && d.serverIndexed !== false),
    [documents],
  );
  const unindexedDocs = useMemo(
    () => documents.filter((d) => d.status !== 'ready' || d.serverIndexed === false),
    [documents],
  );

  const [documentId, setDocumentId] = useState(
    preselectedDocId || (indexedDocs.length > 1 ? 'all' : indexedDocs[0]?.documentId || ''),
  );
  const [topic, setTopic] = useState('');
  const [cardCount, setCardCount] = useState<number>(10);
  const [difficulty, setDifficulty] = useState<Difficulty>('intermediate');
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [sets, setSets] = useState<FlashcardSet[]>(flashcardSets);
  const [cards, setCards] = useState<Flashcard[]>(flashcards);
  const [activeSetId, setActiveSetId] = useState<string | null>(null);
  const [filter, setFilter] = useState<CardFilter>('all');
  const [activeIdx, setActiveIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);

  const [renamingSetId, setRenamingSetId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [sm2Notice, setSm2Notice] = useState<string | null>(null);
  const [sm2Submitting, setSm2Submitting] = useState(false);

  useEffect(() => {
    setSets(flashcardSets);
  }, [flashcardSets]);

  useEffect(() => {
    setCards(flashcards);
  }, [flashcards]);

  useEffect(() => {
    if (preselectedDocId && indexedDocs.some((d) => d.documentId === preselectedDocId)) {
      setDocumentId(preselectedDocId);
    } else if (
      !documentId ||
      (documentId !== 'all' && !indexedDocs.some((d) => d.documentId === documentId))
    ) {
      setDocumentId(indexedDocs.length > 1 ? 'all' : indexedDocs[0]?.documentId || '');
    }
  }, [preselectedDocId, indexedDocs, documentId]);

  const scopedCards = useMemo(() => {
    if (!activeSetId) return cards;
    return cards.filter((c) => c.setId === activeSetId);
  }, [cards, activeSetId]);

  const filteredCards = useMemo(() => {
    if (filter === 'review') return scopedCards.filter((c) => !c.isLearned);
    if (filter === 'learned') return scopedCards.filter((c) => c.isLearned);
    if (filter === 'difficult') return scopedCards.filter((c) => Boolean(c.isDifficult));
    if (filter === 'favorites') return scopedCards.filter((c) => c.isFavorite);
    return scopedCards;
  }, [scopedCards, filter]);

  const currentCard = filteredCards[activeIdx] ?? null;

  useEffect(() => {
    if (activeIdx >= filteredCards.length) {
      setActiveIdx(0);
      setFlipped(false);
    }
  }, [filteredCards.length, activeIdx]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        !currentCard ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.key === ' ') {
        e.preventDefault();
        setFlipped((f) => !f);
      } else if (e.key === 'ArrowRight') {
        setFlipped(false);
        setActiveIdx((i) => Math.min(filteredCards.length - 1, i + 1));
      } else if (e.key === 'ArrowLeft') {
        setFlipped(false);
        setActiveIdx((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [currentCard, filteredCards.length]);

  const totalCount = cards.length;
  const learnedCount = cards.filter((c) => c.isLearned).length;
  const difficultCount = cards.filter((c) => Boolean(c.isDifficult)).length;
  const favoritesCount = cards.filter((c) => c.isFavorite).length;
  const completionPct = totalCount > 0 ? Math.round((learnedCount / totalCount) * 100) : 0;

  const scopedLearned = scopedCards.filter((c) => c.isLearned).length;
  const allScopedCompleted = scopedCards.length > 0 && scopedLearned === scopedCards.length;

  const handleGenerate = async (e: FormEvent) => {
    e.preventDefault();
    if (!documentId || !user) return;
    setError(null);
    setGenerating(true);
    try {
      const res = await api.generateFlashcards({
        documentId,
        topic: topic.trim() || undefined,
        cardCount,
        difficulty,
      });

      const nowIso = new Date().toISOString();
      const createdSet: FlashcardSet = {
        ...res.set,
        userId: user.uid,
        createdAt: res.set.createdAt || nowIso,
        updatedAt: res.set.updatedAt || nowIso,
      };
      const createdCards: Flashcard[] = res.cards.map((c) => ({
        ...c,
        setId: createdSet.setId,
        userId: user.uid,
        documentId: res.documentId,
        documentName: c.documentName || res.documentName,
        difficulty: c.difficulty || res.difficulty,
        isLearned: false,
        isDifficult: false,
        isFavorite: false,
        createdAt: nowIso,
        updatedAt: nowIso,
      }));

      setSets((prev) => [createdSet, ...prev]);
      setCards((prev) => [...createdCards, ...prev]);
      setActiveSetId(createdSet.setId);
      setFilter('all');
      setActiveIdx(0);
      setFlipped(false);
      setTopic('');

      if (user.emailVerified) {
        try {
          await saveFlashcardSet(createdSet);
          await saveFlashcardsBatch(createdCards);
        } catch (fsErr) {
          console.warn('Flashcard set saved on server; Firestore sync warning:', fsErr);
        }
      }
      await onFlashcardsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate flashcards.');
    } finally {
      setGenerating(false);
    }
  };

  const handleSelectSet = async (setId: string | null) => {
    setActiveSetId(setId);
    setFilter('all');
    setActiveIdx(0);
    setFlipped(false);
    if (setId) {
      const nowIso = new Date().toISOString();
      void api.updateFlashcardSet(setId, { lastStudiedAt: nowIso }).catch(() => {});
      if (user?.emailVerified) void touchFlashcardSet(setId).catch(() => {});
    }
  };

  const handleStartRename = (set: FlashcardSet) => {
    setRenamingSetId(set.setId);
    setRenameDraft(set.title);
  };

  const handleSaveRename = async (setId: string) => {
    const trimmed = renameDraft.trim();
    if (!trimmed) {
      setRenamingSetId(null);
      return;
    }
    setSets((prev) => prev.map((s) => (s.setId === setId ? { ...s, title: trimmed } : s)));
    setRenamingSetId(null);
    try {
      await api.updateFlashcardSet(setId, { title: trimmed }).catch(() => {});
      if (user?.emailVerified) await renameFlashcardSet(setId, trimmed);
      await onFlashcardsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to rename flashcard set.');
    }
  };

  const handleDeleteSet = async (setId: string) => {
    const cardsInSet = cards.filter((c) => c.setId === setId);
    setSets((prev) => prev.filter((s) => s.setId !== setId));
    setCards((prev) => prev.filter((c) => c.setId !== setId));
    if (activeSetId === setId) setActiveSetId(null);
    setFlipped(false);
    setActiveIdx(0);
    try {
      await api.deleteFlashcardSet(setId).catch(() => {});
      if (user?.emailVerified) await deleteFlashcardSetWithCards(setId, cardsInSet);
      await onFlashcardsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete flashcard set.');
    }
  };

  const handleShuffle = () => {
    setFlipped(false);
    setActiveIdx(0);
    setCards((prev) => {
      const copy = [...prev];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    });
  };

  const handleToggleLearned = async (card: Flashcard) => {
    const next = !card.isLearned;
    setCards((prev) =>
      prev.map((c) =>
        c.cardId === card.cardId
          ? { ...c, isLearned: next, isDifficult: next ? false : c.isDifficult }
          : c,
      ),
    );
    if (user?.emailVerified) {
      try {
        await updateFlashcardFlags(card.cardId, {
          isLearned: next,
          ...(next ? { isDifficult: false } : {}),
        });
        await onFlashcardsChanged();
      } catch (err) {
        console.warn('Could not sync learned flag:', err);
      }
    }
  };

  const handleToggleDifficult = async (card: Flashcard) => {
    const next = !card.isDifficult;
    setCards((prev) =>
      prev.map((c) =>
        c.cardId === card.cardId
          ? { ...c, isDifficult: next, isLearned: next ? false : c.isLearned }
          : c,
      ),
    );
    if (user?.emailVerified) {
      try {
        await updateFlashcardFlags(card.cardId, {
          isDifficult: next,
          ...(next ? { isLearned: false } : {}),
        });
        await onFlashcardsChanged();
      } catch (err) {
        console.warn('Could not sync difficult flag:', err);
      }
    }
  };

  const handleToggleFavorite = async (card: Flashcard) => {
    const next = !card.isFavorite;
    setCards((prev) =>
      prev.map((c) => (c.cardId === card.cardId ? { ...c, isFavorite: next } : c)),
    );
    if (user?.emailVerified) {
      try {
        await updateFlashcardFlags(card.cardId, { isFavorite: next });
        await onFlashcardsChanged();
      } catch (err) {
        console.warn('Could not sync favorite flag:', err);
      }
    }
  };

  const handleDeleteCard = async (cardId: string) => {
    setCards((prev) => prev.filter((c) => c.cardId !== cardId));
    setFlipped(false);
    if (user?.emailVerified) {
      try {
        await deleteFlashcard(cardId);
        await onFlashcardsChanged();
      } catch (err) {
        console.warn('Could not delete flashcard:', err);
      }
    }
  };

  const handleSm2Review = async (card: Flashcard, rating: ReviewRating) => {
    setSm2Submitting(true);
    setSm2Notice(null);
    try {
      const result = await api.reviewFlashcardCard({
        cardId: card.cardId,
        topic: card.topic,
        setId: card.setId,
        rating,
      });
      const markLearned = rating === 'good' || rating === 'easy';
      const markDifficult = rating === 'again';
      setCards((prev) =>
        prev.map((c) =>
          c.cardId === card.cardId
            ? {
                ...c,
                isLearned: markLearned ? true : markDifficult ? false : c.isLearned,
                isDifficult: markDifficult ? true : markLearned ? false : c.isDifficult,
              }
            : c,
        ),
      );
      if (user?.emailVerified) {
        void updateFlashcardFlags(card.cardId, {
          ...(markLearned ? { isLearned: true, isDifficult: false } : {}),
          ...(markDifficult ? { isLearned: false, isDifficult: true } : {}),
        }).catch(() => {});
      }
      setSm2Notice(
        `SM-2 scheduled next review in ${result.schedule.intervalDays}d (EF ${result.schedule.easeFactor.toFixed(2)}).`,
      );
      setFlipped(false);
      if (activeIdx < filteredCards.length - 1) {
        setActiveIdx((i) => i + 1);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save SM-2 review.');
    } finally {
      setSm2Submitting(false);
    }
  };

  const activeSet = sets.find((s) => s.setId === activeSetId) ?? null;

  return (
    <div className="space-y-6">
      <HudSectionHeader
        eyebrow="Neural Memory Reinforcement"
        title="Flashcard Studio"
        subtitle="Generate holographic 3D active-recall decks from your indexed documents, flip for explanations, and schedule SM-2 reviews."
        action={
          <button
            type="button"
            onClick={() => onNavigate('revision')}
            className="hud-btn-secondary inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold"
          >
            <Repeat className="h-3.5 w-3.5" />
            Revision Centre (SM-2)
          </button>
        }
      />

      {/* Dashboard KPIs */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <HudPanel hover className="p-4">
          <p className="font-mono text-[10px] tracking-[0.16em] text-[#8BA8B8] uppercase">Total</p>
          <p className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[#EAFBFF]">
            {totalCount}
          </p>
        </HudPanel>
        <HudPanel hover className="p-4">
          <p className="font-mono text-[10px] tracking-[0.16em] text-[#00F5B0] uppercase">
            Mastered
          </p>
          <p className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[#EAFBFF]">
            {learnedCount}
          </p>
        </HudPanel>
        <HudPanel hover className="p-4">
          <p className="font-mono text-[10px] tracking-[0.16em] text-[#FFC857] uppercase">
            Difficult
          </p>
          <p className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[#EAFBFF]">
            {difficultCount}
          </p>
        </HudPanel>
        <HudPanel hover className="p-4">
          <p className="font-mono text-[10px] tracking-[0.16em] text-[#9CEFFF] uppercase">
            Favourites
          </p>
          <p className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[#EAFBFF]">
            {favoritesCount}
          </p>
        </HudPanel>
        <HudPanel hover className="col-span-2 flex items-center justify-between gap-2 p-3.5 lg:col-span-1">
          <div>
            <p className="font-mono text-[10px] tracking-[0.16em] text-[#00E5FF] uppercase">
              Mastery
            </p>
            <p className="text-[11px] text-[#8BA8B8]">Recall Index</p>
          </div>
          <CircularGauge value={completionPct} size={56} strokeWidth={5} color="#00F5B0" />
        </HudPanel>
      </div>

      {unindexedDocs.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#FFC857]/35 bg-[#FFC857]/8 px-4 py-3 text-xs text-[#FFC857]">
          <span className="inline-flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {unindexedDocs.length} document{unindexedDocs.length === 1 ? '' : 's'} awaiting server indexing.
          </span>
          <button
            type="button"
            onClick={() => onNavigate('documents')}
            className="font-semibold underline"
          >
            Manage Documents
          </button>
        </div>
      )}

      {/* Generator Bar */}
      {indexedDocs.length > 0 ? (
        <HudPanel corners className="p-5">
          <form onSubmit={handleGenerate} className="space-y-4">
            <h3 className="font-display text-sm font-bold tracking-wide text-[#EAFBFF] uppercase">
              Generate Flashcard Deck
            </h3>
            <div className="grid gap-3 md:grid-cols-12 md:items-end">
              <div className="md:col-span-4">
                <label className="mb-1.5 block font-mono text-[10px] tracking-[0.14em] text-[#9CEFFF] uppercase">
                  Source Document
                </label>
                <select
                  value={documentId}
                  onChange={(e) => setDocumentId(e.target.value)}
                  className="hud-input w-full rounded-lg px-3 py-2 text-sm"
                >
                  <option value="all">All indexed documents ({indexedDocs.length})</option>
                  {indexedDocs.map((d) => (
                    <option key={d.documentId} value={d.documentId}>
                      {d.fileName}
                    </option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-3">
                <label className="mb-1.5 block font-mono text-[10px] tracking-[0.14em] text-[#9CEFFF] uppercase">
                  Topic (optional)
                </label>
                <input
                  type="text"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="e.g. Key Theorems"
                  className="hud-input w-full rounded-lg px-3.5 py-2 text-sm"
                />
              </div>
              <div className="md:col-span-2">
                <label className="mb-1.5 block font-mono text-[10px] tracking-[0.14em] text-[#9CEFFF] uppercase">
                  Difficulty
                </label>
                <select
                  value={difficulty}
                  onChange={(e) => setDifficulty(e.target.value as Difficulty)}
                  className="hud-input w-full rounded-lg px-3 py-2 text-sm"
                >
                  <option value="beginner">Easy</option>
                  <option value="intermediate">Medium</option>
                  <option value="advanced">Hard</option>
                </select>
              </div>
              <div className="md:col-span-1">
                <label className="mb-1.5 block font-mono text-[10px] tracking-[0.14em] text-[#9CEFFF] uppercase">
                  Cards
                </label>
                <select
                  value={cardCount}
                  onChange={(e) => setCardCount(Number(e.target.value))}
                  className="hud-input w-full rounded-lg px-2 py-2 text-sm"
                >
                  {CARD_COUNTS.map((cnt) => (
                    <option key={cnt} value={cnt}>
                      {cnt}
                    </option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-2">
                <button
                  type="submit"
                  disabled={generating}
                  className="hud-btn-primary flex w-full items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-xs tracking-wider uppercase disabled:opacity-55"
                >
                  {generating ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Layers className="h-4 w-4" />
                  )}
                  {generating ? 'Building...' : 'Generate'}
                </button>
              </div>
            </div>
            {error && (
              <p className="rounded-lg border border-[#FF5263]/40 bg-[#FF5263]/10 px-3 py-2 text-xs text-[#FF5263]">
                {error}
              </p>
            )}
          </form>
        </HudPanel>
      ) : (
        <HudPanel className="p-8 text-center">
          <Layers className="mx-auto h-9 w-9 text-[#00E5FF]/60" />
          <p className="mt-3 font-display text-base font-bold text-[#EAFBFF]">
            Upload and index documents to build flashcard decks
          </p>
          <button
            type="button"
            onClick={() => onNavigate('documents')}
            className="hud-btn-primary mt-5 rounded-lg px-5 py-2 text-xs tracking-wider uppercase"
          >
            Go to Documents
          </button>
        </HudPanel>
      )}

      {/* Sets Grid */}
      {sets.length > 0 && (
        <HudPanel className="p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="font-display text-sm font-bold tracking-wide text-[#EAFBFF] uppercase">
              Saved Decks ({sets.length})
            </h3>
            {activeSetId && (
              <button
                type="button"
                onClick={() => void handleSelectSet(null)}
                className="font-mono text-xs text-[#00E5FF] hover:underline"
              >
                Show All Cards
              </button>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {sets.map((s) => {
              const setCards = cards.filter((c) => c.setId === s.setId);
              const setLearned = setCards.filter((c) => c.isLearned).length;
              const setTotal = setCards.length || s.cardCount;
              const pct = setTotal > 0 ? Math.round((setLearned / setTotal) * 100) : 0;
              const isSelected = activeSetId === s.setId;
              const isEditing = renamingSetId === s.setId;

              return (
                <div
                  key={s.setId}
                  className={`rounded-xl border p-4 transition-all ${
                    isSelected
                      ? 'border-[#00E5FF]/70 bg-[#00E5FF]/10 shadow-[0_0_18px_rgba(0,229,255,0.16)]'
                      : 'border-[#00E5FF]/16 bg-[#02070D]/55 hover:border-[#00E5FF]/35'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    {isEditing ? (
                      <div className="flex flex-1 items-center gap-1">
                        <input
                          type="text"
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void handleSaveRename(s.setId);
                            if (e.key === 'Escape') setRenamingSetId(null);
                          }}
                          autoFocus
                          className="hud-input w-full rounded px-2 py-1 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => void handleSaveRename(s.setId)}
                          className="rounded p-1 text-[#00F5B0] hover:bg-[#00F5B0]/10"
                          aria-label="Save name"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setRenamingSetId(null)}
                          className="rounded p-1 text-[#8BA8B8] hover:text-[#EAFBFF]"
                          aria-label="Cancel rename"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleSelectSet(s.setId)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p className="truncate font-display text-sm font-bold text-[#EAFBFF]">
                          {s.title}
                        </p>
                        <p className="mt-0.5 truncate font-mono text-[10px] text-[#8BA8B8]">
                          {s.documentName} · {DIFFICULTY_LABELS[s.difficulty]}
                        </p>
                      </button>
                    )}

                    {!isEditing && (
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleStartRename(s)}
                          aria-label="Rename set"
                          className="rounded p-1 text-[#8BA8B8] hover:text-[#00E5FF]"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteSet(s.setId)}
                          aria-label="Delete set"
                          className="rounded p-1 text-[#8BA8B8] hover:text-[#FF5263]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="mt-3 flex items-center justify-between font-mono text-[10px]">
                    <span className="tabular-nums text-[#8BA8B8]">
                      {setLearned}/{setTotal} mastered
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleSelectSet(s.setId)}
                      className="font-semibold text-[#00E5FF] uppercase hover:underline"
                    >
                      {isSelected ? 'Active' : s.lastStudiedAt ? 'Resume' : 'Study'}
                    </button>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#02070D]">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#00E5FF] to-[#00F5B0] transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </HudPanel>
      )}

      {/* Filter Tabs & Shuffle */}
      {scopedCards.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5 rounded-xl border border-[#00E5FF]/20 bg-[#061321]/80 p-1">
            {(
              [
                ['all', `All (${scopedCards.length})`],
                ['review', `Review (${scopedCards.length - scopedLearned})`],
                ['learned', `Mastered (${scopedLearned})`],
                ['difficult', `Difficult (${scopedCards.filter((c) => c.isDifficult).length})`],
                ['favorites', `Favourites (${scopedCards.filter((c) => c.isFavorite).length})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setFilter(key);
                  setActiveIdx(0);
                  setFlipped(false);
                }}
                className={`rounded-lg px-3 py-1.5 font-mono text-[11px] uppercase whitespace-nowrap transition-colors ${
                  filter === key
                    ? 'bg-[#00E5FF]/20 text-[#EAFBFF]'
                    : 'text-[#8BA8B8] hover:text-[#9CEFFF]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            {activeSet && (
              <span className="hidden font-mono text-xs text-[#8BA8B8] sm:inline">
                Deck: {activeSet.title}
              </span>
            )}
            <button
              type="button"
              onClick={handleShuffle}
              className="hud-btn-secondary inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-mono text-xs uppercase"
            >
              <Shuffle className="h-3.5 w-3.5" />
              Shuffle
            </button>
          </div>
        </div>
      )}

      {allScopedCompleted && scopedCards.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#00F5B0]/40 bg-[#00F5B0]/10 px-5 py-4 text-sm text-[#00F5B0]">
          <div className="flex items-center gap-3">
            <Trophy className="h-5 w-5 shrink-0" />
            <div>
              <p className="font-display font-bold">
                Deck Mastered — All {scopedCards.length} cards learned
                {activeSet ? ` in "${activeSet.title}"` : ''}.
              </p>
              <p className="text-xs text-[#9CEFFF]">
                Shuffle to reinforce recall or generate an advanced deck.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setFilter('all');
              setActiveIdx(0);
              setFlipped(false);
              handleShuffle();
            }}
            className="rounded-lg bg-[#00F5B0] px-3.5 py-1.5 font-mono text-xs font-bold text-[#02070D] uppercase"
          >
            Review Again
          </button>
        </div>
      )}

      {/* Large Central 3D Holographic Flip Card */}
      {currentCard ? (
        <div className="mx-auto max-w-2xl space-y-5">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#061321]">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#168BFF] to-[#00E5FF] transition-all duration-300"
              style={{ width: `${Math.round(((activeIdx + 1) / filteredCards.length) * 100)}%` }}
            />
          </div>

          <div className="perspective-1000">
            <button
              type="button"
              onClick={() => setFlipped((f) => !f)}
              aria-label="Flip flashcard"
              className={`relative block min-h-[340px] w-full cursor-pointer text-left transition-transform duration-500 transform-style-3d ${
                flipped ? 'rotate-y-180' : ''
              }`}
            >
              {/* Front */}
              <div className="hud-panel-glow absolute inset-0 flex flex-col justify-between rounded-2xl p-7 backface-hidden sm:p-10">
                <div className="flex items-center justify-between font-mono text-[10px] tracking-[0.16em] text-[#9CEFFF] uppercase">
                  <span>
                    Question · {currentCard.topic}
                    {currentCard.difficulty ? ` · ${DIFFICULTY_LABELS[currentCard.difficulty]}` : ''}
                  </span>
                  <span className="tabular-nums text-[#00E5FF]">
                    {activeIdx + 1} / {filteredCards.length}
                  </span>
                </div>
                <p className="my-auto py-6 text-center font-display text-xl font-bold leading-snug text-[#EAFBFF] sm:text-2xl">
                  {currentCard.front}
                </p>
                <div className="flex items-center justify-between font-mono text-[10px] text-[#8BA8B8]">
                  <span className="truncate pr-2">
                    {currentCard.documentName} · P.{currentCard.pageRef}
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1.5 text-[#00E5FF] uppercase">
                    <RotateCw className="h-3.5 w-3.5" /> Flip (Space)
                  </span>
                </div>
              </div>

              {/* Back */}
              <div
                className="absolute inset-0 flex flex-col justify-between overflow-y-auto rounded-2xl border border-[#00F5B0]/45 p-7 backface-hidden rotate-y-180 sm:p-10"
                style={{
                  background:
                    'linear-gradient(145deg, rgba(6, 28, 38, 0.96) 0%, rgba(2, 11, 20, 0.98) 100%)',
                  boxShadow: '0 0 28px rgba(0, 245, 176, 0.14), inset 0 0 28px rgba(0, 229, 255, 0.05)',
                }}
              >
                <div className="flex items-center justify-between font-mono text-[10px] tracking-[0.16em] text-[#00F5B0] uppercase">
                  <span>Answer · {currentCard.topic}</span>
                  <span className="tabular-nums text-[#9CEFFF]">
                    {currentCard.documentName} · P.{currentCard.pageRef}
                  </span>
                </div>
                <div className="my-auto space-y-4 py-4 text-center">
                  <p className="text-base font-medium leading-relaxed text-[#EAFBFF] sm:text-lg">
                    {currentCard.back}
                  </p>
                  {currentCard.explanation && (
                    <p className="mx-auto max-w-lg rounded-lg border border-[#00E5FF]/22 bg-[#02070D]/65 px-4 py-2.5 text-left text-xs leading-relaxed text-[#9CEFFF]">
                      <span className="font-mono font-bold text-[#00E5FF] uppercase">
                        Explanation:{' '}
                      </span>
                      {currentCard.explanation}
                    </p>
                  )}
                </div>
                <div className="flex items-center justify-end font-mono text-[10px] text-[#00F5B0] uppercase">
                  <span className="inline-flex items-center gap-1.5">
                    <RotateCw className="h-3.5 w-3.5" /> Flip Back
                  </span>
                </div>
              </div>
            </button>
          </div>

          {/* SM-2 Spaced Repetition Grading Bar (shown when flipped) */}
          {sm2Notice && (
            <div className="rounded-lg border border-[#00F5B0]/35 bg-[#00F5B0]/10 px-3.5 py-2 text-center font-mono text-[11px] text-[#00F5B0]">
              {sm2Notice}
            </div>
          )}

          {flipped && (
            <div className="rounded-xl border border-[#00E5FF]/25 bg-[#061321]/85 p-3">
              <p className="mb-2 text-center font-mono text-[10px] tracking-[0.16em] text-[#9CEFFF] uppercase">
                SM-2 Recall Rating — Schedule Next Review
              </p>
              <div className="grid grid-cols-4 gap-2">
                {(
                  [
                    { id: 'again', label: 'Again', sub: '1d', cls: 'border-[#FF5263]/45 bg-[#FF5263]/14 text-[#FF5263] hover:bg-[#FF5263]/24' },
                    { id: 'hard', label: 'Hard', sub: 'Short', cls: 'border-[#FFC857]/45 bg-[#FFC857]/14 text-[#FFC857] hover:bg-[#FFC857]/24' },
                    { id: 'good', label: 'Good', sub: 'SM-2', cls: 'border-[#00E5FF]/45 bg-[#00E5FF]/14 text-[#00E5FF] hover:bg-[#00E5FF]/24' },
                    { id: 'easy', label: 'Easy', sub: 'Long', cls: 'border-[#00F5B0]/45 bg-[#00F5B0]/14 text-[#00F5B0] hover:bg-[#00F5B0]/24' },
                  ] as const
                ).map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    disabled={sm2Submitting}
                    onClick={() => void handleSm2Review(currentCard, r.id)}
                    className={`rounded-lg border py-2 text-center transition-colors disabled:opacity-50 ${r.cls}`}
                  >
                    <p className="font-display text-xs font-bold">{r.label}</p>
                    <p className="font-mono text-[9px] opacity-80">{r.sub}</p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setFlipped(false);
                  setActiveIdx((i) => Math.max(0, i - 1));
                }}
                disabled={activeIdx === 0}
                className="hud-btn-secondary inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 font-mono text-xs uppercase disabled:opacity-40"
              >
                <ArrowLeft className="h-4 w-4" />
                Prev
              </button>
              <button
                type="button"
                onClick={() => {
                  setFlipped(false);
                  setActiveIdx((i) => Math.min(filteredCards.length - 1, i + 1));
                }}
                disabled={activeIdx >= filteredCards.length - 1}
                className="hud-btn-secondary inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 font-mono text-xs uppercase disabled:opacity-40"
              >
                Next
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleToggleLearned(currentCard)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 font-mono text-xs font-medium uppercase transition-all ${
                  currentCard.isLearned
                    ? 'border-[#00F5B0] bg-[#00F5B0] text-[#02070D] font-bold'
                    : 'border-[#00F5B0]/35 bg-[#00F5B0]/10 text-[#00F5B0] hover:bg-[#00F5B0]/20'
                }`}
              >
                <CheckCircle2 className="h-4 w-4" />
                {currentCard.isLearned ? 'Mastered' : 'Master'}
              </button>

              <button
                type="button"
                onClick={() => void handleToggleDifficult(currentCard)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 font-mono text-xs font-medium uppercase transition-all ${
                  currentCard.isDifficult
                    ? 'border-[#FFC857] bg-[#FFC857] text-[#02070D] font-bold'
                    : 'border-[#FFC857]/35 bg-[#FFC857]/10 text-[#FFC857] hover:bg-[#FFC857]/20'
                }`}
              >
                <AlertTriangle className="h-4 w-4" />
                Difficult
              </button>

              <button
                type="button"
                onClick={() => void handleToggleFavorite(currentCard)}
                aria-label="Toggle favourite"
                className={`flex h-9 w-9 items-center justify-center rounded-lg border transition-colors ${
                  currentCard.isFavorite
                    ? 'border-[#FFC857]/60 bg-[#FFC857]/15 text-[#FFC857]'
                    : 'border-[#00E5FF]/20 bg-[#0B1B2A]/80 text-[#8BA8B8] hover:text-[#FFC857]'
                }`}
              >
                <Star className={`h-4 w-4 ${currentCard.isFavorite ? 'fill-[#FFC857]' : ''}`} />
              </button>

              <button
                type="button"
                onClick={() => void handleDeleteCard(currentCard.cardId)}
                aria-label="Delete flashcard"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#00E5FF]/20 bg-[#0B1B2A]/80 text-[#8BA8B8] hover:border-[#FF5263]/50 hover:text-[#FF5263]"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      ) : (
        scopedCards.length > 0 && (
          <HudPanel className="p-10 text-center text-sm text-[#8BA8B8]">
            No flashcards match this filter.
          </HudPanel>
        )
      )}
    </div>
  );
}
