import mongoose from 'mongoose'
import { BOOKMARK_TYPES } from '../config/learning.js'

const bookmarkSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, enum: BOOKMARK_TYPES, required: true },
    // Identifies what was saved, so saving the same thing twice finds the first one
    key: { type: String, required: true, maxlength: 300 },
    title: { type: String, required: true, trim: true, maxlength: 300 },
    subject: { type: String, trim: true, maxlength: 60, default: '' },
    content: { type: String, default: '', maxlength: 12000 },
    mode: { type: String, trim: true, maxlength: 60, default: '' }, // explanations: the Companion mode
    link: { type: String, default: '', maxlength: 400 }, // where to open the original
  },
  { timestamps: true },
)

bookmarkSchema.index({ user: 1, key: 1 }, { unique: true })
bookmarkSchema.index({ user: 1, createdAt: -1 })

bookmarkSchema.set('toJSON', {
  virtuals: true,
  versionKey: false,
  transform: (_doc, ret) => {
    delete ret._id
    return ret
  },
})

export default mongoose.model('Bookmark', bookmarkSchema)