import assert from 'node:assert/strict'
import test from 'node:test'
import jwt from 'jsonwebtoken'
import { authenticate, requireRole, signAccessToken } from '../src/middleware/auth.js'

test('access tokens carry signed role, facility and session-version claims', t => {
  const previousSecret = process.env.JWT_SECRET
  process.env.JWT_SECRET = 'test-secret-that-is-long-enough-for-signing-tokens'
  t.after(() => {
    if (previousSecret === undefined) delete process.env.JWT_SECRET
    else process.env.JWT_SECRET = previousSecret
  })

  const token = signAccessToken({
    _id: 'facility-manager-1',
    role: 'facilityManager',
    facilityId: 'facility-a',
    sessionVersion: 4,
  })
  const claims = jwt.verify(token, process.env.JWT_SECRET, {
    algorithms: ['HS256'],
    audience: 'mediguard-client',
    issuer: 'mediguard-ai',
  })
  assert.equal(claims.sub, 'facility-manager-1')
  assert.equal(claims.role, 'facilityManager')
  assert.equal(claims.facilityId, 'facility-a')
  assert.equal(claims.sessionVersion, 4)
})

test('authentication rejects missing bearer credentials without querying the database', () => {
  const request = { get: () => '' }
  const response = {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this },
    json(body) { this.body = body; return this },
  }
  let nextCalled = false
  authenticate(request, response, () => { nextCalled = true })
  assert.equal(nextCalled, false)
  return new Promise(resolve => setImmediate(resolve)).then(() => {
    assert.equal(response.statusCode, 401)
    assert.equal(response.body.error, 'Authentication required')
  })
})

test('role guard blocks a facility manager from administrator actions', () => {
  const request = { user: { role: 'facilityManager' } }
  const response = {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this },
    json(body) { this.body = body; return this },
  }
  requireRole('admin')(request, response, () => assert.fail('Facility manager must not pass administrator authorization'))
  assert.equal(response.statusCode, 403)
  assert.equal(response.body.error, 'You do not have permission to perform this action')
})
