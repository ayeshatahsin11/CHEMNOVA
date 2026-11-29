import { z } from 'zod'
import { SUBJECTS } from '../config/viva.js'
import { BOOKMARK_TYPES } from '../config/learning.js'

const collapse = (s) => s.replace(/\s+/g, ' ').trim()

// One clean line of text. Trimmed, never rejected for being long.
const line = (max) =>
  z
    .string()
    .transform((s) => collapse(s).slice(0, max))
    .refine((s) => s.length > 0, { message: 'This field is required' })

// Longer text that keeps its line breaks
const block = (max) =>
  z.string().transform((s) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, max))

// Only a path inside this app, so a saved link can never point to another site
const link = z
  .string()
  .max(400)
  .regex(/^\/[A-Za-z0-9\/_-]*(\?[A-Za-z0-9=&%_.+-]*)?$/, 'Invalid link')

const subject = z.enum(SUBJECTS, 'Choose a subject from the list')

const explanation = z.object({
  type: z.literal('explanation'),
  conversationId: z.string().min(1).max(40),
  messageId: z.string().min(1).max(40),
})

const topic = z.object({
  type: z.literal('topic'),
  title: line(120),
  subject: subject.optional(),
  link: link.optional(),
})

const question = z.object({
  type: z.literal('question'),
  refId: z.string().min(1).max(120).regex(/^[A-Za-z0-9:_-]+$/, 'Invalid reference'),
  title: line(300),
  content: block(4000),
  subject: subject.optional(),
  link: link.optional(),
})

export const createBookmarkSchema = z.discriminatedUnion('type', [explanation, topic, question])

export const listBookmarksSchema = z.object({ type: z.enum(BOOKMARK_TYPES).optional() })