import Bookmark from '../models/Bookmark.js'
import AIConversation from '../models/AIConversation.js'
import ApiError from '../utils/ApiError.js'
import { asyncHandler } from '../utils/asyncHandler.js'
import { LEARNING_LIMITS } from '../config/learning.js'
import { COMPANION_MODES } from '../config/companion.js'

const forbidGuest = (user) => {
  if (user.isGuest) throw new ApiError(403, 'Create a free account to save bookmarks.')
}

const collapse = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()

// A saved Companion answer is copied from the stored conversation, never from what the browser sends
async function explanationDoc(user, body) {
  const conversation = await AIConversation.findOne({ _id: body.conversationId, user: user._id })
  if (!conversation) throw new ApiError(404, 'Conversation not found')

  const index = conversation.messages.findIndex((m) => m.id === body.messageId)
  const message = conversation.messages[index]
  if (!message || message.role !== 'assistant') throw new ApiError(404, 'That answer was not found')

  const before = conversation.messages[index - 1]
  const asked = before?.role === 'user' ? before.content : conversation.title

  return {
    key: `explanation:${message.id}`,
    doc: {
      type: 'explanation',
      title: collapse(asked).slice(0, 200) || 'Saved answer',
      content: message.content,
      mode: COMPANION_MODES[message.mode]?.label ?? '',
      link: `/companion/${conversation.id}`,
    },
  }
}

const topicDoc = (body) => ({
  key: `topic:${body.title.toLowerCase()}`,
  doc: { type: 'topic', title: body.title, subject: body.subject ?? '', link: body.link ?? '' },
})

const questionDoc = (body) => ({
  key: `question:${body.refId}`,
  doc: {
    type: 'question',
    title: body.title,
    content: body.content,
    subject: body.subject ?? '',
    link: body.link ?? '',
  },
})

// GET /api/bookmarks?type=topic (guests are not saved, so they get an empty list)
export const listBookmarks = asyncHandler(async (req, res) => {
  if (req.user.isGuest) return res.json({ success: true, bookmarks: [] })

  const { type } = req.validated.query
  const bookmarks = await Bookmark.find({ user: req.user._id, ...(type && { type }) })
    .sort({ createdAt: -1 })
    .limit(LEARNING_LIMITS.maxBookmarks)

  res.json({ success: true, bookmarks })
})

// GET /api/bookmarks/keys: which items are already saved, so Save buttons can show the right state
export const listKeys = asyncHandler(async (req, res) => {
  if (req.user.isGuest) return res.json({ success: true, keys: [] })

  const rows = await Bookmark.find({ user: req.user._id }).select('key').lean()
  res.json({ success: true, keys: rows.map((r) => ({ key: r.key, id: String(r._id) })) })
})

// POST /api/bookmarks (saving the same thing twice returns the first one)
export const createBookmark = asyncHandler(async (req, res) => {
  forbidGuest(req.user)

  const body = req.validated.body
  const { key, doc } =
    body.type === 'explanation' ? await explanationDoc(req.user, body) : body.type === 'topic' ? topicDoc(body) : questionDoc(body)

  const existing = await Bookmark.findOne({ user: req.user._id, key })
  if (existing) return res.json({ success: true, existed: true, bookmark: existing })

  const count = await Bookmark.countDocuments({ user: req.user._id })
  if (count >= LEARNING_LIMITS.maxBookmarks) {
    throw new ApiError(409, `You can save up to ${LEARNING_LIMITS.maxBookmarks} items. Remove some to save more.`)
  }

  try {
    const bookmark = await Bookmark.create({ user: req.user._id, key, ...doc })
    res.status(201).json({ success: true, existed: false, bookmark })
  } catch (err) {
    if (err.code !== 11000) throw err
    // Two requests saved the same item at the same moment
    res.json({ success: true, existed: true, bookmark: await Bookmark.findOne({ user: req.user._id, key }) })
  }
})

// DELETE /api/bookmarks/:id
export const deleteBookmark = asyncHandler(async (req, res) => {
  forbidGuest(req.user)

  const removed = await Bookmark.deleteOne({ _id: req.params.id, user: req.user._id })
  if (!removed.deletedCount) throw new ApiError(404, 'Bookmark not found')

  res.json({ success: true })
})