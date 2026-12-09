import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import bcrypt from 'bcryptjs'
import mongoose from 'mongoose'
import request from 'supertest'
import { MongoMemoryServer } from 'mongodb-memory-server'
import app from '../src/app.js'
import { User } from '../src/models/index.js'

const secret = 'password-recovery-test-secret-with-at-least-thirty-two-characters'
const originalEnvironment = {
  JWT_SECRET: process.env.JWT_SECRET,
  EMAIL_PROVIDER: process.env.EMAIL_PROVIDER,
  RESEND_API_KEY: process.env.RESEND_API_KEY,
  EMAIL_FROM: process.env.EMAIL_FROM,
}
const originalFetch = globalThis.fetch
const originalConsoleError = console.error
let database
let emails
let failEmailDelivery = false
let deliveryErrors

before(async () => {
  process.env.JWT_SECRET = secret
  process.env.EMAIL_PROVIDER = 'resend'
  process.env.RESEND_API_KEY = 'test-resend-key'
  process.env.EMAIL_FROM = 'AUSHADYN <no-reply@example.test>'
  emails = []
  deliveryErrors = []
  globalThis.fetch = async (_url, options) => {
    emails.push(JSON.parse(options.body))
    return { ok: !failEmailDelivery, status: failEmailDelivery ? 503 : 200 }
  }
  console.error = (...args) => deliveryErrors.push(args)
  database = await MongoMemoryServer.create({ instance: { launchTimeout: 30000 } })
  await mongoose.connect(database.getUri())
  await Promise.all(Object.values(mongoose.models).map(model => model.init()))
  await User.create([
    { fullName: 'Recovery User', email: 'recovery@example.test', passwordHash: await bcrypt.hash('Initial-password-2026!', 4), role: 'admin' },
    { fullName: 'Reset User', email: 'reset@example.test', passwordHash: await bcrypt.hash('Initial-password-2026!', 4), role: 'admin' },
    { fullName: 'Expired User', email: 'expired@example.test', passwordHash: await bcrypt.hash('Initial-password-2026!', 4), role: 'admin' },
    { fullName: 'Delivery Failure User', email: 'delivery-failure@example.test', passwordHash: await bcrypt.hash('Initial-password-2026!', 4), role: 'admin' },
  ])
})

