import { Router } from 'express'
import { protect } from '../middleware/auth.js'
import { validate } from '../middleware/validate.js'
import { overviewQuerySchema, historyQuerySchema } from '../validators/learning.validators.js'
import { getOverview, getHistory } from '../controllers/learning.controller.js'

const router = Router()

router.use(protect)

router.get('/overview', validate(overviewQuerySchema, 'query'), getOverview)
router.get('/history', validate(historyQuerySchema, 'query'), getHistory)

export default router