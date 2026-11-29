import { z } from 'zod'
import { LEVELS } from '../config/roles.js'
import { SUBJECTS } from '../config/viva.js'

// Same rules as registration
const password = z
  .string()
  .min(8, 'Use at least 8 characters')
  .max(72, 'Password is too long')
  .regex(/[A-Za-z]/, 'Include at least one letter')
  .regex(/\d/, 'Include at least one number')

export const updateProfileSchema = z
  .object({
    name: z.string().trim().min(2, 'Name is too short').max(60, 'Name is too long').optional(),
    level: z.enum(LEVELS, 'Choose an academic level').optional(),
    subjects: z
      .array(z.enum(SUBJECTS, 'Choose subjects from the list'))
      .max(SUBJECTS.length)
      .transform((list) => SUBJECTS.filter((s) => list.includes(s))) // unique, in a fixed order
      .optional(),
    showOnLeaderboard: z.boolean().optional(),
  })
  .refine((d) => Object.keys(d).length > 0, { message: 'Nothing to update' })

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password'),
    newPassword: password,
  })
  .refine((d) => d.newPassword !== d.currentPassword, {
    message: 'Choose a password different from your current one',
    path: ['newPassword'],
  })

export const deleteAccountSchema = z.object({
  password: z.string().min(1, 'Enter your password to confirm'),
})