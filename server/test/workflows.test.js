import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import bcrypt from 'bcryptjs'
import mongoose from 'mongoose'
import request from 'supertest'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import app from '../src/app.js'
import {
  AuditEvent,
  ConsumptionHistory,
  HealthcareFacility,
  Inventory,
  Medicine,
  TransferRequest,
  User,
} from '../src/models/index.js'

const secret = 'integration-test-secret-with-at-least-thirty-two-characters'
const originalSecret = process.env.JWT_SECRET
let replicaSet
let ids
let tokens

before(async () => {
  process.env.JWT_SECRET = secret
  replicaSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } })
  await mongoose.connect(replicaSet.getUri())
  await mongoose.connection.dropDatabase()
  await Promise.all(Object.values(mongoose.models).map(model => model.init()))

  const [sourceFacility, destinationFacility, otherFacility] = await HealthcareFacility.create([
    { facilityName: 'North Community Clinic', facilityType: 'Clinic', city: 'Northfield' },
    { facilityName: 'Central Medical Centre', facilityType: 'Hospital', city: 'Central' },
    { facilityName: 'West Community Clinic', facilityType: 'Clinic', city: 'Westhaven' },
  ])
  const medicine = await Medicine.create({
    medicineName: 'Amoxicillin 500 mg',
    genericName: 'Amoxicillin',
    category: 'Antibiotic',
    unit: 'capsules',
    safetyStockLevel: 0,
    supplierLeadTime: 1,
  })
  const passwordHash = await bcrypt.hash('Integration-password-2026!', 4)
  const [admin, sourceManager, destinationManager] = await User.create([
    { fullName: 'Test Administrator', email: 'admin@example.test', passwordHash, role: 'admin' },
    { fullName: 'Source Manager', email: 'source@example.test', passwordHash, role: 'facilityManager', facilityId: sourceFacility._id },
    { fullName: 'Destination Manager', email: 'destination@example.test', passwordHash, role: 'facilityManager', facilityId: destinationFacility._id },
  ])
  ids = {
    admin: String(admin._id),
    sourceFacility: String(sourceFacility._id),
    destinationFacility: String(destinationFacility._id),
    otherFacility: String(otherFacility._id),
    medicine: String(medicine._id),
  }
  tokens = {
    admin: await login('admin@example.test'),
    source: await login('source@example.test'),
    destination: await login('destination@example.test'),
  }
})

after(async () => {
  await mongoose.disconnect()
  await replicaSet?.stop()
  if (originalSecret === undefined) delete process.env.JWT_SECRET
  else process.env.JWT_SECRET = originalSecret
})

async function login(email, password = 'Integration-password-2026!') {
  const response = await request(app).post('/api/auth/login').send({
    email,
    password,
  })
  assert.equal(response.status, 200, response.text)
  return response.body.token
}

function auth(token) {
  return { Authorization: `Bearer ${token}` }
}

async function addBatch(token, facilityId, batchNumber, quantityAvailable) {
  const response = await request(app).post('/api/inventory').set(auth(token)).send({
    facilityId,
    medicineId: ids.medicine,
    batchNumber,
    quantityAvailable,
    expiryDate: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString(),
    supplier: 'Verified regional supplier',
    safetyStockLevel: 0,
    supplierLeadTime: 1,
  })
  assert.equal(response.status, 201, response.text)
  return response.body.id
}

