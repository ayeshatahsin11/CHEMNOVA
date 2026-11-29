import VivaSession from '../../models/VivaSession.js'
import Assessment from '../../models/Assessment.js'
import AssessmentAttempt from '../../models/AssessmentAttempt.js'
import GameRound from '../../models/GameRound.js'
import AIConversation from '../../models/AIConversation.js'
import Bookmark from '../../models/Bookmark.js'
import { LEARNING_LIMITS as L } from '../../config/learning.js'
import { dayKey, lastDays, labelFor, currentStreak, longestStreak } from './dateUtils.js'

const round = Math.round
const mean = (list) => list.reduce((total, n) => total + n, 0) / list.length
const isNumber = (n) => typeof n === 'number' && Number.isFinite(n)
const shortSubject = (s) => String(s).replace(/ Chemistry$/, '')

export function emptyOverview() {
  return {
    stats: {
      vivas: 0,
      assessments: 0,
      games: 0,
      conversations: 0,
      bookmarks: 0,
      studyMinutes: 0,
      averageScore: null,
      bestScore: null,
      streak: 0,
      bestStreak: 0,
      activeDays: 0,
    },
    activity: [],
    subjects: [],
    overallChange: null,
    revision: [],
  }
}

// How much a series of scores moved: the average of the latest few against the average of the first few
function changeOf(scores) {
  if (scores.length < 2) return null
  const w = Math.min(3, Math.floor(scores.length / 2))
  return round(mean(scores.slice(-w)) - mean(scores.slice(0, w)))
}

// Caps one session's time, so a tab left open overnight cannot inflate the total
const capped = (expr, cap) => ({
  $let: { vars: { s: expr }, in: { $cond: [{ $gt: ['$$s', cap] }, cap, '$$s'] } },
})

const totals = (Model, match, seconds) =>
  Model.aggregate([{ $match: match }, { $group: { _id: null, n: { $sum: 1 }, sec: { $sum: seconds } } }])

export async function buildOverview(user, tz) {
  if (user.isGuest) return emptyOverview()

  const owner = { user: user._id }
  const today = dayKey(new Date(), tz)

  const [vivas, attempts, games, vivaTotal, attemptTotal, gameTotal, conversations, bookmarks] = await Promise.all([
    VivaSession.find({ ...owner, status: 'completed' })
      .select('subject score completedAt report.topicScores')
      .sort({ completedAt: -1 })
      .limit(300)
      .lean(),
    AssessmentAttempt.find({ ...owner, status: 'submitted' })
      .select('assessment score gradingStatus submittedAt report.topicScores')
      .sort({ submittedAt: -1 })
      .limit(300)
      .lean(),
    GameRound.find({ ...owner, status: 'finished' }).select('finishedAt').sort({ finishedAt: -1 }).limit(500).lean(),
    totals(VivaSession, { ...owner, status: 'completed' }, capped({ $ifNull: ['$report.durationSec', 0] }, 7200)),
    totals(AssessmentAttempt, { ...owner, status: 'submitted' }, capped({ $ifNull: ['$timeTakenSec', 0] }, 7200)),
    totals(GameRound, { ...owner, status: 'finished' }, capped({ $divide: [{ $ifNull: ['$durationMs', 0] }, 1000] }, 1800)),
    AIConversation.countDocuments({ ...owner, messageCount: { $gt: 0 } }),
    Bookmark.countDocuments(owner),
  ])

  const assessmentIds = [...new Set(attempts.map((a) => String(a.assessment)))]
  const assessments = assessmentIds.length
    ? await Assessment.find({ _id: { $in: assessmentIds } }).select('subject').lean()
    : []
  const subjectOf = new Map(assessments.map((a) => [String(a._id), a.subject]))

  // Only fully graded work is scored, oldest first
  const scored = [
    ...vivas
      .filter((v) => isNumber(v.score))
      .map((v) => ({ date: v.completedAt, subject: v.subject, score: v.score, kind: 'viva', topics: v.report?.topicScores ?? [] })),
    ...attempts
      .filter((a) => a.gradingStatus === 'complete' && isNumber(a.score) && subjectOf.has(String(a.assessment)))
      .map((a) => ({
        date: a.submittedAt,
        subject: subjectOf.get(String(a.assessment)),
        score: a.score,
        kind: 'assessment',
        topics: a.report?.topicScores ?? [],
      })),
  ].sort((a, b) => new Date(a.date) - new Date(b.date))

  // Activity and streaks count every finished session, including games
  const dates = [
    ...vivas.map((v) => v.completedAt),
    ...attempts.map((a) => a.submittedAt),
    ...games.map((g) => g.finishedAt),
  ]
    .filter(Boolean)
    .map((d) => dayKey(d, tz))

  const perDay = new Map()
  for (const key of dates) perDay.set(key, (perDay.get(key) ?? 0) + 1)

  const activity = dates.length
    ? lastDays(today, L.activityDays).map((key) => ({ label: labelFor(key), sessions: perDay.get(key) ?? 0 }))
    : []

  // Improvement per subject
  const bySubject = new Map()
  for (const s of scored) bySubject.set(s.subject, [...(bySubject.get(s.subject) ?? []), s])

  const subjects = [...bySubject]
    .map(([subject, items]) => {
      const scores = items.map((i) => i.score)
      return {
        subject,
        short: shortSubject(subject),
        sessions: items.length,
        average: round(mean(scores)),
        latest: round(scores[scores.length - 1]),
        change: changeOf(scores),
        points: items.slice(-L.trendPoints).map((i) => ({ date: i.date, score: round(i.score), kind: i.kind })),
      }
    })
    .sort((a, b) => b.sessions - a.sessions || a.subject.localeCompare(b.subject))

  // Weak topics across everything, weighted by how many questions each had
  const topics = new Map()
  for (const s of scored) {
    for (const t of s.topics) {
      if (!t?.name || !isNumber(t.score)) continue

      const weight = t.questions > 0 ? t.questions : 1
      const key = t.name.trim().toLowerCase()
      const entry = topics.get(key) ?? { name: t.name.trim(), total: 0, weight: 0, sessions: 0, subject: s.subject, last: s.date }

      entry.total += t.score * weight
      entry.weight += weight
      entry.sessions += 1
      entry.subject = s.subject // sessions run oldest to newest, so the latest one wins
      entry.last = s.date
      topics.set(key, entry)
    }
  }

  const revision = [...topics.values()]
    .map((t) => ({ name: t.name, score: round(t.total / t.weight), sessions: t.sessions, subject: t.subject, lastSeen: t.last }))
    .filter((t) => t.score < 60)
    .sort((a, b) => a.score - b.score || b.sessions - a.sessions)
    .slice(0, L.revisionTopics)

  const seconds = (vivaTotal[0]?.sec ?? 0) + (attemptTotal[0]?.sec ?? 0) + (gameTotal[0]?.sec ?? 0)
  const scores = scored.map((s) => s.score)

  return {
    stats: {
      vivas: vivaTotal[0]?.n ?? 0,
      assessments: attemptTotal[0]?.n ?? 0,
      games: gameTotal[0]?.n ?? 0,
      conversations,
      bookmarks,
      studyMinutes: round(seconds / 60),
      averageScore: scores.length ? round(mean(scores)) : null,
      bestScore: scores.length ? round(Math.max(...scores)) : null,
      streak: currentStreak(dates, today),
      bestStreak: longestStreak(dates),
      activeDays: new Set(dates).size,
    },
    activity,
    subjects,
    overallChange: changeOf(scores),
    revision,
  }
}

