import express from 'express';
import multer from 'multer';
import crypto from 'crypto';
import { z } from 'zod';
import { requireFirebaseAuth, type AuthedRequest } from './auth.ts';
import {
  embedQuery,
  formatGeminiError,
  generateMultimodalStructuredJson,
  generateStructuredJson,
} from './gemini.ts';
import {
  getDocumentSampleChunks,
  getMultiDocumentSampleChunks,
  getUserDocument,
  listUserDocuments,
  searchUserChunks,
  type VectorChunk,
} from './vectorStore.ts';
import {
  listStoredFlashcards,
  listStoredQuizResults,
  type Difficulty,
} from './studyStore.ts';
import {
  deleteDoubt,
  deleteExamPlan,
  deleteLearningPath,
  deletePlannerTask,
  deleteSyllabusReport,
  getCardSchedule,
  getDoubt,
  getExamPlan,
  getLearningPath,
  getLearningProfile,
  getPlannerTask,
  getTutorState,
  listCardSchedules,
  listDoubts,
  listExamPlans,
  listLearningPaths,
  listPlannerTasks,
  listRevisionLogs,
  listSyllabusReports,
  saveCardSchedule,
  saveDoubt,
  saveExamPlan,
  saveLearningPath,
  saveLearningProfile,
  savePlannerTask,
  savePlannerTasksBatch,
  saveRevisionLog,
  saveSyllabusReport,
  saveTutorState,
  type DoubtEntry,
  type DoubtMode,
  type ExamPlan,
  type LearningPath,
  type PlannerPriority,
  type PlannerTaskKind,
  type ReviewRating,
  type RoadmapSubject,
  type StudyPlanTask,
  type SyllabusReport,
  type TopicStatus,
} from './intelligenceStore.ts';
import {
  autoRescheduleOverdueTasks,
  buildRevisionOverview,
  buildUnifiedJarvisOverview,
  computeAndSnapshotWeakTopics,
  computeExamReadiness,
  computeLearningGapAnalysisFromData,
  computeSm2NextState,
  normalizeTopicKey,
  recomputeLearningPathProgress,
  todayDateString,
} from './intelligenceEngine.ts';

export const intelligenceRouter = express.Router();

// Dedicated image upload middleware for AI Doubt Solver (max 10 MB, PNG/JPG/WEBP only)
const doubtImageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const allowed = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
    if (!allowed.includes((file.mimetype || '').toLowerCase())) {
      cb(new Error('Only PNG, JPG, JPEG, or WEBP images are supported for doubt uploads.'));
      return;
    }
    cb(null, true);
  },
});

function isValidId(id: string): boolean {
  return /^[a-zA-Z0-9_-]{3,128}$/.test(id);
}

function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

function buildExcerptContext(chunks: VectorChunk[], maxChars = 12000): string {
  let used = 0;
  const parts: string[] = [];
  for (const c of chunks) {
    const unit = c.unitLabel === 'slide' ? 'Slide' : 'Page';
    const block = `[Source: ${c.fileName} | ${unit} ${c.pageNumber}]\n${c.text.trim()}`;
    if (used + block.length > maxChars) break;
    parts.push(block);
    used += block.length + 2;
  }
  return parts.join('\n\n');
}

function getReadyDocChunks(userId: string, docIds: string[], limit = 18): {
  chunks: VectorChunk[];
  docNames: string[];
  validDocIds: string[];
} {
  const userDocs = listUserDocuments(userId).filter(
    (d) => d.status === 'ready' && d.chunkCount > 0,
  );
  const selected =
    docIds.length > 0
      ? userDocs.filter((d) => docIds.includes(d.documentId))
      : userDocs.slice(0, 5);
  const validDocIds = selected.map((d) => d.documentId);
  const docNames = selected.map((d) => d.fileName);
  if (validDocIds.length === 0) {
    return { chunks: [], docNames: [], validDocIds: [] };
  }
  const chunks =
    validDocIds.length === 1
      ? getDocumentSampleChunks({ userId, documentId: validDocIds[0], limit })
      : getMultiDocumentSampleChunks({ userId, documentIds: validDocIds, limit });
  return { chunks, docNames, validDocIds };
}

// Protect ALL routes under /api/intelligence with verified Firebase Auth
intelligenceRouter.use(requireFirebaseAuth);

// ============================================================
// UNIFIED OVERVIEW
// ============================================================
intelligenceRouter.get('/overview', (req: AuthedRequest, res) => {
  const overview = buildUnifiedJarvisOverview(req.user!.uid);
  res.json(overview);
});

// ============================================================
// LEARNING PROFILE / GOALS
// ============================================================
const profileSchema = z.object({
  goals: z.array(z.string().trim().min(1).max(160)).max(12).optional(),
  subjects: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
  currentLevel: z.enum(['beginner', 'intermediate', 'advanced']).optional(),
  targetDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  dailyHours: z.number().min(0.5).max(16).optional(),
});

intelligenceRouter.get('/profile', (req: AuthedRequest, res) => {
  res.json({ profile: getLearningProfile(req.user!.uid) });
});

intelligenceRouter.put('/profile', (req: AuthedRequest, res) => {
  const parsed = profileSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid learning profile payload.' });
    return;
  }
  const existing = getLearningProfile(req.user!.uid);
  const saved = saveLearningProfile({
    ...existing,
    ...parsed.data,
    userId: req.user!.uid,
  });
  res.json({ profile: saved });
});

// ============================================================
// 1. PERSONALIZED LEARNING PATH
// ============================================================
intelligenceRouter.get('/learning-paths', (req: AuthedRequest, res) => {
  const paths = listLearningPaths(req.user!.uid).map(recomputeLearningPathProgress);
  res.json({ paths });
});

const generatePathSchema = z.object({
  goal: z.string().trim().min(3).max(300),
  subjects: z.array(z.string().trim().min(1).max(80)).min(1).max(10),
  currentLevel: z.enum(['beginner', 'intermediate', 'advanced']),
  targetDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dailyHours: z.number().min(0.5).max(14),
  documentIds: z.array(z.string().trim()).max(10).optional(),
});