test('MongoDB workflows enforce inventory audit, transfer reconciliation, role scope and report filters', async t => {
  await t.test('inventory CRUD validates quantities and preserves actor-attributed history', async () => {
    const batchId = await addBatch(tokens.source, ids.sourceFacility, 'AUDIT-TEST-1', 18)
    const invalid = await request(app).put(`/api/inventory/${batchId}`)
      .set(auth(tokens.source)).send({ quantityAvailable: -1 })
    assert.equal(invalid.status, 400)

    const update = await request(app).put(`/api/inventory/${batchId}`)
      .set(auth(tokens.source)).send({ quantityAvailable: 14, supplier: 'Updated supplier' })
    assert.equal(update.status, 200, update.text)

    const history = await request(app).get(`/api/inventory/${batchId}/audit`).set(auth(tokens.source))
    assert.equal(history.status, 200, history.text)
    assert.deepEqual(history.body.map(event => event.action), ['updated', 'created'])
    assert.equal(history.body[0].actor, 'Source Manager')
    assert.equal(history.body[0].before.quantityAvailable, 18)
    assert.equal(history.body[0].after.quantityAvailable, 14)

    const deletion = await request(app).delete(`/api/inventory/${batchId}`).set(auth(tokens.source))
    assert.equal(deletion.status, 200, deletion.text)
    const retainedHistory = await request(app).get(`/api/inventory/${batchId}/audit`).set(auth(tokens.source))
    assert.equal(retainedHistory.status, 200, retainedHistory.text)
    assert.equal(retainedHistory.body[0].action, 'deleted')
    assert.equal(await Inventory.exists({ _id: batchId }), null)
  })

  await t.test('medicine records can be edited and deleted with audit events', async () => {
    const created = await request(app).post('/api/medicines').set(auth(tokens.admin)).send({
      medicineName: 'Test saline solution',
      genericName: 'Sodium chloride',
      category: 'Fluid',
      unit: 'bags',
      manufacturer: 'Test manufacturer',
    })
    assert.equal(created.status, 201, created.text)

    const updated = await request(app).put(`/api/medicines/${created.body.id}`).set(auth(tokens.admin)).send({
      manufacturer: 'Updated manufacturer',
    })
    assert.equal(updated.status, 200, updated.text)
    const history = await request(app).get(`/api/medicines/${created.body.id}/audit`).set(auth(tokens.admin))
    assert.equal(history.status, 200, history.text)
    assert.equal(history.body[0].actor, 'Test Administrator')
    assert.ok(history.body.some(event => event.action === 'created'))
    assert.ok(history.body.some(event => event.action === 'updated'))

    const deleted = await request(app).delete(`/api/medicines/${created.body.id}`).set(auth(tokens.admin))
    assert.equal(deleted.status, 200, deleted.text)
    assert.ok(await AuditEvent.exists({ entityType: 'medicine', entityId: created.body.id, action: 'deleted' }))
  })

  await t.test('administrator creates a facility manager and facility access is enforced', async () => {
    const created = await request(app).post('/api/users').set(auth(tokens.admin)).send({
      fullName: 'Restricted Manager',
      email: 'restricted@example.test',
      password: 'Another-integration-password-2026!',
      role: 'facilityManager',
      facilityId: ids.otherFacility,
    })
    assert.equal(created.status, 201, created.text)
    const restrictedPassword = 'Another-integration-password-2026!'
    const restrictedToken = await login('restricted@example.test', restrictedPassword)
    const denied = await request(app).get(`/api/inventory/facility/${ids.sourceFacility}`)
      .set(auth(restrictedToken))
    assert.equal(denied.status, 403)

    const assigned = await request(app).put(`/api/users/${created.body.id}`).set(auth(tokens.admin)).send({
      facilityId: ids.destinationFacility,
    })
    assert.equal(assigned.status, 200, assigned.text)
    assert.equal(assigned.body.sessionsRevoked, true)
    const revokedByAssignment = await request(app).get('/api/auth/me').set(auth(restrictedToken))
    assert.equal(revokedByAssignment.status, 401)
    const reassignedToken = await login('restricted@example.test', restrictedPassword)
    const permitted = await request(app).get(`/api/inventory/facility/${ids.destinationFacility}`)
      .set(auth(reassignedToken))
    assert.equal(permitted.status, 200, permitted.text)
    const deniedAfterAssignment = await request(app).get(`/api/inventory/facility/${ids.sourceFacility}`)
      .set(auth(reassignedToken))
    assert.equal(deniedAfterAssignment.status, 403)

    const selfElevation = await request(app).put(`/api/users/${ids.admin}`)
      .set(auth(tokens.admin)).send({ role: 'facilityManager', facilityId: ids.otherFacility })
    assert.equal(selfElevation.status, 409)

    const deactivated = await request(app).put(`/api/users/${created.body.id}`)
      .set(auth(tokens.admin)).send({ active: false })
    assert.equal(deactivated.status, 200, deactivated.text)
    const revoked = await request(app).get('/api/auth/me').set(auth(reassignedToken))
    assert.equal(revoked.status, 401)
  })

  await t.test('redistribution moves stock only on receipt and permits each transition once', async () => {
    const sourceBatchId = await addBatch(tokens.source, ids.sourceFacility, 'TRANSFER-SOURCE-1', 120)
    const destinationBatchId = await addBatch(tokens.destination, ids.destinationFacility, 'TRANSFER-DEST-1', 3)
    const now = new Date()
    const history = []
    for (let day = 1; day <= 10; day += 1) {
      const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - day))
      history.push(
        { facilityId: ids.sourceFacility, medicineId: ids.medicine, date, quantityConsumed: 1 },
        { facilityId: ids.destinationFacility, medicineId: ids.medicine, date, quantityConsumed: 10 },
      )
    }
    await ConsumptionHistory.insertMany(history)

    const generated = await request(app).post('/api/redistribution/generate')
      .set(auth(tokens.admin)).send({})
    assert.equal(generated.status, 200, generated.text)
    const recommendation = generated.body.data.find(item => item.sourceFacilityId === ids.sourceFacility
      && item.destinationFacilityId === ids.destinationFacility
      && item.medicineId === ids.medicine)
    assert.ok(recommendation, 'expected a recommendation from the seeded stock and consumption records')

    const approved = await request(app).post(`/api/redistribution/${recommendation.id}/approve`)
      .set(auth(tokens.admin)).send({})
    assert.equal(approved.status, 200, approved.text)
    assert.equal(approved.body.status, 'Approved')
    const duplicateApproval = await request(app).post(`/api/redistribution/${recommendation.id}/approve`)
      .set(auth(tokens.admin)).send({})
    assert.equal(duplicateApproval.status, 409)

    const transfer = await TransferRequest.findOne({ transferId: approved.body.transferId }).lean()
    assert.equal(transfer.status, 'Approved')
    assert.equal(await Inventory.countDocuments({ facilityId: ids.destinationFacility }), 1)

    const dispatchBody = {
      dispatchedQuantity: approved.body.quantity,
      dispatchReference: 'DISPATCH-TEST-001',
      dispatchNotes: 'Sealed and handed to the authorized courier',
    }
    const dispatched = await request(app).post(`/api/transfers/${transfer.transferId}/dispatch`)
      .set(auth(tokens.source)).send(dispatchBody)
    assert.equal(dispatched.status, 200, dispatched.text)
    assert.equal(dispatched.body.status, 'Dispatched')
    assert.equal((await Inventory.findById(sourceBatchId).lean()).quantityAvailable, 120 - approved.body.quantity)
    assert.equal(await Inventory.countDocuments({ facilityId: ids.destinationFacility }), 1)
    const duplicateDispatch = await request(app).post(`/api/transfers/${transfer.transferId}/dispatch`)
      .set(auth(tokens.source)).send(dispatchBody)
    assert.equal(duplicateDispatch.status, 409)

    const quantityReceived = approved.body.quantity - 1
    const missingReason = await request(app).post(`/api/transfers/${transfer.transferId}/receive`)
      .set(auth(tokens.destination)).send({ receivedQuantity: quantityReceived })
    assert.equal(missingReason.status, 400)
    const received = await request(app).post(`/api/transfers/${transfer.transferId}/receive`)
      .set(auth(tokens.destination)).send({
        receivedQuantity: quantityReceived,
        discrepancyReason: 'One unit was damaged in transit',
      })
    assert.equal(received.status, 200, received.text)
    assert.equal(received.body.status, 'Received')
    assert.equal(received.body.receivedQuantity, quantityReceived)
    assert.equal(await Inventory.countDocuments({ facilityId: ids.destinationFacility }), 2)
    assert.equal((await Inventory.findById(destinationBatchId).lean()).quantityAvailable, 3)
    const duplicateReceipt = await request(app).post(`/api/transfers/${transfer.transferId}/receive`)
      .set(auth(tokens.destination)).send({
        receivedQuantity: quantityReceived,
        discrepancyReason: 'Duplicate receipt attempt',
      })
    assert.equal(duplicateReceipt.status, 409)

    const completed = await request(app).post(`/api/transfers/${transfer.transferId}/complete`)
      .set(auth(tokens.destination)).send({})
    assert.equal(completed.status, 200, completed.text)
    assert.equal(completed.body.status, 'Completed')
    const duplicateCompletion = await request(app).post(`/api/transfers/${transfer.transferId}/complete`)
      .set(auth(tokens.destination)).send({})
    assert.equal(duplicateCompletion.status, 409)

    const regenerated = await request(app).post('/api/redistribution/generate')
      .set(auth(tokens.admin)).send({})
    assert.equal(regenerated.status, 200, regenerated.text)
    const nextRecommendation = regenerated.body.data.find(item => item.sourceFacilityId === ids.sourceFacility
      && item.destinationFacilityId === ids.destinationFacility
      && item.medicineId === ids.medicine)
    assert.ok(nextRecommendation, 'expected a new recommendation after partial receipt')
    const rejected = await request(app).post(`/api/redistribution/${nextRecommendation.id}/reject`)
      .set(auth(tokens.admin)).send({ notes: 'Retain the remaining stock for local demand' })
    assert.equal(rejected.status, 200, rejected.text)
    assert.equal(rejected.body.status, 'Rejected')
    const unchangedAfterRejection = await Inventory.findById(sourceBatchId).lean()
    assert.equal(unchangedAfterRejection.quantityAvailable, 120 - approved.body.quantity)

    const historyResponse = await request(app).get('/api/transfer-requests').set(auth(tokens.destination))
    const completedTransfer = historyResponse.body.find(item => item.transferId === transfer.transferId)
    assert.equal(completedTransfer.status, 'Completed')
    assert.equal(completedTransfer.dispatchedBy, 'Source Manager')
    assert.equal(completedTransfer.receivedBy, 'Destination Manager')
    assert.equal(completedTransfer.discrepancyReason, 'One unit was damaged in transit')
    assert.deepEqual(completedTransfer.history.map(event => event.status), [
      'Approved', 'Dispatched', 'Received', 'Completed',
    ])
    const rejectedTransfer = historyResponse.body.find(item => item.transferId === rejected.body.transferId)
    assert.equal(rejectedTransfer.status, 'Rejected')
    assert.equal(rejectedTransfer.history[0].actor, 'Test Administrator')

    const regeneratedAgain = await request(app).post('/api/redistribution/generate')
      .set(auth(tokens.admin)).send({})
    const zeroReceiptRecommendation = regeneratedAgain.body.data.find(item => item.sourceFacilityId === ids.sourceFacility
      && item.destinationFacilityId === ids.destinationFacility
      && item.medicineId === ids.medicine)
    assert.ok(zeroReceiptRecommendation, 'expected a recommendation for the remaining destination shortage')
    const zeroReceiptApproval = await request(app).post(`/api/redistribution/${zeroReceiptRecommendation.id}/approve`)
      .set(auth(tokens.admin)).send({})
    assert.equal(zeroReceiptApproval.status, 200, zeroReceiptApproval.text)
    const zeroReceiptTransferId = zeroReceiptApproval.body.transferId
    const zeroDispatch = await request(app).post(`/api/transfers/${zeroReceiptTransferId}/dispatch`)
      .set(auth(tokens.source)).send({
        dispatchedQuantity: zeroReceiptApproval.body.quantity,
        dispatchReference: 'DISPATCH-ZERO-RECEIPT-001',
      })
    assert.equal(zeroDispatch.status, 200, zeroDispatch.text)
    const zeroReceipt = await request(app).post(`/api/transfers/${zeroReceiptTransferId}/receive`)
      .set(auth(tokens.destination)).send({
        receivedQuantity: 0,
        discrepancyReason: 'The shipment was lost before reaching the facility',
      })
    assert.equal(zeroReceipt.status, 200, zeroReceipt.text)
    assert.equal(zeroReceipt.body.receivedQuantity, 0)
    assert.equal((await Inventory.findOne({ sourceTransferId: zeroReceiptTransferId }).lean()).quantityAvailable, 0)
  })

  await t.test('reports apply inclusive date, facility and medicine filters', async () => {
    const today = new Date().toISOString().slice(0, 10)
    const report = await request(app).get('/api/reports').query({
      type: 'inventory',
      startDate: today,
      endDate: today,
      facilityId: ids.sourceFacility,
      medicineId: ids.medicine,
    }).set(auth(tokens.admin))
    assert.equal(report.status, 200, report.text)
    assert.ok(report.body.total > 0)
    assert.ok(report.body.rows.every(row => row.facility === 'North Community Clinic'))
    assert.ok(report.body.rows.every(row => row.medicine === 'Amoxicillin 500 mg'))

    const empty = await request(app).get('/api/reports').query({
      type: 'inventory',
      startDate: '2000-01-01',
      endDate: '2000-01-02',
      facilityId: ids.sourceFacility,
      medicineId: ids.medicine,
    }).set(auth(tokens.admin))
    assert.equal(empty.status, 200, empty.text)
    assert.equal(empty.body.total, 0)

    const reversed = await request(app).get('/api/reports').query({
      type: 'inventory', startDate: today, endDate: '2000-01-01',
    }).set(auth(tokens.admin))
    assert.equal(reversed.status, 400)
  })

  await t.test('authentication and prediction behavior remain available with MongoDB', async () => {
    const loginResponse = await request(app).post('/api/auth/login').send({
      email: 'source@example.test',
      password: 'Integration-password-2026!',
    })
    assert.equal(loginResponse.status, 200, loginResponse.text)
    const predictions = await request(app).post('/api/predictions/generate')
      .set(auth(tokens.source)).send({ facilityId: ids.sourceFacility })
    assert.equal(predictions.status, 200, predictions.text)
    assert.ok(Array.isArray(predictions.body.data))
    assert.ok(predictions.body.data.every(row => row.facility_id === ids.sourceFacility))

    const profile = await request(app).put('/api/profile').set(auth(tokens.source)).send({
      fullName: 'Updated Source Manager',
      email: 'source.updated@example.test',
    })
    assert.equal(profile.status, 200, profile.text)
    const password = await request(app).post('/api/profile/password').set(auth(tokens.source)).send({
      currentPassword: 'Integration-password-2026!',
      newPassword: 'New-integration-password-2026!',
    })
    assert.equal(password.status, 200, password.text)
    const oldSession = await request(app).get('/api/auth/me').set(auth(tokens.source))
    assert.equal(oldSession.status, 401)
    const newSession = await request(app).post('/api/auth/login').send({
      email: 'source.updated@example.test',
      password: 'New-integration-password-2026!',
    })
    assert.equal(newSession.status, 200, newSession.text)
  })
})
