import { Router } from 'express'
import { protect } from '../middleware/auth.js'
import { validate } from '../middleware/validate.js'
import { createBookmarkSchema, listBookmarksSchema } from '../validators/bookmarks.validators.js'
import { listBookmarks, listKeys, createBookmark, deleteBookmark } from '../controllers/bookmarks.controller.js'

const router = Router()

router.use(protect)

router.get('/', validate(listBookmarksSchema, 'query'), listBookmarks)
router.get('/keys', listKeys)
router.post('/', validate(createBookmarkSchema), createBookmark)
router.delete('/:id', deleteBookmark)

export default router