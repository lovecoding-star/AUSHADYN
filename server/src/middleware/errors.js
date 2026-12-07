import mongoose from 'mongoose'
import { ZodError } from 'zod'

export function notFound(req, res) {
  return res.status(404).json({ error: `Route not found: ${req.method} ${req.path}` })
}

export function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error)

  if (error instanceof ZodError) {
    return res.status(400).json({
      error: 'Request validation failed',
      details: error.issues.map(issue => ({ path: issue.path.join('.'), message: issue.message })),
    })
  }
  if (error instanceof mongoose.Error.ValidationError) {
    return res.status(400).json({
      error: 'Database validation failed',
      details: Object.values(error.errors).map(item => ({ path: item.path, message: item.message })),
    })
  }
  if (error?.code === 11000) return res.status(409).json({ error: 'A record with those values already exists' })
  if (error?.name === 'CastError') return res.status(400).json({ error: 'Invalid identifier or value' })

  const status = Number(error.status || error.statusCode) || 500
  if (status >= 500) console.error(error)
  return res.status(status).json({
    error: status >= 500 ? 'An unexpected server error occurred' : error.message,
  })
}