intelligenceRouter.post('/learning-paths/generate', async (req: AuthedRequest, res) => {
  const parsed = generatePathSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide a valid goal, subjects, level, target date, and study hours.' });
    return;
  }
  const userId = req.user!.uid;
  const { goal, subjects, currentLevel, targetDate, dailyHours, documentIds = [] } = parsed.data;

  try {
    const { chunks, docNames, validDocIds } = getReadyDocChunks(userId, documentIds, 14);
    const weak = computeAndSnapshotWeakTopics(userId);
    const weakSummary = weak.topics
      .filter((t) => t.level === 'critical' || t.level === 'needs_improvement')
      .slice(0, 6)
      .map((t) => `${t.topic} (${t.accuracyPercent}% accuracy)`)
      .join(', ');

    const contextBlock = chunks.length > 0 ? buildExcerptContext(chunks, 8000) : 'No documents attached; base the roadmap on standard university curriculum for the requested subjects.';

    const generated = await generateStructuredJson<{
      title: string;
      roadmap: Array<{
        name: string;
        chapters: Array<{
          title: string;
          topics: Array<{
            title: string;
            description: string;
            estimatedHours: number;
            difficulty: Difficulty;
            priority: PlannerPriority;
            dailyTasks: Array<{
              dayNumber: number;
              title: string;
              durationMinutes: number;
              kind: PlannerTaskKind;
            }>;
          }>;
        }>;
      }>;
    }>({
      systemInstruction:
        'You are an academic curriculum architect. Build a structured, realistic, personalized learning roadmap divided into subjects -> chapters -> topics -> daily tasks. Prioritize weak topics first when provided. Keep structure focused (1-2 chapters per subject, 2-3 topics per chapter, 2-3 concise daily tasks per topic).',
      prompt: [
        `Goal: ${goal}`,
        `Subjects: ${subjects.join(', ')}`,
        `Current Level: ${currentLevel}`,
        `Target Completion Date: ${targetDate}`,
        `Available Study Hours / Day: ${dailyHours}`,
        `Weak Topics from Real Performance: ${weakSummary || 'None recorded yet'}`,
        `Attached Documents: ${docNames.join(', ') || 'None'}`,
        '',
        `Document Excerpts:\n${contextBlock}`,
      ].join('\n'),
      schema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          roadmap: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                chapters: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      title: { type: 'string' },
                      topics: {
                        type: 'array',
                        items: {
                          type: 'object',
                          properties: {
                            title: { type: 'string' },
                            description: { type: 'string' },
                            estimatedHours: { type: 'number' },
                            difficulty: { type: 'string', enum: ['beginner', 'intermediate', 'advanced'] },
                            priority: { type: 'string', enum: ['low', 'medium', 'high', 'critical'] },
                            dailyTasks: {
                              type: 'array',
                              items: {
                                type: 'object',
                                properties: {
                                  dayNumber: { type: 'integer' },
                                  title: { type: 'string' },
                                  durationMinutes: { type: 'integer' },
                                  kind: { type: 'string', enum: ['study', 'revision', 'practice_test'] },
                                },
                                required: ['dayNumber', 'title', 'durationMinutes', 'kind'],
                              },
                            },
                          },
                          required: ['title', 'description', 'estimatedHours', 'difficulty', 'priority', 'dailyTasks'],
                        },
                      },
                    },
                    required: ['title', 'topics'],
                  },
                },
              },
              required: ['name', 'chapters'],
            },
          },
        },
        required: ['title', 'roadmap'],
      },
      thinkingLevel: 'low',
    });

    const today = new Date(`${todayDateString()}T00:00:00.000Z`);
    const roadmap: RoadmapSubject[] = (generated.roadmap ?? []).map((subj) => ({
      subjectId: makeId('subj'),
      name: subj.name.trim(),
      chapters: (subj.chapters ?? []).map((ch) => ({
        chapterId: makeId('ch'),
        title: ch.title.trim(),
        topics: (ch.topics ?? []).map((t) => ({
          topicId: makeId('tp'),
          title: t.title.trim(),
          description: (t.description ?? '').trim(),
          estimatedHours: Math.max(0.5, Number(t.estimatedHours) || 1.5),
          difficulty: t.difficulty || currentLevel,
          status: 'pending' as TopicStatus,
          priority: t.priority || 'medium',
          dailyTasks: (t.dailyTasks ?? []).map((dt) => {
            const offsetDays = Math.max(0, (dt.dayNumber || 1) - 1);
            const dateObj = new Date(today);
            dateObj.setUTCDate(dateObj.getUTCDate() + offsetDays);
            return {
              taskId: makeId('rt'),
              dayNumber: Math.max(1, dt.dayNumber || 1),
              scheduledDate: dateObj.toISOString().slice(0, 10),
              title: dt.title.trim(),
              durationMinutes: Math.max(15, Math.min(240, dt.durationMinutes || 45)),
              kind: dt.kind || 'study',
              status: 'pending' as TopicStatus,
            };
          }),
        })),
      })),
    }));

    const nowIso = new Date().toISOString();
    const pathObj: LearningPath = recomputeLearningPathProgress({
      pathId: makeId('lp'),
      userId,
      title: (generated.title ?? '').trim() || `${subjects[0]} Study Roadmap`,
      goal,
      subjects,
      currentLevel,
      targetDate,
      dailyHours,
      estimatedCompletionDate: targetDate,
      progressPercent: 0,
      roadmap,
      sourceDocIds: validDocIds,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    // Save goal preferences on profile too
    saveLearningProfile({
      ...getLearningProfile(userId),
      userId,
      goals: Array.from(new Set([goal, ...getLearningProfile(userId).goals])).slice(0, 12),
      subjects: Array.from(new Set([...subjects, ...getLearningProfile(userId).subjects])).slice(0, 20),
      currentLevel,
      targetDate,
      dailyHours,
      updatedAt: nowIso,
    });

    const saved = saveLearningPath(pathObj);
    res.json({ path: saved });
  } catch (err) {
    const { status, message } = formatGeminiError(err);
    res.status(status).json({ error: message });
  }
});

const updatePathSchema = z.object({
  topicId: z.string().optional(),
  taskId: z.string().optional(),
  status: z.enum(['pending', 'ongoing', 'completed']).optional(),
  autoSyncPerformance: z.boolean().optional(),
});

intelligenceRouter.put('/learning-paths/:pathId', (req: AuthedRequest, res) => {
  const pathId = String(req.params.pathId ?? '').trim();
  if (!isValidId(pathId)) {
    res.status(400).json({ error: 'Invalid learning path ID.' });
    return;
  }
  const existing = getLearningPath(req.user!.uid, pathId);
  if (!existing) {
    res.status(404).json({ error: 'Learning path not found.' });
    return;
  }
  const parsed = updatePathSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid learning path update.' });
    return;
  }

  const nextRoadmap: RoadmapSubject[] = structuredClone(existing.roadmap);
  if (parsed.data.topicId && parsed.data.status) {
    for (const subj of nextRoadmap) {
      for (const ch of subj.chapters) {
        for (const t of ch.topics) {
          if (t.topicId === parsed.data.topicId) {
            t.status = parsed.data.status;
            if (parsed.data.status === 'completed') {
              t.dailyTasks = t.dailyTasks.map((dt) => ({ ...dt, status: 'completed' }));
            }
          }
        }
      }
    }
  }
  if (parsed.data.taskId && parsed.data.status) {
    for (const subj of nextRoadmap) {
      for (const ch of subj.chapters) {
        for (const t of ch.topics) {
          let touched = false;
          t.dailyTasks = t.dailyTasks.map((dt) => {
            if (dt.taskId === parsed.data.taskId) {
              touched = true;
              return { ...dt, status: parsed.data.status! };
            }
            return dt;
          });
          if (touched && t.dailyTasks.length > 0) {
            const doneCount = t.dailyTasks.filter((dt) => dt.status === 'completed').length;
            if (doneCount === t.dailyTasks.length) t.status = 'completed';
            else if (doneCount > 0) t.status = 'ongoing';
            else t.status = 'pending';
          }
        }
      }
    }
  }

  // Auto-update priorities based on real weak topics performance
  if (parsed.data.autoSyncPerformance) {
    const weak = computeAndSnapshotWeakTopics(req.user!.uid);
    for (const subj of nextRoadmap) {
      for (const ch of subj.chapters) {
        for (const t of ch.topics) {
          const match = weak.topics.find((wt) => {
            const a = normalizeTopicKey(wt.topic);
            const b = normalizeTopicKey(t.title);
            return a && b && (a.includes(b) || b.includes(a));
          });
          if (match) {
            if (match.level === 'critical') {
              t.priority = 'critical';
              if (t.status === 'completed') t.status = 'ongoing';
            } else if (match.level === 'needs_improvement') {
              t.priority = 'high';
            } else if (match.level === 'strong' && match.attempts >= 3) {
              t.status = 'completed';
            }
          }
        }
      }
    }
  }

  const updated = saveLearningPath(
    recomputeLearningPathProgress({ ...existing, roadmap: nextRoadmap }),
  );
  res.json({ path: updated });
});

