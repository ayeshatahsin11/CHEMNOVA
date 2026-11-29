import { asyncHandler } from '../utils/asyncHandler.js'
import { buildOverview, buildHistory } from '../services/analytics/learningService.js'
import { safeTimeZone } from '../services/analytics/dateUtils.js'

// GET /api/learning/overview?tz=Asia/Dhaka
export const getOverview = asyncHandler(async (req, res) => {
  const tz = safeTimeZone(req.validated.query.tz)
  res.json({ success: true, overview: await buildOverview(req.user, tz) })
})

// GET /api/learning/history?type=all&subject=...&before=...&limit=12
export const getHistory = asyncHandler(async (req, res) => {
  res.json({ success: true, ...(await buildHistory(req.user, req.validated.query)) })
})