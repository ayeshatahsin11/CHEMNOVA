import { z } from 'zod'
import { SUBJECTS } from '../config/viva.js'
import { LEARNING_LIMITS as L } from '../config/learning.js'

export const overviewQuerySchema = z.object({ tz: z.string().max(64).optional() })

export const historyQuerySchema = z.object({
  type: z.enum(['all', 'viva', 'assessment']).default('all'),
  subject: z.enum(SUBJECTS, 'Unknown subject').optional(),
  before: z.string().max(40).optional(),
  limit: z.coerce.number().int().min(1).max(L.historyMax).default(L.historyDefault),
})