intelligenceRouter.delete('/learning-paths/:pathId', (req: AuthedRequest, res) => {
  const pathId = String(req.params.pathId ?? '').trim();
  if (!isValidId(pathId) || !deleteLearningPath(req.user!.uid, pathId)) {
    res.status(404).json({ error: 'Learning path not found.' });
    return;
  }
  res.json({ deleted: true, pathId });
});

// ============================================================
// 2. ADAPTIVE AI TUTOR
// ============================================================
intelligenceRouter.get('/tutor/state', (req: AuthedRequest, res) => {
  const state = getTutorState(req.user!.uid);
  const weak = computeAndSnapshotWeakTopics(req.user!.uid);
  res.json({
    history: state.history,
    topicMastery: Object.values(state.topicMastery).sort((a, b) =>
      b.lastPracticedAt.localeCompare(a.lastPracticedAt),
    ),
    weakTopics: weak.topics.slice(0, 6),
  });
});

const tutorAskSchema = z.object({
  topic: z.string().trim().min(2).max(160),
  subject: z.string().trim().max(80).optional(),
  question: z.string().trim().min(2).max(2000),
  mode: z.enum(['beginner', 'intermediate', 'advanced']),
  autoAdjust: z.boolean().default(true),
  documentIds: z.array(z.string()).max(8).optional(),
});

intelligenceRouter.post('/tutor/ask', async (req: AuthedRequest, res) => {
  const parsed = tutorAskSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid topic and question.' });
    return;
  }
  const userId = req.user!.uid;
  const { topic, subject = 'General', question, mode, autoAdjust, documentIds = [] } = parsed.data;

  const state = getTutorState(userId);
  const weak = computeAndSnapshotWeakTopics(userId);
  const topicKey = normalizeTopicKey(topic) || 'general';
  const prevMastery = state.topicMastery[topicKey];
  const quizMatch = weak.topics.find(
    (w) => w.topicKey === topicKey || w.topicKey.includes(topicKey) || topicKey.includes(w.topicKey),
  );

  // Adaptive difficulty adjustment using real student performance
  let effectiveMode: Difficulty = mode;
  let adjustedReason: string | undefined;
  if (autoAdjust && quizMatch) {
    if (quizMatch.accuracyPercent < 45 && mode !== 'beginner') {
      effectiveMode = 'beginner';
      adjustedReason = `Auto-adjusted to Beginner because your recorded accuracy on "${quizMatch.topic}" is ${quizMatch.accuracyPercent}%.`;
    } else if (quizMatch.accuracyPercent >= 85 && quizMatch.attempts >= 3 && mode === 'beginner') {
      effectiveMode = 'intermediate';
      adjustedReason = `Auto-adjusted to Intermediate because you have ${quizMatch.accuracyPercent}% accuracy on "${quizMatch.topic}".`;
    }
  } else if (autoAdjust && prevMastery && prevMastery.understandingScore < 40 && mode !== 'beginner') {
    effectiveMode = 'beginner';
    adjustedReason = `Auto-adjusted to Beginner based on your previous tutor understanding score (${prevMastery.understandingScore}%).`;
  }

  try {
    let citations: Array<{
      documentId: string;
      fileName: string;
      pageNumber: number;
      unitLabel?: 'page' | 'slide';
    }> = [];
    let contextText = '';
    const userDocs = listUserDocuments(userId).filter(
      (d) => d.status === 'ready' && d.chunkCount > 0,
    );
    const scopeIds =
      documentIds.length > 0
        ? userDocs.filter((d) => documentIds.includes(d.documentId)).map((d) => d.documentId)
        : userDocs.map((d) => d.documentId);

    if (scopeIds.length > 0) {
      const qEmb = await embedQuery(`${topic} ${question}`);
      const hits = searchUserChunks({
        userId,
        queryText: `${topic} ${question}`,
        queryEmbedding: qEmb,
        documentIds: scopeIds,
        topK: 5,
      });
      if (hits.length > 0) {
        contextText = buildExcerptContext(
          hits.map((h) => h.chunk),
          7000,
        );
        citations = hits.map((h) => ({
          documentId: h.chunk.documentId,
          fileName: h.chunk.fileName,
          pageNumber: h.chunk.pageNumber,
          unitLabel: h.chunk.unitLabel,
        }));
      }
    }

    const ai = await generateStructuredJson<{
      explanation: string;
      analogies: string[];
      steps: string[];
      hints: string[];
      practiceQuestions: Array<{ question: string; hint: string; answer: string }>;
    }>({
      systemInstruction: `You are an encouraging, adaptive personal AI tutor teaching at the ${effectiveMode.toUpperCase()} level. Use simple, crystal-clear language appropriate for ${effectiveMode} learners. Include relatable analogies, a step-by-step breakdown, helpful thinking hints, and 2 short practice questions with hints and concise answers. Ground facts in the provided document excerpts when relevant.`,
      prompt: [
        `Topic: ${topic} (${subject})`,
        `Target Level: ${effectiveMode}`,
        `Prior Accuracy: ${quizMatch ? `${quizMatch.accuracyPercent}%` : 'No quiz attempts yet'}`,
        `Student Question: ${question}`,
        contextText ? `\nRelevant Study Material:\n${contextText}` : '',
      ].join('\n'),
      schema: {
        type: 'object',
        properties: {
          explanation: { type: 'string' },
          analogies: { type: 'array', items: { type: 'string' } },
          steps: { type: 'array', items: { type: 'string' } },
          hints: { type: 'array', items: { type: 'string' } },
          practiceQuestions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                question: { type: 'string' },
                hint: { type: 'string' },
                answer: { type: 'string' },
              },
              required: ['question', 'hint', 'answer'],
            },
          },
        },
        required: ['explanation', 'analogies', 'steps', 'hints', 'practiceQuestions'],
      },
      thinkingLevel: 'low',
    });

    const nowIso = new Date().toISOString();
    const studentEntry = {
      id: makeId('tmsg'),
      role: 'student' as const,
      content: `[${topic}] ${question}`,
      mode,
      createdAt: nowIso,
    };
    const tutorEntry = {
      id: makeId('tmsg'),
      role: 'tutor' as const,
      content: ai.explanation,
      mode: effectiveMode,
      adjustedReason,
      analogies: ai.analogies ?? [],
      steps: ai.steps ?? [],
      hints: ai.hints ?? [],
      practiceQuestions: ai.practiceQuestions ?? [],
      citations,
      createdAt: new Date(Date.now() + 10).toISOString(),
    };

    const nextMastery = {
      ...state.topicMastery,
      [topicKey]: {
        topicKey,
        topic,
        subject,
        currentDifficulty: effectiveMode,
        understandingScore: prevMastery?.understandingScore ?? (quizMatch?.accuracyPercent ?? 55),
        sessionsCount: (prevMastery?.sessionsCount ?? 0) + 1,
        correctPracticeCount: prevMastery?.correctPracticeCount ?? 0,
        totalPracticeCount: prevMastery?.totalPracticeCount ?? 0,
        lastPracticedAt: nowIso,
      },
    };

    const saved = saveTutorState({
      ...state,
      history: [...state.history, studentEntry, tutorEntry],
      topicMastery: nextMastery,
    });

    res.json({
      entry: tutorEntry,
      effectiveMode,
      adjustedReason,
      topicMastery: Object.values(saved.topicMastery).sort((a, b) =>
        b.lastPracticedAt.localeCompare(a.lastPracticedAt),
      ),
    });
  } catch (err) {
    const { status, message } = formatGeminiError(err);
    res.status(status).json({ error: message });
  }
});

