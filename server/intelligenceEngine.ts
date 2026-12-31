import {
  listStoredFlashcards,
  listStoredQuizResults,
  type StoredFlashcard,
  type StoredQuizResult,
} from './studyStore.ts';
import {
  getLearningProfile,
  getTutorState,
  getWeakTopicSnapshots,
  listCardSchedules,
  listDoubts,
  listExamPlans,
  listLearningPaths,
  listPlannerTasks,
  listRevisionLogs,
  listSyllabusReports,
  savePlannerTasksBatch,
  upsertWeakTopicSnapshot,
  type CardSchedule,
  type ExamPlan,
  type LearningPath,
  type ReviewRating,
  type RevisionLog,
  type StudyPlanTask,
  type SyllabusReport,
  type TutorTopicMastery,
} from './intelligenceStore.ts';

export type WeakLevel = 'strong' | 'average' | 'needs_improvement' | 'critical';
export type GapStatus = 'completed' | 'partial' | 'unstudied' | 'revision_required';

export function normalizeTopicKey(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

export function todayDateString(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function addDays(baseIso: string, days: number): string {
  const d = new Date(baseIso);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString();
}

function addDaysDateOnly(baseYmd: string, days: number): string {
  const d = new Date(`${baseYmd}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function daysBetweenYmd(fromYmd: string, toYmd: string): number {
  const a = new Date(`${fromYmd}T00:00:00.000Z`).getTime();
  const b = new Date(`${toYmd}T00:00:00.000Z`).getTime();
  return Math.round((b - a) / (24 * 60 * 60 * 1000));
}

// ============================================================
// 1. SM-2 Spaced Repetition Algorithm
// ============================================================
export function computeSm2NextState(
  prev: Partial<CardSchedule> | null,
  rating: ReviewRating,
  now = new Date(),
): {
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  lapses: number;
  dueDate: string;
} {
  let easeFactor = typeof prev?.easeFactor === 'number' && Number.isFinite(prev.easeFactor)
    ? prev.easeFactor
    : 2.5;
  let intervalDays = typeof prev?.intervalDays === 'number' && Number.isFinite(prev.intervalDays)
    ? Math.max(0, prev.intervalDays)
    : 0;
  let repetitions = typeof prev?.repetitions === 'number' && Number.isFinite(prev.repetitions)
    ? Math.max(0, Math.round(prev.repetitions))
    : 0;
  let lapses = typeof prev?.lapses === 'number' && Number.isFinite(prev.lapses)
    ? Math.max(0, Math.round(prev.lapses))
    : 0;

  // Map rating to SM-2 quality q
  const qualityMap: Record<ReviewRating, number> = {
    again: 1,
    hard: 3,
    good: 4,
    easy: 5,
  };
  const q = qualityMap[rating];

  if (rating === 'again') {
    repetitions = 0;
    intervalDays = 1;
    lapses += 1;
  } else {
    if (repetitions === 0) {
      intervalDays = rating === 'hard' ? 1 : rating === 'good' ? 1 : 4;
    } else if (repetitions === 1) {
      intervalDays = rating === 'hard' ? 3 : rating === 'good' ? 6 : 8;
    } else {
      const multiplier = rating === 'hard' ? 1.2 : rating === 'easy' ? 1.3 : 1.0;
      intervalDays = Math.max(1, Math.round(intervalDays * easeFactor * multiplier));
    }
    repetitions += 1;
  }

  // Standard SM-2 ease factor update with minimum floor of 1.3
  easeFactor = easeFactor + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02));
  easeFactor = Math.max(1.3, Math.round(easeFactor * 100) / 100);

  const nowIso = now.toISOString();
  const dueDate = addDays(nowIso, intervalDays);

  return { easeFactor, intervalDays, repetitions, lapses, dueDate };
}

export function buildRevisionOverview(
  userId: string,
  cards: StoredFlashcard[],
  schedules: CardSchedule[],
  logs: RevisionLog[],
  now = new Date(),
) {
  const schedMap = new Map<string, CardSchedule>();
  for (const s of schedules) schedMap.set(s.cardId, s);

  const nowMs = now.getTime();
  const todayYmd = todayDateString(now);

  let dueToday = 0;
  let newCards = 0;
  let learningCards = 0;
  let masteredCards = 0;

  const queue = cards.map((card) => {
    const sched = schedMap.get(card.cardId);
    const isDue = !sched || new Date(sched.dueDate).getTime() <= nowMs;
    if (isDue) dueToday += 1;

    let masteryBucket: 'new' | 'learning' | 'mastered' = 'new';
    if (!sched || (sched.repetitions === 0 && !sched.lastReviewedAt)) {
      newCards += 1;
      masteryBucket = 'new';
    } else if (sched.intervalDays >= 14 && sched.repetitions >= 3) {
      masteredCards += 1;
      masteryBucket = 'mastered';
    } else {
      learningCards += 1;
      masteryBucket = 'learning';
    }

    return {
      cardId: card.cardId,
      setId: card.setId,
      documentId: card.documentId,
      documentName: card.documentName,
      topic: card.topic,
      difficulty: card.difficulty,
      front: card.front,
      back: card.back,
      explanation: card.explanation,
      pageRef: card.pageRef,
      isLearned: card.isLearned,
      isDifficult: card.isDifficult,
      isFavorite: card.isFavorite,
      isDue,
      masteryBucket,
      schedule: sched ?? {
        cardId: card.cardId,
        userId,
        setId: card.setId,
        topic: card.topic,
        easeFactor: 2.5,
        intervalDays: 0,
        repetitions: 0,
        lapses: 0,
        dueDate: now.toISOString(),
        updatedAt: now.toISOString(),
      },
    };
  });

  // Sort due cards first (overdue earliest first), then upcoming
  queue.sort((a, b) => {
    if (a.isDue !== b.isDue) return a.isDue ? -1 : 1;
    return a.schedule.dueDate.localeCompare(b.schedule.dueDate);
  });

  // Retention rate from last 50 reviews (good/easy/hard = retained vs again = lapsed)
  const recentLogs = logs.slice(0, 50);
  const retainedCount = recentLogs.filter((l) => l.rating !== 'again').length;
  const retentionRate = recentLogs.length > 0
    ? Math.round((retainedCount / recentLogs.length) * 100)
    : 0;

  // 14-day upcoming review schedule
  const upcomingMap = new Map<string, number>();
  for (let i = 0; i < 14; i++) {
    upcomingMap.set(addDaysDateOnly(todayYmd, i), 0);
  }
  for (const item of queue) {
    const dueYmd = item.schedule.dueDate.slice(0, 10);
    if (item.isDue || dueYmd <= todayYmd) {
      upcomingMap.set(todayYmd, (upcomingMap.get(todayYmd) ?? 0) + 1);
    } else if (upcomingMap.has(dueYmd)) {
      upcomingMap.set(dueYmd, (upcomingMap.get(dueYmd) ?? 0) + 1);
    }
  }

  const upcomingSchedule = Array.from(upcomingMap.entries()).map(([date, count]) => ({
    date,
    count,
  }));

  const reviewedToday = logs.filter((l) => l.reviewedAt.slice(0, 10) === todayYmd).length;

  return {
    summary: {
      totalCards: cards.length,
      dueToday,
      reviewedToday,
      newCards,
      learningCards,
      masteredCards,
      retentionRate,
      totalReviewsLogged: logs.length,
    },
    queue,
    upcomingSchedule,
    recentHistory: logs.slice(0, 40),
  };
}

// ============================================================
// 2. Weak Topic Analysis (strictly real student data)
// ============================================================
export interface WeakTopicItem {
  topicKey: string;
  topic: string;
  attempts: number;
  correct: number;
  mistakes: number;
  accuracyPercent: number;
  flashcardLapses: number;
  flashcardReviews: number;
  tutorUnderstanding: number | null;
  level: WeakLevel;
  trendDelta: number | null;
  recommendation: string;
  sources: string[];
}

export function classifyAccuracy(accuracy: number): WeakLevel {
  if (accuracy >= 80) return 'strong';
  if (accuracy >= 60) return 'average';
  if (accuracy >= 40) return 'needs_improvement';
  return 'critical';
}

export function computeWeakTopicAnalysisFromData(params: {
  quizResults: StoredQuizResult[];
  flashcards: StoredFlashcard[];
  revisionLogs: RevisionLog[];
  topicMastery: Record<string, TutorTopicMastery>;
  priorSnapshots: Array<{
    snapshotDate: string;
    topics: Array<{ topicKey: string; accuracyPercent: number; level?: WeakLevel }>;
  }>;
  todayYmd?: string;
}) {
  const { quizResults, flashcards, revisionLogs, topicMastery, priorSnapshots } = params;
  const todayYmd = params.todayYmd ?? todayDateString();

  interface Bucket {
    topic: string;
    attempts: number;
    correct: number;
    mistakes: number;
    flashcardLapses: number;
    flashcardReviews: number;
    difficultCards: number;
    tutorUnderstanding: number | null;
    sources: Set<string>;
  }

  const buckets = new Map<string, Bucket>();
  const ensure = (label: string): Bucket => {
    const clean = label.trim() || 'General';
    const key = normalizeTopicKey(clean) || 'general';
    let b = buckets.get(key);
    if (!b) {
      b = {
        topic: clean,
        attempts: 0,
        correct: 0,
        mistakes: 0,
        flashcardLapses: 0,
        flashcardReviews: 0,
        difficultCards: 0,
        tutorUnderstanding: null,
        sources: new Set(),
      };
      buckets.set(key, b);
    }
    return b;
  };

  // Real quiz evaluated answers
  for (const result of quizResults) {
    if (Array.isArray(result.evaluatedAnswers) && result.evaluatedAnswers.length > 0) {
      for (const ans of result.evaluatedAnswers) {
        const b = ensure(ans.topic || result.topic || result.documentName);
        b.attempts += 1;
        if (ans.isCorrect) {
          b.correct += 1;
        } else {
          b.mistakes += 1;
        }
        b.sources.add('Quiz');
      }
    } else if (result.totalQuestions > 0) {
      const b = ensure(result.topic || result.documentName);
      b.attempts += result.totalQuestions;
      b.correct += result.correctAnswers;
      b.mistakes += Math.max(0, result.totalQuestions - result.correctAnswers);
      b.sources.add('Quiz');
    }
  }

  // Real SM-2 flashcard review logs
  for (const log of revisionLogs) {
    const b = ensure(log.topic);
    b.flashcardReviews += 1;
    b.attempts += 1;
    if (log.rating === 'again') {
      b.flashcardLapses += 1;
      b.mistakes += 1;
    } else {
      b.correct += 1;
    }
    b.sources.add('Revision');
  }

  // Flashcard difficult flags (only counted if no review logs exist for that card/topic signal)
  for (const card of flashcards) {
    if (card.isDifficult) {
      const b = ensure(card.topic);
      b.difficultCards += 1;
      b.sources.add('Flashcards');
    }
  }

  // Adaptive tutor mastery records
  for (const m of Object.values(topicMastery)) {
    const b = ensure(m.topic);
    b.tutorUnderstanding = m.understandingScore;
    if (m.totalPracticeCount > 0) {
      b.attempts += m.totalPracticeCount;
      b.correct += m.correctPracticeCount;
      b.mistakes += Math.max(0, m.totalPracticeCount - m.correctPracticeCount);
    }
    b.sources.add('AI Tutor');
  }

  // Find most recent prior snapshot strictly before today for real trend comparison
  const prior = [...priorSnapshots]
    .filter((s) => s.snapshotDate < todayYmd)
    .sort((a, b) => b.snapshotDate.localeCompare(a.snapshotDate))[0];
  const priorMap = new Map<string, number>();
  if (prior) {
    for (const pt of prior.topics) {
      priorMap.set(pt.topicKey, pt.accuracyPercent);
    }
  }

  const topics: WeakTopicItem[] = [];
  for (const [key, b] of buckets.entries()) {
    let accuracyPercent: number;
    if (b.attempts > 0) {
      accuracyPercent = Math.round((b.correct / b.attempts) * 100);
    } else if (b.tutorUnderstanding !== null) {
      accuracyPercent = Math.round(b.tutorUnderstanding);
    } else if (b.difficultCards > 0) {
      accuracyPercent = 45; // flagged difficult, needs practice
    } else {
      continue;
    }

    const level = classifyAccuracy(accuracyPercent);
    const prevAcc = priorMap.get(key);
    const trendDelta = prevAcc !== undefined ? accuracyPercent - prevAcc : null;

    let recommendation = 'Maintain with spaced revision every 1–2 weeks.';
    if (level === 'critical') {
      recommendation = `Re-learn "${b.topic}" in Adaptive AI Tutor (Beginner mode), then review flashcards and retake a focused quiz.`;
    } else if (level === 'needs_improvement') {
      recommendation = `Practice 5–8 targeted quiz questions on "${b.topic}" and solve key doubts step by step.`;
    } else if (level === 'average') {
      recommendation = `Schedule one revision session on "${b.topic}" and review missed explanations to reach mastery.`;
    }

    topics.push({
      topicKey: key,
      topic: b.topic,
      attempts: b.attempts,
      correct: b.correct,
      mistakes: b.mistakes,
      accuracyPercent,
      flashcardLapses: b.flashcardLapses,
      flashcardReviews: b.flashcardReviews,
      tutorUnderstanding: b.tutorUnderstanding,
      level,
      trendDelta,
      recommendation,
      sources: Array.from(b.sources),
    });
  }

  // Sort weakest first
  topics.sort((a, b) => a.accuracyPercent - b.accuracyPercent || b.mistakes - a.mistakes);

  const counts = {
    strong: topics.filter((t) => t.level === 'strong').length,
    average: topics.filter((t) => t.level === 'average').length,
    needs_improvement: topics.filter((t) => t.level === 'needs_improvement').length,
    critical: topics.filter((t) => t.level === 'critical').length,
  };

  const overallAccuracy =
    topics.length > 0
      ? Math.round(
          topics.reduce((sum, t) => sum + t.accuracyPercent, 0) / topics.length,
        )
      : 0;

  return {
    topics,
    counts,
    overallAccuracy,
    hasData: topics.length > 0,
    history: priorSnapshots.slice(-14).map((s) => ({
      date: s.snapshotDate,
      avgAccuracy:
        s.topics.length > 0
          ? Math.round(s.topics.reduce((acc, t) => acc + t.accuracyPercent, 0) / s.topics.length)
          : 0,
      weakCount: s.topics.filter(
        (t) => t.level === 'critical' || t.level === 'needs_improvement',
      ).length,
    })),
  };
}

export function computeAndSnapshotWeakTopics(userId: string) {
  const quizResults = listStoredQuizResults(userId);
  const flashcards = listStoredFlashcards(userId);
  const revisionLogs = listRevisionLogs(userId, 500);
  const tutorState = getTutorState(userId);
  const priorSnapshots = getWeakTopicSnapshots(userId);
  const todayYmd = todayDateString();

  const analysis = computeWeakTopicAnalysisFromData({
    quizResults,
    flashcards,
    revisionLogs,
    topicMastery: tutorState.topicMastery,
    priorSnapshots,
    todayYmd,
  });

  if (analysis.hasData) {
    upsertWeakTopicSnapshot(userId, {
      snapshotDate: todayYmd,
      topics: analysis.topics.slice(0, 50).map((t) => ({
        topicKey: t.topicKey,
        topic: t.topic,
        accuracyPercent: t.accuracyPercent,
        mistakes: t.mistakes,
        attempts: t.attempts,
        level: t.level,
      })),
    });
  }

  return analysis;
}

// ============================================================
// 3. Learning Gap Analysis (NEVER marks mastered from upload alone)
// ============================================================
function topicMatchesText(topicLabel: string, keywords: string[], candidate: string): boolean {
  const cand = normalizeTopicKey(candidate);
  if (!cand) return false;
  const target = normalizeTopicKey(topicLabel);
  if (target && (cand.includes(target) || target.includes(cand))) return true;
  const targetWords = target.split(' ').filter((w) => w.length >= 4);
  const kw = [...new Set([...keywords.map((k) => normalizeTopicKey(k)), ...targetWords])].filter(
    (k) => k.length >= 4,
  );
  let hits = 0;
  for (const word of kw) {
    if (cand.includes(word)) hits += 1;
  }
  return kw.length > 0 && hits >= Math.min(2, kw.length);
}

export function computeLearningGapAnalysisFromData(params: {
  reports: SyllabusReport[];
  quizResults: StoredQuizResult[];
  flashcards: StoredFlashcard[];
  cardSchedules: CardSchedule[];
  tutorMastery: Record<string, TutorTopicMastery>;
  learningPaths: LearningPath[];
}) {
  const { reports, quizResults, flashcards, cardSchedules, tutorMastery, learningPaths } = params;
  const scheduleByCard = new Map(cardSchedules.map((s) => [s.cardId, s]));

  // Gather ONLY completed learning evidence (never uploaded document existence!)
  const quizEvidence: Array<{ topic: string; isCorrect: boolean }> = [];
  for (const r of quizResults) {
    if (Array.isArray(r.evaluatedAnswers) && r.evaluatedAnswers.length > 0) {
      for (const a of r.evaluatedAnswers) {
        quizEvidence.push({ topic: a.topic || r.topic, isCorrect: a.isCorrect });
      }
    } else if (r.totalQuestions > 0) {
      quizEvidence.push({ topic: r.topic, isCorrect: r.scorePercent >= 70 });
    }
  }

  const masteredCards = flashcards.filter((c) => {
    const sched = scheduleByCard.get(c.cardId);
    return c.isLearned || (sched && sched.repetitions >= 2 && sched.intervalDays >= 4);
  });
  const reviewedCards = flashcards.filter((c) => {
    const sched = scheduleByCard.get(c.cardId);
    return Boolean(sched && sched.lastReviewedAt);
  });

  const completedRoadmapTopics: string[] = [];
  const ongoingRoadmapTopics: string[] = [];
  for (const lp of learningPaths) {
    for (const subj of lp.roadmap) {
      for (const ch of subj.chapters) {
        for (const t of ch.topics) {
          if (t.status === 'completed') completedRoadmapTopics.push(t.title);
          else if (t.status === 'ongoing') ongoingRoadmapTopics.push(t.title);
        }
      }
    }
  }

  const evaluatedReports = reports.map((report) => {
    const items: Array<{
      topicId: string;
      unitName: string;
      chapterName: string;
      topic: string;
      status: GapStatus;
      quizAccuracy: number | null;
      quizAttempts: number;
      masteredFlashcards: number;
      tutorScore: number | null;
      roadmapCompleted: boolean;
      evidenceSummary: string;
    }> = [];

    for (const unit of report.units) {
      for (const chapter of unit.chapters) {
        for (const t of chapter.topics) {
          const matchingQuizzes = quizEvidence.filter((q) =>
            topicMatchesText(t.topic, t.keywords, q.topic),
          );
          const quizAttempts = matchingQuizzes.length;
          const quizCorrect = matchingQuizzes.filter((q) => q.isCorrect).length;
          const quizAccuracy =
            quizAttempts > 0 ? Math.round((quizCorrect / quizAttempts) * 100) : null;

          const matchedMastered = masteredCards.filter((c) =>
            topicMatchesText(t.topic, t.keywords, c.topic),
          ).length;
          const matchedReviewed = reviewedCards.filter((c) =>
            topicMatchesText(t.topic, t.keywords, c.topic),
          ).length;

          const tutorMatches = Object.values(tutorMastery).filter((m) =>
            topicMatchesText(t.topic, t.keywords, m.topic),
          );
          const tutorScore =
            tutorMatches.length > 0
              ? Math.round(
                  tutorMatches.reduce((s, m) => s + m.understandingScore, 0) /
                    tutorMatches.length,
                )
              : null;

          const roadmapCompleted = completedRoadmapTopics.some((rt) =>
            topicMatchesText(t.topic, t.keywords, rt),
          );
          const roadmapOngoing = ongoingRoadmapTopics.some((rt) =>
            topicMatchesText(t.topic, t.keywords, rt),
          );

          // Determine gap status strictly from actual study activity
          let status: GapStatus = 'unstudied';
          const hasAnyActivity =
            quizAttempts > 0 ||
            matchedMastered > 0 ||
            matchedReviewed > 0 ||
            tutorScore !== null ||
            roadmapCompleted ||
            roadmapOngoing;

          if (!hasAnyActivity) {
            status = 'unstudied';
          } else if (quizAccuracy !== null && quizAccuracy < 60) {
            status = 'revision_required';
          } else if (tutorScore !== null && tutorScore < 55) {
            status = 'revision_required';
          } else if (
            (quizAccuracy !== null && quizAccuracy >= 75) ||
            (matchedMastered >= 2 && (quizAccuracy === null || quizAccuracy >= 70)) ||
            (roadmapCompleted && (quizAccuracy === null || quizAccuracy >= 70)) ||
            (tutorScore !== null && tutorScore >= 80)
          ) {
            status = 'completed';
          } else {
            status = 'partial';
          }

          const evidenceParts: string[] = [];
          if (quizAttempts > 0) evidenceParts.push(`Quiz ${quizAccuracy}% (${quizAttempts} Qs)`);
          if (matchedMastered > 0) evidenceParts.push(`${matchedMastered} mastered cards`);
          else if (matchedReviewed > 0) evidenceParts.push(`${matchedReviewed} reviewed cards`);
          if (tutorScore !== null) evidenceParts.push(`Tutor ${tutorScore}%`);
          if (roadmapCompleted) evidenceParts.push('Roadmap done');
          else if (roadmapOngoing) evidenceParts.push('Roadmap ongoing');

          items.push({
            topicId: t.topicId,
            unitName: unit.unitName,
            chapterName: chapter.chapterName,
            topic: t.topic,
            status,
            quizAccuracy,
            quizAttempts,
            masteredFlashcards: matchedMastered,
            tutorScore,
            roadmapCompleted,
            evidenceSummary:
              evidenceParts.length > 0
                ? evidenceParts.join(' · ')
                : 'No completed quiz, tutor, or revision activity yet',
          });
        }
      }
    }

    const totalTopics = items.length;
    const completed = items.filter((i) => i.status === 'completed').length;
    const partial = items.filter((i) => i.status === 'partial').length;
    const unstudied = items.filter((i) => i.status === 'unstudied').length;
    const revisionRequired = items.filter((i) => i.status === 'revision_required').length;
    const coveragePercent =
      totalTopics > 0 ? Math.round(((completed + partial * 0.4) / totalTopics) * 100) : 0;

    // Prioritize next topic to study: revision_required first, then unstudied, then partial
    const nextRecommended =
      items.find((i) => i.status === 'revision_required') ??
      items.find((i) => i.status === 'unstudied') ??
      items.find((i) => i.status === 'partial') ??
      null;

    return {
      reportId: report.reportId,
      subject: report.subject,
      sourceDocIds: report.sourceDocIds,
      sourceDocNames: report.sourceDocNames,
      createdAt: report.createdAt,
      updatedAt: report.updatedAt,
      counts: {
        totalTopics,
        completed,
        partial,
        unstudied,
        revisionRequired,
      },
      coveragePercent,
      nextRecommended,
      items,
    };
  });

  const totalTopicsAll = evaluatedReports.reduce((s, r) => s + r.counts.totalTopics, 0);
  const completedAll = evaluatedReports.reduce((s, r) => s + r.counts.completed, 0);
  const revisionReqAll = evaluatedReports.reduce((s, r) => s + r.counts.revisionRequired, 0);
  const unstudiedAll = evaluatedReports.reduce((s, r) => s + r.counts.unstudied, 0);
  const overallCoverage =
    totalTopicsAll > 0
      ? Math.round(
          evaluatedReports.reduce((s, r) => s + r.coveragePercent * r.counts.totalTopics, 0) /
            totalTopicsAll,
        )
      : 0;

  return {
    reports: evaluatedReports,
    overall: {
      totalSubjects: evaluatedReports.length,
      totalTopics: totalTopicsAll,
      completed: completedAll,
      revisionRequired: revisionReqAll,
      unstudied: unstudiedAll,
      coveragePercent: overallCoverage,
    },
  };
}

// ============================================================
// 4. Learning Path Progress Helper
// ============================================================
export function recomputeLearningPathProgress(lp: LearningPath): LearningPath {
  let totalTopics = 0;
  let completedTopics = 0;
  let ongoingTopics = 0;
  let remainingHours = 0;

  for (const subj of lp.roadmap) {
    for (const ch of subj.chapters) {
      for (const t of ch.topics) {
        totalTopics += 1;
        if (t.status === 'completed') {
          completedTopics += 1;
        } else if (t.status === 'ongoing') {
          ongoingTopics += 1;
          remainingHours += Math.max(0.5, t.estimatedHours * 0.5);
        } else {
          remainingHours += Math.max(0.5, t.estimatedHours);
        }
      }
    }
  }

  const progressPercent =
    totalTopics > 0
      ? Math.round(((completedTopics + ongoingTopics * 0.45) / totalTopics) * 100)
      : 0;

  const dailyHours = Math.max(0.5, lp.dailyHours || 2);
  const daysNeeded = Math.ceil(remainingHours / dailyHours);
  const estimatedCompletionDate = addDaysDateOnly(todayDateString(), daysNeeded);

  return {
    ...lp,
    progressPercent,
    estimatedCompletionDate,
    updatedAt: new Date().toISOString(),
  };
}

// ============================================================
// 5. Study Planner Auto-Rescheduler
// ============================================================
export function autoRescheduleOverdueTasks(userId: string, dailyHours = 2): {
  rescheduledCount: number;
  tasks: StudyPlanTask[];
} {
  const all = listPlannerTasks(userId);
  const todayYmd = todayDateString();
  const maxMinutesPerDay = Math.max(60, Math.round(dailyHours * 60));

  const overdue = all.filter((t) => !t.completed && t.scheduledDate < todayYmd);
  if (overdue.length === 0) {
    return { rescheduledCount: 0, tasks: all };
  }

  // Track minutes already scheduled on each future date
  const dayMinutes = new Map<string, number>();
  for (const t of all) {
    if (!t.completed && t.scheduledDate >= todayYmd) {
      dayMinutes.set(t.scheduledDate, (dayMinutes.get(t.scheduledDate) ?? 0) + t.durationMinutes);
    }
  }

  // Prioritize critical/high overdue tasks first
  const priorityOrder: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };
  overdue.sort((a, b) => (priorityOrder[a.priority] ?? 2) - (priorityOrder[b.priority] ?? 2));

  const updated: StudyPlanTask[] = [];
  for (const task of overdue) {
    let offset = 0;
    while (offset < 30) {
      const candidateDate = addDaysDateOnly(todayYmd, offset);
      const used = dayMinutes.get(candidateDate) ?? 0;
      if (used + task.durationMinutes <= maxMinutesPerDay || offset === 29) {
        dayMinutes.set(candidateDate, used + task.durationMinutes);
        updated.push({
          ...task,
          scheduledDate: candidateDate,
          rescheduledCount: (task.rescheduledCount ?? 0) + 1,
          updatedAt: new Date().toISOString(),
        });
        break;
      }
      offset += 1;
    }
  }

  savePlannerTasksBatch(updated);
  return {
    rescheduledCount: updated.length,
    tasks: listPlannerTasks(userId),
  };
}

// ============================================================
// 6. Exam Readiness Score
// ============================================================
export function computeExamReadiness(
  exam: ExamPlan,
  weakTopics: WeakTopicItem[],
  todayYmd = todayDateString(),
) {
  const daysRemaining = daysBetweenYmd(todayYmd, exam.examDate);
  const allTopics = exam.chapters.flatMap((c) => c.topics);
  const totalTopics = allTopics.length;
  const completedTopics = allTopics.filter((t) => t.completed).length;
  const syllabusCompletionPercent =
    totalTopics > 0 ? Math.round((completedTopics / totalTopics) * 100) : 0;

  // Accuracy from mock exams first, otherwise matching weak topic records
  const mockAvg =
    exam.mockResults.length > 0
      ? Math.round(
          exam.mockResults.reduce((s, m) => s + m.scorePercent, 0) / exam.mockResults.length,
        )
      : null;

  const matchingWeak = weakTopics.filter((wt) =>
    allTopics.some((t) => topicMatchesText(t.topic, [], wt.topic)) ||
    topicMatchesText(exam.subject, [], wt.topic),
  );
  const topicAccuracyAvg =
    matchingWeak.length > 0
      ? Math.round(
          matchingWeak.reduce((s, w) => s + w.accuracyPercent, 0) / matchingWeak.length,
        )
      : null;

  const accuracyPercent = mockAvg ?? topicAccuracyAvg ?? 0;
  const highPriorityPending = allTopics.filter(
    (t) => t.priority === 'high' && !t.completed,
  ).length;
  const weakCount = matchingWeak.filter(
    (w) => w.level === 'critical' || w.level === 'needs_improvement',
  ).length;

  const readinessScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(syllabusCompletionPercent * 0.5 + accuracyPercent * 0.4 + Math.min(10, exam.mockResults.length * 5)),
    ),
  );

  let statusLabel: 'Exam Ready' | 'On Track' | 'Needs Focus' | 'Critical Prep' = 'Critical Prep';
  if (readinessScore >= 80) statusLabel = 'Exam Ready';
  else if (readinessScore >= 60) statusLabel = 'On Track';
  else if (readinessScore >= 35) statusLabel = 'Needs Focus';

  return {
    daysRemaining,
    totalTopics,
    completedTopics,
    highPriorityPending,
    syllabusCompletionPercent,
    accuracyPercent,
    weakCount,
    readinessScore,
    statusLabel,
  };
}

// ============================================================
// 7. Unified JARVIS Ecosystem Overview
// ============================================================
export function buildUnifiedJarvisOverview(userId: string) {
  const profile = getLearningProfile(userId);
  const paths = listLearningPaths(userId);
  const quizResults = listStoredQuizResults(userId);
  const flashcards = listStoredFlashcards(userId);
  const schedules = listCardSchedules(userId);
  const revisionLogs = listRevisionLogs(userId, 200);
  const tutorState = getTutorState(userId);
  const plannerTasks = listPlannerTasks(userId);
  const exams = listExamPlans(userId);
  const doubts = listDoubts(userId);
  const syllabusReports = listSyllabusReports(userId);

  const weakAnalysis = computeAndSnapshotWeakTopics(userId);
  const revision = buildRevisionOverview(userId, flashcards, schedules, revisionLogs);
  const gapAnalysis = computeLearningGapAnalysisFromData({
    reports: syllabusReports,
    quizResults,
    flashcards,
    cardSchedules: schedules,
    tutorMastery: tutorState.topicMastery,
    learningPaths: paths,
  });

  const todayYmd = todayDateString();
  const todaysTasks = plannerTasks.filter((t) => t.scheduledDate === todayYmd);
  const overdueTasks = plannerTasks.filter((t) => !t.completed && t.scheduledDate < todayYmd);

  const upcomingExams = exams
    .map((exam) => ({
      examId: exam.examId,
      title: exam.title,
      subject: exam.subject,
      examDate: exam.examDate,
      readiness: computeExamReadiness(exam, weakAnalysis.topics, todayYmd),
    }))
    .filter((e) => e.readiness.daysRemaining >= 0)
    .sort((a, b) => a.readiness.daysRemaining - b.readiness.daysRemaining);

  const activePath = paths[0] ?? null;

  // Deterministic JARVIS Next Best Action
  let recommendation: {
    title: string;
    reason: string;
    targetPage:
      | 'revision'
      | 'weak-topics'
      | 'planner'
      | 'exam-prep'
      | 'gap-analysis'
      | 'learning-path'
      | 'tutor'
      | 'doubt-solver';
    priority: 'critical' | 'high' | 'medium';
  };

  if (weakAnalysis.counts.critical > 0) {
    const topWeak = weakAnalysis.topics[0];
    recommendation = {
      title: `Strengthen "${topWeak.topic}"`,
      reason: `Current accuracy is ${topWeak.accuracyPercent}% with ${topWeak.mistakes} recorded mistakes. Open Adaptive AI Tutor to rebuild fundamentals.`,
      targetPage: 'tutor',
      priority: 'critical',
    };
  } else if (revision.summary.dueToday > 0) {
    recommendation = {
      title: `Review ${revision.summary.dueToday} Due Flashcards`,
      reason: 'Completing today’s SM-2 spaced repetition queue locks concepts into long-term memory.',
      targetPage: 'revision',
      priority: 'high',
    };
  } else if (upcomingExams.length > 0 && upcomingExams[0].readiness.daysRemaining <= 14) {
    const ex = upcomingExams[0];
    recommendation = {
      title: `Prep for ${ex.subject} (${ex.readiness.daysRemaining}d left)`,
      reason: `Exam readiness is ${ex.readiness.readinessScore}% with ${ex.readiness.highPriorityPending} high-priority topics pending.`,
      targetPage: 'exam-prep',
      priority: 'high',
    };
  } else if (overdueTasks.length > 0) {
    recommendation = {
      title: `Reschedule ${overdueTasks.length} Overdue Study Task${overdueTasks.length === 1 ? '' : 's'}`,
      reason: 'Keep your weekly study planner balanced by shifting missed sessions automatically.',
      targetPage: 'planner',
      priority: 'medium',
    };
  } else if (gapAnalysis.overall.revisionRequired > 0 || gapAnalysis.overall.unstudied > 0) {
    recommendation = {
      title: 'Close Syllabus Learning Gaps',
      reason: `${gapAnalysis.overall.unstudied} unstudied and ${gapAnalysis.overall.revisionRequired} revision-required syllabus topics remain.`,
      targetPage: 'gap-analysis',
      priority: 'medium',
    };
  } else if (!activePath) {
    recommendation = {
      title: 'Generate Personalized Learning Path',
      reason: 'Set your academic goal, subjects, and daily study hours for a custom roadmap.',
      targetPage: 'learning-path',
      priority: 'medium',
    };
  } else {
    recommendation = {
      title: `Continue "${activePath.title}"`,
      reason: `You are ${activePath.progressPercent}% through your roadmap. Stay consistent today.`,
      targetPage: 'learning-path',
      priority: 'medium',
    };
  }

  return {
    profile,
    activePath: activePath
      ? {
          pathId: activePath.pathId,
          title: activePath.title,
          progressPercent: activePath.progressPercent,
          estimatedCompletionDate: activePath.estimatedCompletionDate,
        }
      : null,
    weakTopics: {
      counts: weakAnalysis.counts,
      overallAccuracy: weakAnalysis.overallAccuracy,
      topWeak: weakAnalysis.topics.slice(0, 3),
    },
    revision: revision.summary,
    planner: {
      todayTotal: todaysTasks.length,
      todayCompleted: todaysTasks.filter((t) => t.completed).length,
      overdueCount: overdueTasks.length,
      totalScheduled: plannerTasks.length,
    },
    nextExam: upcomingExams[0] ?? null,
    gaps: gapAnalysis.overall,
    doubts: {
      total: doubts.length,
      bookmarked: doubts.filter((d) => d.bookmarked).length,
    },
    tutor: {
      topicsTracked: Object.keys(tutorState.topicMastery).length,
    },
    recommendation,
  };
}
