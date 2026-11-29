import mongoose from 'mongoose'
import { env } from '../config/env.js'
import { connectDB } from '../config/db.js'
import { waitForServer } from './waitForServer.js'
import User from '../models/User.js'
import VivaSession from '../models/VivaSession.js'
import VivaQuestion from '../models/VivaQuestion.js'
import Assessment from '../models/Assessment.js'
import AssessmentAttempt from '../models/AssessmentAttempt.js'
import AIConversation from '../models/AIConversation.js'
import GameRound from '../models/GameRound.js'
import Bookmark from '../models/Bookmark.js'

const BASE = `http://127.0.0.1:${env.port}/api`

async function call(method, path, body, token) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  return { status: res.status, data }
}

const check = (label, pass, extra = '') =>
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`)
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

await connectDB()
await waitForServer()

const emails = ['smoke.learn.a@chemnova.dev', 'smoke.learn.b@chemnova.dev', 'smoke.learn.c@chemnova.dev']
let guestId = null

async function cleanup() {
  const users = await User.find({ email: { $in: emails } }).select('_id')
  const ids = [...users.map((u) => u._id), ...(guestId ? [guestId] : [])]
  const owner = { user: { $in: ids } }
  await Promise.all([
    VivaQuestion.deleteMany(owner),
    VivaSession.deleteMany(owner),
    AssessmentAttempt.deleteMany(owner),
    Assessment.deleteMany(owner),
    AIConversation.deleteMany(owner),
    GameRound.deleteMany(owner),
    Bookmark.deleteMany(owner),
  ])
  await User.deleteMany({ _id: { $in: ids } })
}
await cleanup()

const pw = 'Test1234'
const register = (name, email) => call('POST', '/auth/register', { name, email, password: pw, level: 'Undergraduate' })

let r = await register('Learn Alpha', emails[0])
const tokenA = r.data.token
const userA = r.data.user.id
r = await register('Learn Beta', emails[1])
const tokenB = r.data.token
r = await register('Learn Gamma', emails[2])
const tokenC = r.data.token
const userC = r.data.user.id

// ---------- Part 1: profile ----------
console.log('Part 1: profile\n')

r = await call('PATCH', '/users/me', { name: 'Nope' })
check('updating a profile needs a login (401)', r.status === 401)
r = await call('PATCH', '/users/me', {}, tokenA)
check('an empty update is rejected (400)', r.status === 400)
r = await call('PATCH', '/users/me', { name: 'A' }, tokenA)
check('a one-letter name is rejected (400)', r.status === 400)
r = await call('PATCH', '/users/me', { subjects: ['Alchemy'] }, tokenA)
check('an unknown subject is rejected (400)', r.status === 400)
r = await call('PATCH', '/users/me', { level: 'Wizard' }, tokenA)
check('an unknown level is rejected (400)', r.status === 400)

r = await call(
  'PATCH',
  '/users/me',
  { name: '  Learner Alpha  ', level: 'School', subjects: ['Spectroscopy', 'Organic Chemistry', 'Spectroscopy'], showOnLeaderboard: false },
  tokenA,
)
check(
  'a valid update is saved and tidied',
  r.status === 200 &&
    r.data.user?.name === 'Learner Alpha' &&
    r.data.user?.level === 'School' &&
    same(r.data.user?.subjects, ['Organic Chemistry', 'Spectroscopy']) &&
    r.data.user?.showOnLeaderboard === false &&
    !r.data.user?.password,
)
r = await call('GET', '/auth/me', null, tokenA)
check('the change is there when you load your account again', r.data.user?.level === 'School' && r.data.user?.showOnLeaderboard === false)

r = await call('POST', '/auth/guest')
const tokenG = r.data.token
guestId = r.data.user?.id
r = await call('PATCH', '/users/me', { name: 'Guest Person' }, tokenG)
check('guests cannot edit a profile (403)', r.status === 403)

// ---------- Part 2: bookmarks ----------
console.log('\nPart 2: bookmarks\n')

const conversation = await AIConversation.create({
  user: userA,
  title: 'Ice',
  messages: [
    { role: 'user', content: 'Why does ice float?' },
    { role: 'assistant', content: '**Hydrogen bonds** hold the molecules in an open lattice.', mode: 'standard' },
  ],
  messageCount: 2,
  userMessageCount: 1,
  lastMessageAt: new Date(),
})
const userMessageId = conversation.messages[0].id
const answerId = conversation.messages[1].id

const topicLink = '/assessments?subject=Physical%20Chemistry&topic=Acids%20and%20bases'

r = await call('POST', '/bookmarks', { type: 'topic', title: 'Acids' })
check('saving needs a login (401)', r.status === 401)

r = await call('POST', '/bookmarks', { type: 'topic', title: '  Acids   and bases ', subject: 'Physical Chemistry', link: topicLink }, tokenA)
check('a topic is saved with a tidy title', r.status === 201 && r.data.bookmark?.title === 'Acids and bases' && r.data.existed === false)
const topicId = r.data.bookmark?.id

r = await call('POST', '/bookmarks', { type: 'topic', title: 'acids AND bases' }, tokenA)
check('saving the same topic again returns the first one', r.status === 200 && r.data.existed === true && r.data.bookmark?.id === topicId)

for (const bad of ['https://evil.com', 'javascript:alert(1)', '//evil.com']) {
  r = await call('POST', '/bookmarks', { type: 'topic', title: 'Sneaky', link: bad }, tokenA)
  check(`a link outside the app is rejected (${bad})`, r.status === 400)
}
r = await call('POST', '/bookmarks', { type: 'topic', title: 'Topic', subject: 'Alchemy' }, tokenA)
check('an unknown subject is rejected (400)', r.status === 400)
r = await call('POST', '/bookmarks', { type: 'topic', title: '   ' }, tokenA)
check('an empty title is rejected (400)', r.status === 400)

r = await call('POST', '/bookmarks', { type: 'question', refId: 'viva:abc123', title: 'What is SN2?', content: 'Correct answer: ...', subject: 'Organic Chemistry', link: '/viva/abc123' }, tokenA)
check('a question is saved', r.status === 201 && r.data.bookmark?.type === 'question')
const questionId = r.data.bookmark?.id
r = await call('POST', '/bookmarks', { type: 'question', refId: 'viva abc', title: 'x', content: 'y' }, tokenA)
check('a bad reference is rejected (400)', r.status === 400)

r = await call('POST', '/bookmarks', { type: 'explanation', conversationId: String(conversation._id), messageId: userMessageId }, tokenA)
check("only an AI answer can be saved as an explanation (404)", r.status === 404)
r = await call('POST', '/bookmarks', { type: 'explanation', conversationId: String(conversation._id), messageId: answerId }, tokenA)
check(
  'an explanation is copied from the stored conversation',
  r.status === 201 &&
    r.data.bookmark?.title === 'Why does ice float?' &&
    r.data.bookmark?.content.startsWith('**Hydrogen bonds**') &&
    r.data.bookmark?.mode === 'Standard' &&
    r.data.bookmark?.link === `/companion/${conversation.id}`,
)
r = await call('POST', '/bookmarks', { type: 'explanation', conversationId: String(conversation._id), messageId: answerId }, tokenB)
check("another user cannot save from someone else's conversation (404)", r.status === 404)

r = await call('GET', '/bookmarks/keys', null, tokenA)
check(
  'the saved keys are listed',
  r.status === 200 && r.data.keys?.length === 3 && r.data.keys.some((k) => k.key === 'topic:acids and bases'),
)
r = await call('GET', '/bookmarks', null, tokenA)
check('all bookmarks are listed, newest first', r.data.bookmarks?.length === 3 && r.data.bookmarks[0].type === 'explanation')
r = await call('GET', '/bookmarks?type=topic', null, tokenA)
check('the list can be filtered by type', r.data.bookmarks?.length === 1)

r = await call('DELETE', `/bookmarks/${questionId}`, null, tokenB)
check("another user cannot delete it (404)", r.status === 404)
r = await call('DELETE', `/bookmarks/${questionId}`, null, tokenA)
check('a bookmark can be deleted', r.status === 200)
r = await call('GET', '/bookmarks', null, tokenA)
check('and it is gone', r.data.bookmarks?.length === 2)

r = await call('POST', '/bookmarks', { type: 'topic', title: 'Guest topic' }, tokenG)
check('guests cannot save (403)', r.status === 403)
r = await call('GET', '/bookmarks', null, tokenG)
check('guests see an empty list', r.status === 200 && r.data.bookmarks?.length === 0)
r = await call('GET', '/bookmarks/keys', null, tokenG)
check('and no saved keys', r.status === 200 && r.data.keys?.length === 0)

const fillers = Array.from({ length: 198 }, (_, i) => ({ user: userA, type: 'topic', key: `fill:${i}`, title: `Filler ${i}` }))
await Bookmark.insertMany(fillers)
r = await call('POST', '/bookmarks', { type: 'topic', title: 'One too many' }, tokenA)
check('the 200-item limit is enforced (409)', r.status === 409)

// ---------- Part 3: My Learning ----------
console.log('\nPart 3: My Learning\n')

const DAY = 86_400_000
const ago = (days) => new Date(Date.now() - days * DAY - 60_000)
const tz = 'Asia/Dhaka'

const vivaBase = { user: userC, level: 'Undergraduate', difficulty: 'Intermediate', mode: 'university', totalQuestions: 3, status: 'completed' }
const viva = (subject, score, days, topics) =>
  VivaSession.create({
    ...vivaBase,
    subject,
    score,
    completedAt: ago(days),
    report: { durationSec: 600, answered: 3, skipped: 0, topicScores: topics },
  })

await viva('Organic Chemistry', 50, 10, [{ name: 'Alkenes', score: 40, questions: 2 }])
await viva('Organic Chemistry', 60, 6, [{ name: 'Alkenes', score: 50, questions: 2 }, { name: 'SN2 mechanism', score: 90, questions: 1 }])
await viva('Organic Chemistry', 80, 2, [{ name: 'SN2 mechanism', score: 80, questions: 1 }])

const assessment = await Assessment.create({
  user: userC,
  title: 'Physical Chemistry: pH',
  subject: 'Physical Chemistry',
  level: 'Undergraduate',
  difficulty: 'Intermediate',
  types: ['mcq'],
  requestedQuestions: 3,
  questionCount: 3,
  totalMarks: 3,
  durationMinutes: 0,
  questions: [],
})
const attempt = (score, days, gradingStatus, topics) =>
  AssessmentAttempt.create({
    user: userC,
    assessment: assessment._id,
    status: 'submitted',
    startedAt: ago(days),
    submittedAt: ago(days),
    gradingStatus,
    score,
    timeTakenSec: 300,
    report: { topicScores: topics },
  })

await attempt(40, 8, 'complete', [{ name: 'Acids and bases', score: 40, questions: 4 }])
await attempt(5, 3, 'pending', [{ name: 'Ignored topic', score: 5, questions: 9 }])
await attempt(70, 1, 'complete', [{ name: 'Acids and bases', score: 60, questions: 4 }])

for (const days of [0, 1]) {
  await GameRound.create({ user: userC, game: 'element_match', status: 'finished', startedAt: ago(days), finishedAt: ago(days), durationMs: 120_000, score: 100, maxScore: 170, guest: false })
}
await AIConversation.create({ user: userC, title: 'Chat', messages: [{ role: 'user', content: 'Hi' }, { role: 'assistant', content: 'Hello' }], messageCount: 2, userMessageCount: 1, lastMessageAt: new Date() })
await AIConversation.create({ user: userC, title: 'Empty', messageCount: 0, lastMessageAt: new Date() })

r = await call('GET', `/learning/overview?tz=${tz}`)
check('the overview needs a login (401)', r.status === 401)

r = await call('GET', `/learning/overview?tz=${tz}`, null, tokenB)
check('a new account gets an empty overview', r.status === 200 && r.data.overview.stats.vivas === 0 && r.data.overview.stats.averageScore === null && r.data.overview.subjects.length === 0)

r = await call('GET', `/learning/overview?tz=${tz}`, null, tokenC)
const o = r.data.overview
check('counts: 3 vivas, 3 assessments, 2 games, 1 chat with messages, 0 bookmarks', o?.stats?.vivas === 3 && o.stats.assessments === 3 && o.stats.games === 2 && o.stats.conversations === 1 && o.stats.bookmarks === 0, JSON.stringify(o?.stats))
check('study time is the sum of every session (49 minutes)', o?.stats?.studyMinutes === 49, `(${o?.stats?.studyMinutes})`)
check('average 60 and best 80, with the pending assessment left out', o?.stats?.averageScore === 60 && o?.stats?.bestScore === 80)
check('streak 4 days, best streak 4, 7 active days', o?.stats?.streak === 4 && o?.stats?.bestStreak === 4 && o?.stats?.activeDays === 7)
check('activity covers 30 days and totals 8 sessions', o?.activity?.length === 30 && o.activity.reduce((n, x) => n + x.sessions, 0) === 8)

const organic = o?.subjects?.find((s) => s.subject === 'Organic Chemistry')
const physical = o?.subjects?.find((s) => s.subject === 'Physical Chemistry')
check('Organic: 3 sessions, average 63, latest 80, up 30', organic?.sessions === 3 && organic.average === 63 && organic.latest === 80 && organic.change === 30)
check('Physical: 2 sessions (pending one left out), average 55, up 30', physical?.sessions === 2 && physical.average === 55 && physical.change === 30)
check('the subject with most sessions comes first, and points run oldest to newest', o?.subjects?.[0]?.subject === 'Organic Chemistry' && same(organic?.points.map((p) => p.score), [50, 60, 80]))
check('overall improvement is 30', o?.overallChange === 30)
check(
  'revision topics: weakest first, weighted, with subjects',
  same(
    o?.revision?.map((t) => [t.name, t.score, t.sessions, t.subject]),
    [['Alkenes', 45, 2, 'Organic Chemistry'], ['Acids and bases', 50, 2, 'Physical Chemistry']],
  ),
)
check('topics from an ungraded assessment never appear', !JSON.stringify(o).includes('Ignored topic'))

// The history check uses its own variables, so a later request cannot overwrite what it reads
const historyAll = await call('GET', '/learning/history?type=all&limit=30', null, tokenC)
const all = historyAll.data.items ?? []
check(
  'history lists all 6 finished sessions, newest first',
  all.length === 6 && same(all.map((i) => i.type), ['assessment', 'viva', 'assessment', 'viva', 'assessment', 'viva']),
)
const pending = all.find((i) => i.pending)
check('an ungraded assessment is listed as pending with no score', pending?.score === null && pending?.type === 'assessment')
check(
  'every item links to its report',
  all.length > 0 && all.every((i) => i.to.startsWith(i.type === 'viva' ? '/viva/' : '/assessments/attempt/')),
)

const oversize = await call('GET', '/learning/history?limit=100', null, tokenC)
check('a page size over 30 is rejected (400)', oversize.status === 400)

r = await call('GET', '/learning/history?type=viva', null, tokenC)
check('history can show only vivas', r.data.items?.length === 3 && r.data.items.every((i) => i.type === 'viva'))
r = await call('GET', '/learning/history?subject=Physical%20Chemistry', null, tokenC)
check('history can filter by subject', r.data.items?.length === 3 && r.data.items.every((i) => i.type === 'assessment'))
r = await call('GET', '/learning/history?type=assessment&subject=Organic%20Chemistry', null, tokenC)
check('a subject with no matches returns nothing', r.status === 200 && r.data.items?.length === 0)
r = await call('GET', '/learning/history?subject=Alchemy', null, tokenC)
check('an unknown subject is rejected (400)', r.status === 400)

r = await call('GET', '/learning/history?limit=4', null, tokenC)
const page1 = r.data
r = await call('GET', `/learning/history?limit=4&before=${encodeURIComponent(page1.nextBefore)}`, null, tokenC)
const page2 = r.data
check(
  'pages follow on without repeats',
  page1.items?.length === 4 && page1.hasMore === true && page2.items?.length === 2 && page2.hasMore === false && new Set([...page1.items, ...page2.items].map((i) => i.id)).size === 6,
)

r = await call('GET', `/learning/overview?tz=${tz}`, null, tokenG)
check('guests get an empty overview', r.status === 200 && r.data.overview.stats.vivas === 0)
r = await call('GET', '/learning/history', null, tokenG)
check('and an empty history', r.status === 200 && r.data.items?.length === 0)

r = await call('GET', `/analytics/dashboard?tz=${tz}`, null, tokenC)
const d = r.data.dashboard
check('the dashboard now counts game rounds (streak 4, 8 sessions in 14 days)', d?.stats?.streak === 4 && d?.activity?.reduce((n, x) => n + x.sessions, 0) === 8)
check('and the Game On badge is earned', d?.earned?.includes('player'))

// ---------- Part 4: password and account deletion ----------
console.log('\nPart 4: password and account deletion\n')

r = await call('POST', '/users/me/password', { currentPassword: 'WrongPass1', newPassword: 'Newpass99' }, tokenA)
check('a wrong current password is a 400, not a 401 (so the app does not sign you out)', r.status === 400)
r = await call('POST', '/users/me/password', { currentPassword: pw, newPassword: 'short' }, tokenA)
check('a weak new password is rejected (400)', r.status === 400)
r = await call('POST', '/users/me/password', { currentPassword: pw, newPassword: pw }, tokenA)
check('the same password is rejected (400)', r.status === 400)
r = await call('POST', '/users/me/password', { currentPassword: pw, newPassword: 'Newpass99' }, tokenG)
check('guests cannot change a password (403)', r.status === 403)

await sleep(1100) // a token issued in the same second as the change is still accepted, so wait it out
r = await call('POST', '/users/me/password', { currentPassword: pw, newPassword: 'Newpass99' }, tokenA)
check('the password is changed and a new token is returned', r.status === 200 && !!r.data.token && !r.data.user?.password)
const tokenA2 = r.data.token

r = await call('GET', '/auth/me', null, tokenA)
check('the old token stops working (401)', r.status === 401)
r = await call('GET', '/auth/me', null, tokenA2)
check('the new token works', r.status === 200)
r = await call('POST', '/auth/login', { email: emails[0], password: pw })
check('the old password no longer logs in (401)', r.status === 401)
r = await call('POST', '/auth/login', { email: emails[0], password: 'Newpass99' })
check('the new password logs in', r.status === 200)

// Give the account a bit of everything, so the deletion has something to remove
const session = await VivaSession.create({ user: userA, subject: 'Spectroscopy', level: 'School', difficulty: 'Beginner', mode: 'rapid_fire', totalQuestions: 3 })
await VivaQuestion.create({ session: session._id, user: userA, order: 1, question: 'What is IR?', topicTag: 'IR' })
const asm = await Assessment.create({ user: userA, title: 'Delete me', subject: 'Biochemistry', level: 'School', difficulty: 'Beginner', types: ['mcq'], requestedQuestions: 3, questionCount: 3, totalMarks: 3, questions: [] })
await AssessmentAttempt.create({ user: userA, assessment: asm._id, startedAt: new Date() })
await GameRound.create({ user: userA, game: 'battle', startedAt: new Date() })

r = await call('DELETE', '/users/me', { password: 'WrongPass1' }, tokenA2)
check('deleting with a wrong password is rejected (400)', r.status === 400)
r = await call('DELETE', '/users/me', {}, tokenA2)
check('deleting without a password is rejected (400)', r.status === 400)
r = await call('DELETE', '/users/me', { password: 'x' }, tokenG)
check('guests cannot delete an account this way (403)', r.status === 403)

r = await call('DELETE', '/users/me', { password: 'Newpass99' }, tokenA2)
check('the account is deleted', r.status === 200)
r = await call('GET', '/auth/me', null, tokenA2)
check('its token no longer works (401)', r.status === 401)

const left = await Promise.all([
  User.countDocuments({ _id: userA }),
  VivaSession.countDocuments({ user: userA }),
  VivaQuestion.countDocuments({ user: userA }),
  Assessment.countDocuments({ user: userA }),
  AssessmentAttempt.countDocuments({ user: userA }),
  AIConversation.countDocuments({ user: userA }),
  GameRound.countDocuments({ user: userA }),
  Bookmark.countDocuments({ user: userA }),
])
check('everything the account owned is gone', left.every((n) => n === 0), JSON.stringify(left))

await cleanup()
console.log('\nTest data cleaned up')
await mongoose.disconnect()