const tutorMasterySchema = z.object({
  topic: z.string().trim().min(1).max(160),
  subject: z.string().trim().max(80).optional(),
  practiceCorrect: z.boolean().optional(),
  understandingScore: z.number().min(0).max(100).optional(),
});

intelligenceRouter.post('/tutor/mastery', (req: AuthedRequest, res) => {
  const parsed = tutorMasterySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid mastery update.' });
    return;
  }
  const state = getTutorState(req.user!.uid);
  const topicKey = normalizeTopicKey(parsed.data.topic) || 'general';
  const prev = state.topicMastery[topicKey];
  const totalPractice = (prev?.totalPracticeCount ?? 0) + (parsed.data.practiceCorrect !== undefined ? 1 : 0);
  const correctPractice =
    (prev?.correctPracticeCount ?? 0) + (parsed.data.practiceCorrect === true ? 1 : 0);

  let nextScore = prev?.understandingScore ?? 50;
  if (parsed.data.understandingScore !== undefined) {
    nextScore = Math.round(parsed.data.understandingScore);
  } else if (parsed.data.practiceCorrect !== undefined) {
    nextScore = Math.max(0, Math.min(100, nextScore + (parsed.data.practiceCorrect ? 10 : -8)));
  }

  let nextDiff: Difficulty = prev?.currentDifficulty ?? 'intermediate';
  if (nextScore >= 80) nextDiff = 'advanced';
  else if (nextScore < 45) nextDiff = 'beginner';
  else nextDiff = 'intermediate';

  const nowIso = new Date().toISOString();
  state.topicMastery[topicKey] = {
    topicKey,
    topic: parsed.data.topic,
    subject: parsed.data.subject ?? prev?.subject ?? 'General',
    currentDifficulty: nextDiff,
    understandingScore: nextScore,
    sessionsCount: prev?.sessionsCount ?? 1,
    correctPracticeCount: correctPractice,
    totalPracticeCount: totalPractice,
    lastPracticedAt: nowIso,
  };
  saveTutorState(state);
  res.json({
    mastery: state.topicMastery[topicKey],
    topicMastery: Object.values(state.topicMastery).sort((a, b) =>
      b.lastPracticedAt.localeCompare(a.lastPracticedAt),
    ),
  });
});

// ============================================================
// 3. WEAK TOPIC ANALYSIS
// ============================================================
intelligenceRouter.get('/weak-topics', (req: AuthedRequest, res) => {
  const analysis = computeAndSnapshotWeakTopics(req.user!.uid);
  res.json(analysis);
});

// ============================================================
// 4. REVISION CENTRE / SM-2 SPACED REPETITION
// ============================================================
intelligenceRouter.get('/revision', (req: AuthedRequest, res) => {
  const userId = req.user!.uid;
  const cards = listStoredFlashcards(userId);
  const schedules = listCardSchedules(userId);
  const logs = listRevisionLogs(userId, 100);
  res.json(buildRevisionOverview(userId, cards, schedules, logs));
});

const reviewCardSchema = z.object({
  cardId: z.string().trim().min(1).max(128),
  topic: z.string().trim().max(160).optional(),
  setId: z.string().trim().max(128).optional(),
  rating: z.enum(['again', 'hard', 'good', 'easy']),
});

intelligenceRouter.post('/revision/review', (req: AuthedRequest, res) => {
  const parsed = reviewCardSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid flashcard review payload.' });
    return;
  }
  const userId = req.user!.uid;
  const { cardId, rating, setId } = parsed.data;
  const card = listStoredFlashcards(userId).find((c) => c.cardId === cardId);
  const topic = parsed.data.topic || card?.topic || 'General';

  const prev = getCardSchedule(userId, cardId);
  const prevInterval = prev?.intervalDays ?? 0;
  const now = new Date();
  const next = computeSm2NextState(prev, rating as ReviewRating, now);

  const savedSchedule = saveCardSchedule({
    cardId,
    userId,
    setId: setId ?? card?.setId,
    topic,
    easeFactor: next.easeFactor,
    intervalDays: next.intervalDays,
    repetitions: next.repetitions,
    lapses: next.lapses,
    dueDate: next.dueDate,
    lastReviewedAt: now.toISOString(),
    lastRating: rating as ReviewRating,
    updatedAt: now.toISOString(),
  });

  const log = saveRevisionLog({
    logId: makeId('rev'),
    userId,
    cardId,
    topic,
    rating: rating as ReviewRating,
    previousIntervalDays: prevInterval,
    nextIntervalDays: next.intervalDays,
    easeFactor: next.easeFactor,
    reviewedAt: now.toISOString(),
  });

  res.json({ schedule: savedSchedule, log });
});

