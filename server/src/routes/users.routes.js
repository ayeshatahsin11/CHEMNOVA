import { Router } from 'express'
import { protect } from '../middleware/auth.js'
import { validate } from '../middleware/validate.js'
import { authLimiter } from '../middleware/rateLimit.js'
import { updateProfileSchema, changePasswordSchema, deleteAccountSchema } from '../validators/users.validators.js'
import { updateProfile, changePassword, deleteAccount } from '../controllers/users.controller.js'

const router = Router()

router.use(protect)

router.patch('/me', validate(updateProfileSchema), updateProfile)
router.post('/me/password', authLimiter, validate(changePasswordSchema), changePassword)
router.delete('/me', authLimiter, validate(deleteAccountSchema), deleteAccount)

export default router