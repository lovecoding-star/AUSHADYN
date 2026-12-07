import jwt from 'jsonwebtoken'
import { User } from '../models/index.js'

const issuer = 'mediguard-ai'

export function signAccessToken(user) {
  const secret = process.env.JWT_SECRET
  if (!secret || secret.length < 32) throw new Error('JWT_SECRET must contain at least 32 characters')
  return jwt.sign(
    {
      role: user.role,
      facilityId: user.facilityId ? String(user.facilityId) : null,
      sessionVersion: Number(user.sessionVersion || 0),
    },
    secret,
    {
      algorithm: 'HS256',
      audience: 'mediguard-client',
      expiresIn: process.env.JWT_EXPIRES_IN || '1h',
      issuer,
      subject: String(user._id),
    },
  )
}

export async function authenticate(req, res, next) {
  const authorization = req.get('authorization') || ''
  const [scheme, token] = authorization.split(' ')
  if (scheme !== 'Bearer' || !token) {
    return res.status(401).json({ error: 'Authentication required' })
  }
  let claims
  try {
    const secret = process.env.JWT_SECRET
    if (!secret || secret.length < 32) throw new Error('JWT_SECRET is not configured securely')
    claims = jwt.verify(token, secret, {
      algorithms: ['HS256'],
      audience: 'mediguard-client',
      issuer,
    })
    if (typeof claims === 'string' || !claims.sub || !claims.role) {
      return res.status(401).json({ error: 'Invalid authentication token' })
    }
  } catch {
    return res.status(401).json({ error: 'Invalid or expired authentication token' })
  }
  try {
    const user = await User.findById(claims.sub).select('_id role facilityId active sessionVersion').lean()
    if (!user || !user.active || Number(claims.sessionVersion) !== Number(user.sessionVersion || 0)) {
      return res.status(401).json({ error: 'Account is inactive or this session has been revoked' })
    }
    req.user = {
      id: String(user._id),
      role: user.role,
      facilityId: user.facilityId ? String(user.facilityId) : null,
    }
    return next()
  } catch (error) {
    return next(error)
  }
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'You do not have permission to perform this action' })
    }
    return next()
  }
}

export function assertFacilityAccess(req, facilityId) {
  return req.user.role === 'admin'
    || (req.user.role === 'facilityManager' && req.user.facilityId === String(facilityId))
}