// ============================================================
// 5. AI STUDY PLANNER
// ============================================================
intelligenceRouter.get('/planner', (req: AuthedRequest, res) => {
  const userId = req.user!.uid;
  const tasks = listPlannerTasks(userId);
  const todayYmd = todayDateString();
  const todayTasks = tasks.filter((t) => t.scheduledDate === todayYmd);
  const overdueTasks = tasks.filter((t) => !t.completed && t.scheduledDate < todayYmd);

  // Weekly window (today through +6 days)
  const d = new Date(`${todayYmd}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + 6);
  const weekEnd = d.toISOString().slice(0, 10);
  const weekTasks = tasks.filter((t) => t.scheduledDate >= todayYmd && t.scheduledDate <= weekEnd);

  res.json({
    tasks,
    stats: {
      todayTotal: todayTasks.length,
      todayCompleted: todayTasks.filter((t) => t.completed).length,
      weekTotal: weekTasks.length,
      weekCompleted: weekTasks.filter((t) => t.completed).length,
      overdueCount: overdueTasks.length,
      totalMinutesScheduledToday: todayTasks.reduce((s, t) => s + t.durationMinutes, 0),
    },
  });
});

const createTaskSchema = z.object({
  title: z.string().trim().min(2).max(160),
  subject: z.string().trim().min(1).max(80),
  topic: z.string().trim().max(120).optional(),
  kind: z.enum(['study', 'revision', 'practice_test']).default('study'),
  priority: z.enum(['low', 'medium', 'high', 'critical']).default('medium'),
  scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: z.string().regex(/^\d{2}:\d{2}$/).default('18:00'),
  durationMinutes: z.number().int().min(10).max(360).default(45),
  notes: z.string().max(400).optional(),
});

intelligenceRouter.post('/planner/tasks', (req: AuthedRequest, res) => {
  const parsed = createTaskSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid study task payload.' });
    return;
  }
  const nowIso = new Date().toISOString();
  const task: StudyPlanTask = {
    taskId: makeId('pt'),
    userId: req.user!.uid,
    title: parsed.data.title,
    subject: parsed.data.subject,
    topic: parsed.data.topic || parsed.data.title,
    kind: parsed.data.kind,
    priority: parsed.data.priority,
    scheduledDate: parsed.data.scheduledDate,
    startTime: parsed.data.startTime,
    durationMinutes: parsed.data.durationMinutes,
    completed: false,
    rescheduledCount: 0,
    notes: parsed.data.notes,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  res.json({ task: savePlannerTask(task) });
});

const updateTaskSchema = z.object({
  title: z.string().trim().min(2).max(160).optional(),
  subject: z.string().trim().min(1).max(80).optional(),
  topic: z.string().trim().max(120).optional(),
  kind: z.enum(['study', 'revision', 'practice_test']).optional(),
  priority: z.enum(['low', 'medium', 'high', 'critical']).optional(),
  scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  startTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  durationMinutes: z.number().int().min(10).max(360).optional(),
  completed: z.boolean().optional(),
  notes: z.string().max(400).optional(),
});

intelligenceRouter.put('/planner/tasks/:taskId', (req: AuthedRequest, res) => {
  const taskId = String(req.params.taskId ?? '').trim();
  if (!isValidId(taskId)) {
    res.status(400).json({ error: 'Invalid task ID.' });
    return;
  }
  const existing = getPlannerTask(req.user!.uid, taskId);
  if (!existing) {
    res.status(404).json({ error: 'Study task not found.' });
    return;
  }
  const parsed = updateTaskSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid task update payload.' });
    return;
  }
  const nextCompleted = parsed.data.completed ?? existing.completed;
  const saved = savePlannerTask({
    ...existing,
    ...parsed.data,
    completed: nextCompleted,
    completedAt:
      nextCompleted && !existing.completed
        ? new Date().toISOString()
        : nextCompleted
          ? existing.completedAt
          : undefined,
  });
  res.json({ task: saved });
});

intelligenceRouter.delete('/planner/tasks/:taskId', (req: AuthedRequest, res) => {
  const taskId = String(req.params.taskId ?? '').trim();
  if (!isValidId(taskId) || !deletePlannerTask(req.user!.uid, taskId)) {
    res.status(404).json({ error: 'Study task not found.' });
    return;
  }
  res.json({ deleted: true, taskId });
});

intelligenceRouter.post('/planner/reschedule', (req: AuthedRequest, res) => {
  const profile = getLearningProfile(req.user!.uid);
  const dailyHours =
    typeof req.body?.dailyHours === 'number'
      ? Math.max(0.5, Math.min(16, req.body.dailyHours))
      : profile.dailyHours;
  const result = autoRescheduleOverdueTasks(req.user!.uid, dailyHours);
  res.json(result);
});

const generatePlanSchema = z.object({
  subjects: z.array(z.string().trim().min(1).max(80)).min(1).max(8),
  dailyHours: z.number().min(0.5).max(14),
  examDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  goals: z.string().trim().max(300).optional(),
  days: z.number().int().min(3).max(14).default(7),
});

intelligenceRouter.post('/planner/generate', async (req: AuthedRequest, res) => {
  const parsed = generatePlanSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please specify subjects and valid daily study hours.' });
    return;
  }
  const userId = req.user!.uid;
  const { subjects, dailyHours, examDate, goals = '', days } = parsed.data;
  const weak = computeAndSnapshotWeakTopics(userId);
  const todayYmd = todayDateString();
  const weakNames = weak.topics
    .filter((t) => t.level === 'critical' || t.level === 'needs_improvement')
    .slice(0, 6)
    .map((t) => `${t.topic} (${t.accuracyPercent}%)`);

  try {
    const ai = await generateStructuredJson<{
      tasks: Array<{
        dayOffset: number;
        title: string;
        subject: string;
        topic: string;
        kind: PlannerTaskKind;
        priority: PlannerPriority;
        startTime: string;
        durationMinutes: number;
        notes: string;
      }>;
    }>({
      systemInstruction: `Generate a balanced ${days}-day academic study schedule respecting the student's daily study hour cap (${dailyHours}h/day). Mix study sessions, revision sessions, and practice tests. Prioritize weak or difficult topics earlier in the week. Use HH:MM 24-hour times.`,
      prompt: [
        `Start Date: ${todayYmd} (dayOffset 0..${days - 1})`,
        `Subjects: ${subjects.join(', ')}`,
        `Daily Hours Budget: ${dailyHours}`,
        `Target Exam Date: ${examDate || 'Not specified'}`,
        `Goals: ${goals || 'Master syllabus and improve accuracy'}`,
        `Weak Topics to Prioritize: ${weakNames.join(', ') || 'None recorded yet'}`,
      ].join('\n'),
      schema: {
        type: 'object',
        properties: {
          tasks: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                dayOffset: { type: 'integer' },
                title: { type: 'string' },
                subject: { type: 'string' },
                topic: { type: 'string' },
                kind: { type: 'string', enum: ['study', 'revision', 'practice_test'] },
                priority: { type: 'string', enum: ['low', 'medium', 'high', 'critical'] },
                startTime: { type: 'string' },
                durationMinutes: { type: 'integer' },
                notes: { type: 'string' },
              },
              required: ['dayOffset', 'title', 'subject', 'topic', 'kind', 'priority', 'startTime', 'durationMinutes', 'notes'],
            },
          },
        },
        required: ['tasks'],
      },
      thinkingLevel: 'low',
    });

    const baseDate = new Date(`${todayYmd}T00:00:00.000Z`);
    const nowIso = new Date().toISOString();
    const created: StudyPlanTask[] = (ai.tasks ?? []).slice(0, 28).map((t) => {
      const offset = Math.max(0, Math.min(days - 1, t.dayOffset || 0));
      const d = new Date(baseDate);
      d.setUTCDate(d.getUTCDate() + offset);
      const validTime = /^\d{2}:\d{2}$/.test(t.startTime) ? t.startTime : '18:00';
      return {
        taskId: makeId('pt'),
        userId,
        title: t.title.trim(),
        subject: t.subject.trim() || subjects[0],
        topic: (t.topic || t.title).trim(),
        kind: t.kind || 'study',
        priority: t.priority || 'medium',
        scheduledDate: d.toISOString().slice(0, 10),
        startTime: validTime,
        durationMinutes: Math.max(20, Math.min(240, t.durationMinutes || 45)),
        completed: false,
        rescheduledCount: 0,
        notes: t.notes?.trim(),
        createdAt: nowIso,
        updatedAt: nowIso,
      };
    });

    savePlannerTasksBatch(created);
    res.json({ createdCount: created.length, tasks: listPlannerTasks(userId) });
  } catch (err) {
    const { status, message } = formatGeminiError(err);
    res.status(status).json({ error: message });
  }
});

