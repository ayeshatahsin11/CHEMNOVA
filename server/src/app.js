import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import morgan from 'morgan'
import mongoose from 'mongoose'
import { env } from './config/env.js'
import { apiLimiter } from './middleware/rateLimit.js'
import { notFound, errorHandler } from './middleware/errorHandler.js'
import authRoutes from './routes/auth.routes.js'
import vivaRoutes from './routes/viva.routes.js'
import { assessmentRouter, attemptRouter } from './routes/assessment.routes.js'
import analyticsRoutes from './routes/analytics.routes.js'
import companionRoutes from './routes/companion.routes.js'
import gamesRoutes from './routes/games.routes.js'
import bookmarksRoutes from './routes/bookmarks.routes.js'
import learningRoutes from './routes/learning.routes.js'
import usersRoutes from './routes/users.routes.js'

const app = express()

// Render runs behind a proxy, and rate limiting needs the real client IP
if (env.nodeEnv === 'production') app.set('trust proxy', 1)

app.use(helmet())
app.use(cors({ origin: env.clientUrl, credentials: true }))
app.use(express.json({ limit: '1mb' }))
if (env.nodeEnv !== 'production') app.use(morgan('dev'))

app.use('/api', apiLimiter)

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    app: 'ChemNova API',
    database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
    time: new Date().toISOString(),
  })
})

app.use('/api/auth', authRoutes)
app.use('/api/viva', vivaRoutes)
app.use('/api/assessments', assessmentRouter)
app.use('/api/attempts', attemptRouter)
app.use('/api/analytics', analyticsRoutes)
app.use('/api/companion', companionRoutes)
app.use('/api/games', gamesRoutes)
app.use('/api/bookmarks', bookmarksRoutes)
app.use('/api/learning', learningRoutes)
app.use('/api/users', usersRoutes)

// More feature routes get mounted here in the next steps

app.use(notFound)
app.use(errorHandler)

export default app