import User from '../models/User.js'
import VivaSession from '../models/VivaSession.js'
import VivaQuestion from '../models/VivaQuestion.js'
import Assessment from '../models/Assessment.js'
import AssessmentAttempt from '../models/AssessmentAttempt.js'
import AIConversation from '../models/AIConversation.js'
import GameRound from '../models/GameRound.js'
import Bookmark from '../models/Bookmark.js'
import ApiError from '../utils/ApiError.js'
import { asyncHandler } from '../utils/asyncHandler.js'
import { signToken } from '../utils/token.js'

const requireAccount = (user) => {
  if (user.isGuest) throw new ApiError(403, 'Create a free account to manage a profile.')
}

// A wrong password here is a 400, never a 401: a 401 makes the app sign you out
async function checkPassword(userId, plain) {
  const user = await User.findById(userId).select('+password')
  if (!user || !(await user.comparePassword(plain))) {
    throw new ApiError(400, 'That password is incorrect', [{ field: 'password', message: 'That password is incorrect' }])
  }
  return user
}

// PATCH /api/users/me
export const updateProfile = asyncHandler(async (req, res) => {
  requireAccount(req.user)

  const user = await User.findByIdAndUpdate(
    req.user._id,
    { $set: req.validated.body },
    { new: true, runValidators: true },
  )
  res.json({ success: true, user })
})

// POST /api/users/me/password: returns a fresh token, and every older token stops working
export const changePassword = asyncHandler(async (req, res) => {
  requireAccount(req.user)

  const { currentPassword, newPassword } = req.validated.body
  const user = await checkPassword(req.user._id, currentPassword).catch(() => {
    throw new ApiError(400, 'Your current password is incorrect', [
      { field: 'currentPassword', message: 'Your current password is incorrect' },
    ])
  })

  user.password = newPassword
  user.passwordChangedAt = new Date()
  await user.save()

  res.json({ success: true, token: signToken(user), user })
})

// DELETE /api/users/me: removes the account and everything it owns
export const deleteAccount = asyncHandler(async (req, res) => {
  requireAccount(req.user)

  await checkPassword(req.user._id, req.validated.body.password)

  const owner = { user: req.user._id }
  await Promise.all([
    VivaQuestion.deleteMany(owner),
    VivaSession.deleteMany(owner),
    AssessmentAttempt.deleteMany(owner),
    Assessment.deleteMany(owner),
    AIConversation.deleteMany(owner),
    GameRound.deleteMany(owner),
    Bookmark.deleteMany(owner),
  ])
  await User.deleteOne({ _id: req.user._id })

  res.json({ success: true })
})