// ============================================================
// 6. EXAM PREPARATION MODE
// ============================================================
intelligenceRouter.get('/exams', (req: AuthedRequest, res) => {
  const userId = req.user!.uid;
  const weak = computeAndSnapshotWeakTopics(userId);
  const exams = listExamPlans(userId).map((exam) => ({
    ...exam,
    readiness: computeExamReadiness(exam, weak.topics),
  }));
  res.json({ exams });
});

const generateExamSchema = z.object({
  title: z.string().trim().min(2).max(140),
  subject: z.string().trim().min(2).max(80),
  examDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  syllabusDocIds: z.array(z.string()).max(8).default([]),
  pyqDocIds: z.array(z.string()).max(8).default([]),
  syllabusText: z.string().max(12000).optional(),
});

const EXAM_DISCLAIMER =
  'Priority rankings and practice questions are evidence-based study aids derived from your syllabus and study materials. They do not predict or guarantee actual exam questions.';

intelligenceRouter.post('/exams/generate', async (req: AuthedRequest, res) => {
  const parsed = generateExamSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter exam title, subject, and exam date.' });
    return;
  }
  const userId = req.user!.uid;
  const { title, subject, examDate, syllabusDocIds, pyqDocIds, syllabusText = '' } = parsed.data;
  const allDocIds = Array.from(new Set([...syllabusDocIds, ...pyqDocIds]));
  const { chunks, validDocIds } = getReadyDocChunks(userId, allDocIds, 18);

  if (chunks.length === 0 && syllabusText.trim().length < 20) {
    res.status(400).json({
      error: 'Please select at least one indexed syllabus/reference document or paste syllabus text.',
    });
    return;
  }

  try {
    const context = chunks.length > 0 ? buildExcerptContext(chunks, 9000) : '';
    const pyqCount = pyqDocIds.length;

    const ai = await generateStructuredJson<{
      chapters: Array<{
        chapterName: string;
        weightNote: string;
        topics: Array<{
          topic: string;
          priority: 'high' | 'medium' | 'low';
          priorityReason: string;
          practiceQuestions: Array<{
            question: string;
            answerOutline: string;
            marks: number;
          }>;
        }>;
      }>;
    }>({
      systemInstruction: `You are an academic exam preparation strategist. Extract chapters and topics from the syllabus and materials, assign evidence-based revision priorities (high/medium/low) with transparent reasoning (e.g., recurring concepts in previous-year papers or foundational prerequisites), and create original practice questions with answer outlines. NEVER claim these questions are guaranteed to appear on the real exam.`,
      prompt: [
        `Exam Title: ${title}`,
        `Subject: ${subject}`,
        `Exam Date: ${examDate}`,
        `Previous-Year Question Papers Attached: ${pyqCount}`,
        syllabusText.trim() ? `\nPasted Syllabus:\n${syllabusText.trim()}` : '',
        context ? `\nUploaded Material Excerpts:\n${context}` : '',
      ].join('\n'),
      schema: {
        type: 'object',
        properties: {
          chapters: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                chapterName: { type: 'string' },
                weightNote: { type: 'string' },
                topics: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      topic: { type: 'string' },
                      priority: { type: 'string', enum: ['high', 'medium', 'low'] },
                      priorityReason: { type: 'string' },
                      practiceQuestions: {
                        type: 'array',
                        items: {
                          type: 'object',
                          properties: {
                            question: { type: 'string' },
                            answerOutline: { type: 'string' },
                            marks: { type: 'integer' },
                          },
                          required: ['question', 'answerOutline', 'marks'],
                        },
                      },
                    },
                    required: ['topic', 'priority', 'priorityReason', 'practiceQuestions'],
                  },
                },
              },
              required: ['chapterName', 'weightNote', 'topics'],
            },
          },
        },
        required: ['chapters'],
      },
      thinkingLevel: 'low',
    });

    const nowIso = new Date().toISOString();
    const plan: ExamPlan = {
      examId: makeId('exam'),
      userId,
      title,
      subject,
      examDate,
      syllabusDocIds: syllabusDocIds.filter((id) => validDocIds.includes(id)),
      pyqDocIds: pyqDocIds.filter((id) => validDocIds.includes(id)),
      syllabusTextPreview: syllabusText.trim().slice(0, 300) || undefined,
      chapters: (ai.chapters ?? []).map((ch) => ({
        chapterName: ch.chapterName.trim(),
        weightNote: ch.weightNote.trim(),
        topics: (ch.topics ?? []).map((t) => ({
          topicId: makeId('et'),
          chapter: ch.chapterName.trim(),
          topic: t.topic.trim(),
          priority: t.priority,
          priorityReason: t.priorityReason.trim(),
          completed: false,
          practiceQuestions: (t.practiceQuestions ?? []).map((pq) => ({
            question: pq.question.trim(),
            answerOutline: pq.answerOutline.trim(),
            marks: Math.max(1, Math.min(20, pq.marks || 5)),
            topic: t.topic.trim(),
          })),
        })),
      })),
      mockResults: [],
      disclaimer: EXAM_DISCLAIMER,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const saved = saveExamPlan(plan);
    const weak = computeAndSnapshotWeakTopics(userId);
    res.json({
      exam: {
        ...saved,
        readiness: computeExamReadiness(saved, weak.topics),
      },
    });
  } catch (err) {
    const { status, message } = formatGeminiError(err);
    res.status(status).json({ error: message });
  }
});

const updateExamSchema = z.object({
  topicId: z.string().optional(),
  completed: z.boolean().optional(),
  examDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

intelligenceRouter.put('/exams/:examId', (req: AuthedRequest, res) => {
  const examId = String(req.params.examId ?? '').trim();
  if (!isValidId(examId)) {
    res.status(400).json({ error: 'Invalid exam ID.' });
    return;
  }
  const existing = getExamPlan(req.user!.uid, examId);
  if (!existing) {
    res.status(404).json({ error: 'Exam plan not found.' });
    return;
  }
  const parsed = updateExamSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid exam update payload.' });
    return;
  }

  const nextChapters = structuredClone(existing.chapters);
  if (parsed.data.topicId && parsed.data.completed !== undefined) {
    for (const ch of nextChapters) {
      for (const t of ch.topics) {
        if (t.topicId === parsed.data.topicId) {
          t.completed = parsed.data.completed;
        }
      }
    }
  }

  const saved = saveExamPlan({
    ...existing,
    examDate: parsed.data.examDate ?? existing.examDate,
    chapters: nextChapters,
  });
  const weak = computeAndSnapshotWeakTopics(req.user!.uid);
  res.json({ exam: { ...saved, readiness: computeExamReadiness(saved, weak.topics) } });
});

const recordMockSchema = z.object({
  title: z.string().trim().min(1).max(120),
  totalQuestions: z.number().int().min(1).max(200),
  correctAnswers: z.number().int().min(0).max(200),
  weakTopics: z.array(z.string().trim().max(120)).max(15).default([]),
});

intelligenceRouter.post('/exams/:examId/mock', (req: AuthedRequest, res) => {
  const examId = String(req.params.examId ?? '').trim();
  if (!isValidId(examId)) {
    res.status(400).json({ error: 'Invalid exam ID.' });
    return;
  }
  const existing = getExamPlan(req.user!.uid, examId);
  if (!existing) {
    res.status(404).json({ error: 'Exam plan not found.' });
    return;
  }
  const parsed = recordMockSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid mock exam result payload.' });
    return;
  }
  const correct = Math.min(parsed.data.correctAnswers, parsed.data.totalQuestions);
  const scorePercent = Math.round((correct / parsed.data.totalQuestions) * 100);
  const saved = saveExamPlan({
    ...existing,
    mockResults: [
      {
        mockId: makeId('mock'),
        title: parsed.data.title,
        totalQuestions: parsed.data.totalQuestions,
        correctAnswers: correct,
        scorePercent,
        weakTopics: parsed.data.weakTopics,
        takenAt: new Date().toISOString(),
      },
      ...existing.mockResults,
    ].slice(0, 20),
  });
  const weak = computeAndSnapshotWeakTopics(req.user!.uid);
  res.json({ exam: { ...saved, readiness: computeExamReadiness(saved, weak.topics) } });
});

