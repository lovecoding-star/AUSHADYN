import assert from 'node:assert/strict'
import test from 'node:test'
import request from 'supertest'
import app from '../src/app.js'

test('health endpoint reports unavailable database connections without claiming success', async () => {
  const response = await request(app).get('/api/health')
  assert.equal(response.status, 503)
  assert.equal(response.body.status, 'unavailable')
  assert.equal(response.body.database, 'mongodb')
})