after(async () => {
  await mongoose.disconnect()
  await database?.stop()
  globalThis.fetch = originalFetch
  console.error = originalConsoleError
  for (const [key, value] of Object.entries(originalEnvironment)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
})

async function requestOtp(email) {
  return request(app).post('/api/auth/password-reset/request').send({ email })
}

async function verifyOtp(email, otp) {
  return request(app).post('/api/auth/password-reset/verify').send({ email, otp })
}

test('email OTP recovery enforces delivery, cooldown, expiry, attempt limits and one-time password reset', async () => {
  const initial = await requestOtp('recovery@example.test')
  assert.equal(initial.status, 202, initial.text)
  assert.equal(initial.body.expiresInSeconds, 300)
  assert.equal(initial.body.resendAfterSeconds, 60)
  const delivery = emails[0]
  assert.equal(delivery.subject, 'Your AUSHADYN Password Reset Verification Code')
  assert.match(delivery.html, /AUSHADYN/)
  const otp = delivery.text.match(/code is (\d{6})/)[1]
  const recoveryUser = await User.findOne({ email: 'recovery@example.test' })
    .select('+passwordResetOtpHash +passwordResetOtpExpiresAt +passwordResetOtpAttempts')
  assert.notEqual(recoveryUser.passwordResetOtpHash, otp)
  assert.ok(recoveryUser.passwordResetOtpExpiresAt > new Date())
  assert.equal(recoveryUser.passwordResetOtpAttempts, 0)

  const unknown = await requestOtp('unknown@example.test')
  assert.deepEqual(unknown.body, initial.body)
  assert.equal(emails.length, 1)

  const cooldown = await request(app).post('/api/auth/password-reset/resend')
    .send({ email: 'recovery@example.test' })
  assert.deepEqual(cooldown.body, initial.body)
  assert.equal(emails.length, 1)

  const wrongCode = otp === '000000' ? '000001' : '000000'
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const invalid = await verifyOtp('recovery@example.test', wrongCode)
    assert.equal(invalid.status, 400)
    assert.match(invalid.body.error, /invalid or expired/i)
  }
  assert.equal((await verifyOtp('recovery@example.test', otp)).status, 400)

  const resetRequest = await requestOtp('reset@example.test')
  assert.equal(resetRequest.status, 202, resetRequest.text)
  const resetOtp = emails[1].text.match(/code is (\d{6})/)[1]
  const existingSession = await request(app).post('/api/auth/login').send({
    email: 'reset@example.test',
    password: 'Initial-password-2026!',
  })
  assert.equal(existingSession.status, 200, existingSession.text)

  const verified = await verifyOtp('reset@example.test', resetOtp)
  assert.equal(verified.status, 200, verified.text)
  assert.match(verified.body.resetToken, /^[a-f0-9]{64}$/)
  assert.equal((await verifyOtp('reset@example.test', resetOtp)).status, 400)
  assert.equal((await request(app).post('/api/auth/password-reset/confirm').send({
    resetToken: '0'.repeat(64),
    password: 'Replacement-password-2026!',
  })).status, 400)

  const updated = await request(app).post('/api/auth/password-reset/confirm').send({
    resetToken: verified.body.resetToken,
    password: 'Replacement-password-2026!',
  })
  assert.equal(updated.status, 200, updated.text)
  assert.equal(updated.body.sessionsRevoked, true)
  assert.equal((await request(app).get('/api/auth/me')
    .set('Authorization', `Bearer ${existingSession.body.token}`)).status, 401)
  assert.equal((await request(app).post('/api/auth/password-reset/confirm').send({
    resetToken: verified.body.resetToken,
    password: 'Another-replacement-2026!',
  })).status, 400)
  assert.equal((await request(app).post('/api/auth/login').send({
    email: 'reset@example.test',
    password: 'Initial-password-2026!',
  })).status, 401)
  assert.equal((await request(app).post('/api/auth/login').send({
    email: 'reset@example.test',
    password: 'Replacement-password-2026!',
  })).status, 200)

  const expiredRequest = await requestOtp('expired@example.test')
  assert.equal(expiredRequest.status, 202, expiredRequest.text)
  const expiredOtp = emails[2].text.match(/code is (\d{6})/)[1]
  await User.updateOne({ email: 'expired@example.test' }, {
    $set: { passwordResetOtpExpiresAt: new Date(Date.now() - 1000) },
  })
  assert.equal((await verifyOtp('expired@example.test', expiredOtp)).status, 400)

  failEmailDelivery = true
  const failedDelivery = await requestOtp('delivery-failure@example.test')
  failEmailDelivery = false
  assert.deepEqual(failedDelivery.body, initial.body)
  const failedUser = await User.findOne({ email: 'delivery-failure@example.test' })
    .select('+passwordResetOtpHash +passwordResetOtpExpiresAt')
  assert.equal(failedUser.passwordResetOtpHash, null)
  assert.equal(failedUser.passwordResetOtpExpiresAt, null)
  assert.equal(deliveryErrors.length, 1)
  assert.match(deliveryErrors[0][1].reason, /HTTP 503/)
  assert.doesNotMatch(JSON.stringify(deliveryErrors), /delivery-failure@example\.test|\d{6}/)

  for (let attempt = 0; attempt < 3; attempt += 1) {
    assert.equal((await requestOtp('unknown@example.test')).status, 202)
  }
  assert.equal((await requestOtp('unknown@example.test')).status, 202)
  assert.equal((await requestOtp('unknown@example.test')).status, 429)
})