intelligenceRouter.delete('/exams/:examId', (req: AuthedRequest, res) => {
  const examId = String(req.params.examId ?? '').trim();
  if (!isValidId(examId) || !deleteExamPlan(req.user!.uid, examId)) {
    res.status(404).json({ error: 'Exam plan not found.' });
    return;
  }
  res.json({ deleted: true, examId });
});

// ============================================================
// 7. AI DOUBT SOLVER (Text + Image/Screenshot + PDF Citations)
// ============================================================
intelligenceRouter.get('/doubts', (req: AuthedRequest, res) => {
  res.json({ doubts: listDoubts(req.user!.uid) });
});

const MODE_INSTRUCTIONS: Record<DoubtMode, string> = {
  simple: 'Give a crisp, beginner-friendly explanation using plain everyday language.',
  detailed: 'Give a comprehensive, structured academic explanation covering core principles and nuances.',
  step_by_step: 'Break down the solution into clear numbered steps showing every reasoning leap.',
  example_based: 'Teach through concrete, worked real-world and numerical examples.',
  exam_oriented: 'Format as a high-scoring university exam answer with key terms, definitions, formulas, and scoring tips.',
};

intelligenceRouter.post(
  '/doubts/solve',
  (req, res, next) => {
    const contentType = req.headers['content-type'] || '';
    if (contentType.includes('multipart/form-data')) {
      doubtImageUpload.single('image')(req, res, (err) => {
        if (err) {
          res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid image upload.' });
          return;
        }
        next();
      });
    } else {
      next();
    }
  },
  async (req: AuthedRequest, res) => {
    const userId = req.user!.uid;
    const rawQuestion = String(req.body?.question ?? '').trim();
    const mode = (['simple', 'detailed', 'step_by_step', 'example_based', 'exam_oriented'].includes(
      String(req.body?.mode ?? ''),
    )
      ? String(req.body.mode)
      : 'step_by_step') as DoubtMode;

    let documentIds: string[] = [];
    if (Array.isArray(req.body?.documentIds)) {
      documentIds = req.body.documentIds.map((id: unknown) => String(id).trim()).filter(Boolean);
    } else if (typeof req.body?.documentIds === 'string' && req.body.documentIds.trim()) {
      try {
        const parsedIds = JSON.parse(req.body.documentIds);
        if (Array.isArray(parsedIds)) {
          documentIds = parsedIds.map((id: unknown) => String(id).trim()).filter(Boolean);
        }
      } catch {
        documentIds = req.body.documentIds.split(',').map((s: string) => s.trim()).filter(Boolean);
      }
    }

    const file = (req as express.Request & { file?: Express.Multer.File }).file;
    if (!rawQuestion && !file) {
      res.status(400).json({ error: 'Please enter a doubt question or upload an image/screenshot.' });
      return;
    }

    try {
      let citations: DoubtEntry['citations'] = [];
      let contextText = '';
      const userDocs = listUserDocuments(userId).filter(
        (d) => d.status === 'ready' && d.chunkCount > 0,
      );
      const scopeIds =
        documentIds.length > 0
          ? userDocs.filter((d) => documentIds.includes(d.documentId)).map((d) => d.documentId)
          : userDocs.map((d) => d.documentId);

      if (rawQuestion && scopeIds.length > 0) {
        const qEmb = await embedQuery(rawQuestion);
        const hits = searchUserChunks({
          userId,
          queryText: rawQuestion,
          queryEmbedding: qEmb,
          documentIds: scopeIds,
          topK: 5,
        });
        if (hits.length > 0) {
          contextText = buildExcerptContext(
            hits.map((h) => h.chunk),
            7000,
          );
          citations = hits.map((h) => ({
            documentId: h.chunk.documentId,
            fileName: h.chunk.fileName,
            pageNumber: h.chunk.pageNumber,
            unitLabel: h.chunk.unitLabel,
            snippet: h.chunk.text.trim().slice(0, 180),
          }));
        }
      }

      const schema = {
        type: 'object',
        properties: {
          topic: { type: 'string' },
          answer: { type: 'string' },
          steps: { type: 'array', items: { type: 'string' } },
          formulas: { type: 'array', items: { type: 'string' } },
          examples: { type: 'array', items: { type: 'string' } },
          examTips: { type: 'array', items: { type: 'string' } },
        },
        required: ['topic', 'answer', 'steps', 'formulas', 'examples', 'examTips'],
      };

      const systemInstruction = `You are an expert university Doubt Solver. ${MODE_INSTRUCTIONS[mode]} Identify the exact academic topic. Provide formulas if applicable, worked examples, step-by-step reasoning, and exam tips. Cite facts faithfully from attached study excerpts when provided, without fabricating page numbers.`;
      const prompt = [
        `Question: ${rawQuestion || 'Solve and explain the question shown in the attached image completely.'}`,
        `Explanation Mode: ${mode}`,
        contextText ? `\nRelevant Excerpts from Uploaded Documents:\n${contextText}` : '',
      ].join('\n');

      const ai = file
        ? await generateMultimodalStructuredJson<{
            topic: string;
            answer: string;
            steps: string[];
            formulas: string[];
            examples: string[];
            examTips: string[];
          }>({
            systemInstruction,
            mediaType: 'image',
            mimeType: file.mimetype || 'image/png',
            base64Data: file.buffer.toString('base64'),
            prompt,
            schema,
            thinkingLevel: 'low',
          })
        : await generateStructuredJson<{
            topic: string;
            answer: string;
            steps: string[];
            formulas: string[];
            examples: string[];
            examTips: string[];
          }>({
            systemInstruction,
            prompt,
            schema,
            thinkingLevel: 'low',
          });

      const nowIso = new Date().toISOString();
      const doubt: DoubtEntry = {
        doubtId: makeId('dbt'),
        userId,
        question: rawQuestion || `Image doubt (${file?.originalname ?? 'screenshot'})`,
        topic: (ai.topic || 'General').trim(),
        mode,
        documentIds: scopeIds,
        hasImage: Boolean(file),
        imageName: file?.originalname,
        answer: (ai.answer || '').trim(),
        steps: ai.steps ?? [],
        formulas: ai.formulas ?? [],
        examples: ai.examples ?? [],
        examTips: ai.examTips ?? [],
        citations,
        followUps: [],
        bookmarked: false,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      res.json({ doubt: saveDoubt(doubt) });
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  },
);

const updateDoubtSchema = z.object({
  bookmarked: z.boolean().optional(),
  followUpQuestion: z.string().trim().min(2).max(1000).optional(),
});

intelligenceRouter.put('/doubts/:doubtId', async (req: AuthedRequest, res) => {
  const doubtId = String(req.params.doubtId ?? '').trim();
  if (!isValidId(doubtId)) {
    res.status(400).json({ error: 'Invalid doubt ID.' });
    return;
  }
  const existing = getDoubt(req.user!.uid, doubtId);
  if (!existing) {
    res.status(404).json({ error: 'Doubt not found.' });
    return;
  }
  const parsed = updateDoubtSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid doubt update payload.' });
    return;
  }

  const nextBookmarked = parsed.data.bookmarked ?? existing.bookmarked;
  let nextFollowUps = existing.followUps;

  if (parsed.data.followUpQuestion) {
    try {
      const ai = await generateStructuredJson<{ answer: string }>({
        systemInstruction:
          'You are a helpful academic doubt solver continuing a conversation. Answer the follow-up question clearly, concisely, and accurately in context of the original doubt.',
        prompt: [
          `Topic: ${existing.topic}`,
          `Original Question: ${existing.question}`,
          `Original Answer Summary: ${existing.answer.slice(0, 1200)}`,
          `Follow-up Question: ${parsed.data.followUpQuestion}`,
        ].join('\n'),
        schema: {
          type: 'object',
          properties: { answer: { type: 'string' } },
          required: ['answer'],
        },
        thinkingLevel: 'low',
      });
      nextFollowUps = [
        ...existing.followUps,
        {
          id: makeId('fu'),
          question: parsed.data.followUpQuestion,
          answer: ai.answer.trim(),
          createdAt: new Date().toISOString(),
        },
      ];
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
      return;
    }
  }

  const saved = saveDoubt({
    ...existing,
    bookmarked: nextBookmarked,
    followUps: nextFollowUps,
  });
  res.json({ doubt: saved });
});

intelligenceRouter.delete('/doubts/:doubtId', (req: AuthedRequest, res) => {
  const doubtId = String(req.params.doubtId ?? '').trim();
  if (!isValidId(doubtId) || !deleteDoubt(req.user!.uid, doubtId)) {
    res.status(404).json({ error: 'Doubt not found.' });
    return;
  }
  res.json({ deleted: true, doubtId });
});

// ============================================================
// 8. LEARNING GAP ANALYSIS (Syllabus vs Real Activity)
// ============================================================
intelligenceRouter.get('/gaps', (req: AuthedRequest, res) => {
  const userId = req.user!.uid;
  const reports = listSyllabusReports(userId);
  const quizResults = listStoredQuizResults(userId);
  const flashcards = listStoredFlashcards(userId);
  const cardSchedules = listCardSchedules(userId);
  const tutorState = getTutorState(userId);
  const learningPaths = listLearningPaths(userId);

  const result = computeLearningGapAnalysisFromData({
    reports,
    quizResults,
    flashcards,
    cardSchedules,
    tutorMastery: tutorState.topicMastery,
    learningPaths,
  });
  res.json(result);
});

const extractGapSchema = z.object({
  subject: z.string().trim().min(2).max(100),
  documentIds: z.array(z.string()).max(6).default([]),
  syllabusText: z.string().max(15000).optional(),
});

intelligenceRouter.post('/gaps/extract', async (req: AuthedRequest, res) => {
  const parsed = extractGapSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid subject name.' });
    return;
  }
  const userId = req.user!.uid;
  const { subject, documentIds, syllabusText = '' } = parsed.data;
  const { chunks, docNames, validDocIds } = getReadyDocChunks(userId, documentIds, 20);

  if (chunks.length === 0 && syllabusText.trim().length < 20) {
    res.status(400).json({
      error: 'Please select an uploaded syllabus document or paste syllabus text to analyze learning gaps.',
    });
    return;
  }

  try {
    const context = chunks.length > 0 ? buildExcerptContext(chunks, 10000) : '';
    const ai = await generateStructuredJson<{
      units: Array<{
        unitName: string;
        chapters: Array<{
          chapterName: string;
          topics: Array<{ topic: string; keywords: string[] }>;
        }>;
      }>;
    }>({
      systemInstruction:
        'Extract the syllabus hierarchy (units -> chapters -> topics) strictly from the provided text. Include 2-4 concise matching keywords per topic for accurate matching against quiz/flashcard records.',
      prompt: [
        `Subject: ${subject}`,
        syllabusText.trim() ? `\nPasted Syllabus:\n${syllabusText.trim()}` : '',
        context ? `\nUploaded Syllabus Excerpts:\n${context}` : '',
      ].join('\n'),
      schema: {
        type: 'object',
        properties: {
          units: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                unitName: { type: 'string' },
                chapters: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      chapterName: { type: 'string' },
                      topics: {
                        type: 'array',
                        items: {
                          type: 'object',
                          properties: {
                            topic: { type: 'string' },
                            keywords: { type: 'array', items: { type: 'string' } },
                          },
                          required: ['topic', 'keywords'],
                        },
                      },
                    },
                    required: ['chapterName', 'topics'],
                  },
                },
              },
              required: ['unitName', 'chapters'],
            },
          },
        },
        required: ['units'],
      },
      thinkingLevel: 'low',
    });

    const nowIso = new Date().toISOString();
    const report: SyllabusReport = {
      reportId: makeId('gap'),
      userId,
      subject,
      sourceDocIds: validDocIds,
      sourceDocNames: docNames.length > 0 ? docNames : ['Pasted Syllabus'],
      units: (ai.units ?? []).map((u) => ({
        unitName: u.unitName.trim(),
        chapters: (u.chapters ?? []).map((ch) => ({
          chapterName: ch.chapterName.trim(),
          topics: (ch.topics ?? []).map((t) => ({
            topicId: makeId('gt'),
            topic: t.topic.trim(),
            keywords: (t.keywords ?? []).slice(0, 6).map((k) => k.trim()),
          })),
        })),
      })),
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    saveSyllabusReport(report);

    // Return live freshly evaluated gap report (never marks topics completed just because doc exists)
    const evaluated = computeLearningGapAnalysisFromData({
      reports: listSyllabusReports(userId),
      quizResults: listStoredQuizResults(userId),
      flashcards: listStoredFlashcards(userId),
      cardSchedules: listCardSchedules(userId),
      tutorMastery: getTutorState(userId).topicMastery,
      learningPaths: listLearningPaths(userId),
    });
    res.json(evaluated);
  } catch (err) {
    const { status, message } = formatGeminiError(err);
    res.status(status).json({ error: message });
  }
});

intelligenceRouter.delete('/gaps/:reportId', (req: AuthedRequest, res) => {
  const reportId = String(req.params.reportId ?? '').trim();
  if (!isValidId(reportId) || !deleteSyllabusReport(req.user!.uid, reportId)) {
    res.status(404).json({ error: 'Syllabus gap report not found.' });
    return;
  }
  res.json({ deleted: true, reportId });
});