// Finished vivas and assessments together, newest first, a page at a time
export async function buildHistory(user, { type, subject, before, limit }) {
  if (user.isGuest) return { items: [], hasMore: false, nextBefore: null }

  const parsed = before ? new Date(before) : null
  const cutoff = parsed && !Number.isNaN(parsed.getTime()) ? parsed : new Date(Date.now() + 60_000)
  const take = limit + 1

  const wantViva = type !== 'assessment'
  const wantAssessment = type !== 'viva'

  let assessmentFilter = {}
  if (wantAssessment && subject) {
    const ids = await Assessment.find({ user: user._id, subject }).select('_id').lean()
    assessmentFilter = { assessment: { $in: ids.map((a) => a._id) } }
  }

  const [vivas, attempts] = await Promise.all([
    wantViva
      ? VivaSession.find({ user: user._id, status: 'completed', completedAt: { $lt: cutoff }, ...(subject && { subject }) })
          .select('subject topic level difficulty mode totalQuestions score completedAt report.durationSec report.answered report.skipped')
          .sort({ completedAt: -1 })
          .limit(take)
          .lean()
      : [],
    wantAssessment
      ? AssessmentAttempt.find({ user: user._id, status: 'submitted', submittedAt: { $lt: cutoff }, ...assessmentFilter })
          .select('assessment score gradingStatus submittedAt timeTakenSec timedOut')
          .sort({ submittedAt: -1 })
          .limit(take)
          .lean()
      : [],
  ])

  const ids = [...new Set(attempts.map((a) => String(a.assessment)))]
  const found = ids.length
    ? await Assessment.find({ _id: { $in: ids } }).select('title subject level difficulty questionCount').lean()
    : []
  const assessmentById = new Map(found.map((a) => [String(a._id), a]))

  const items = [
    ...vivas.map((v) => ({
      id: String(v._id),
      type: 'viva',
      title: v.topic ? `${v.subject}: ${v.topic}` : v.subject,
      subject: v.subject,
      level: v.level,
      difficulty: v.difficulty,
      mode: v.mode,
      score: isNumber(v.score) ? round(v.score) : null,
      pending: false,
      date: v.completedAt.toISOString(),
      durationSec: v.report?.durationSec ?? null,
      answered: (v.report?.answered ?? 0) - (v.report?.skipped ?? 0),
      total: v.totalQuestions,
      to: `/viva/${v._id}`,
    })),
    ...attempts
      .filter((a) => assessmentById.has(String(a.assessment)))
      .map((a) => {
        const asm = assessmentById.get(String(a.assessment))
        const pending = a.gradingStatus === 'pending'
        return {
          id: String(a._id),
          type: 'assessment',
          title: asm.title,
          subject: asm.subject,
          level: asm.level,
          difficulty: asm.difficulty,
          score: !pending && isNumber(a.score) ? round(a.score) : null,
          pending,
          date: a.submittedAt.toISOString(),
          durationSec: a.timeTakenSec ?? null,
          total: asm.questionCount,
          timedOut: Boolean(a.timedOut),
          to: `/assessments/attempt/${a._id}`,
        }
      }),
  ].sort((a, b) => new Date(b.date) - new Date(a.date))

  const page = items.slice(0, limit)
  const hasMore = items.length > limit

  return { items: page, hasMore, nextBefore: hasMore ? page[page.length - 1].date : null }
}