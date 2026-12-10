import { Router } from 'express'
import rateLimit from 'express-rate-limit'
import mongoose from 'mongoose'
import bcrypt from 'bcryptjs'
import { createHash, randomBytes } from 'node:crypto'
import { sendPasswordResetOtp } from '../services/emailService.js'
import { z } from 'zod'
import {
  AuditEvent,
  ConsumptionHistory,
  HealthcareFacility,
  Inventory,
  Medicine,
  Notification,
  Prediction,
  ProcurementRecommendation,
  RedistributionRecommendation,
  TransferRequest,
  User,
} from '../models/index.js'
import { authenticate, assertFacilityAccess, requireRole, signAccessToken } from '../middleware/auth.js'
import { validateRequest } from '../middleware/validate.js'
import { analyzeConsumption, calculateForecast } from '../services/forecasting.js'
import { analyzeExpiry } from '../services/expiryEngine.js'
import { generateRedistributionRecommendations } from '../services/redistributionEngine.js'
import { calculateProcurement } from '../services/procurementEngine.js'
import { explainPrediction } from '../services/decisionEngine.js'
import {
  INDIA_STATE_CATALOG,
  INDIA_DISTRICT_CATALOG,
} from '../migrations/geography.js'
const router = Router()
const objectId = z.string().refine(value => mongoose.isValidObjectId(value), 'Must be a valid MongoDB ObjectId')
const loginLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many login attempts; try again later' },
})

const facilityBody = z.object({
  facilityName: z.string().trim().min(2).max(160),
  facilityType: z.string().trim().min(2).max(80),
  address: z.string().trim().max(240).optional(),
  city: z.string().trim().min(2).max(100),
  state: z.string().trim().max(100).optional(),
  stateId: z.string().trim().max(10).optional(),
  districtId: z.string().trim().max(40).optional(),
  district: z.string().trim().max(100).optional(),
  postalCode: z.string().trim().max(20).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  contactInformation: z.object({
    phone: z.string().trim().max(40).optional(),
    email: z.union([z.string().trim().email(), z.literal('')]).optional(),
  }).optional(),
  status: z.enum(['active', 'inactive', 'maintenance']).optional(),
})
const medicineBody = z.object({
  medicineName: z.string().trim().min(2).max(160),
  genericName: z.string().trim().min(2).max(160),
  category: z.string().trim().min(2).max(100),
  unit: z.string().trim().min(1).max(40).optional(),
  manufacturer: z.string().trim().max(120).optional(),
  minimumStockLevel: z.number().min(0).optional(),
  safetyStockLevel: z.number().min(0).optional(),
  supplierLeadTime: z.number().int().min(1).max(365).optional(),
})
const inventoryBody = z.object({
  facilityId: objectId,
  medicineId: objectId,
  batchNumber: z.string().trim().min(1).max(100),
  quantityAvailable: z.number().int().min(0).max(100000000),
  expiryDate: z.coerce.date(),
  storageConditions: z.string().trim().max(240).optional(),
  supplier: z.string().trim().max(120).optional(),
  safetyStockLevel: z.number().min(0).optional(),
  supplierLeadTime: z.number().int().min(1).max(365).optional(),
})
const consumptionBody = z.object({
  facilityId: objectId,
  medicineId: objectId,
  date: z.coerce.date(),
  quantityConsumed: z.number().min(0).max(100000000),
  consumptionPeriod: z.literal('daily').optional(),
})
const registerBody = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254),
  password: z.string().min(12).max(256),
  facilityId: objectId,
})
const resetRequestBody = z.object({ email: z.string().trim().email().max(254) })
const resetVerifyBody = z.object({ email: z.string().trim().email().max(254), otp: z.string().regex(/^\d{6}$/) })
const resetConfirmBody = z.object({ resetToken: z.string().trim().length(64), password: z.string().min(12).max(256) })
const inventoryUpdateBody = z.object({
  batchNumber: z.string().trim().min(1).max(100).optional(),
  quantityAvailable: z.number().int().min(0).max(100000000).optional(),
  expiryDate: z.coerce.date().optional(),
  storageConditions: z.string().trim().max(240).optional(),
  supplier: z.string().trim().max(120).optional(),
  safetyStockLevel: z.number().min(0).max(100000000).optional(),
  supplierLeadTime: z.number().int().min(1).max(365).optional(),
}).refine(body => Object.keys(body).length > 0, 'At least one field is required')
const userFields = {
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254),
  role: z.enum(['admin', 'facilityManager']),
  facilityId: z.union([objectId, z.literal(''), z.null()]).optional(),
  active: z.boolean().optional(),
}
const userCreateBody = z.object({
  ...userFields,
  password: z.string().min(12).max(256),
})
const userUpdateBody = z.object({
  fullName: userFields.fullName.optional(),
  email: userFields.email.optional(),
  role: userFields.role.optional(),
  facilityId: userFields.facilityId,
  active: userFields.active,
}).refine(body => Object.keys(body).length > 0, 'At least one field is required')
const profileUpdateBody = z.object({
  fullName: userFields.fullName.optional(),
  email: userFields.email.optional(),
}).refine(body => Object.keys(body).length > 0, 'At least one field is required')
const passwordChangeBody = z.object({
  currentPassword: z.string().min(1).max(256),
  newPassword: z.string().min(12).max(256),
}).refine(body => body.currentPassword !== body.newPassword, {
  message: 'New password must be different from the current password',
  path: ['newPassword'],
})
const dispatchBody = z.object({
  dispatchedQuantity: z.number().int().min(1).max(100000000),
  dispatchReference: z.string().trim().min(1).max(120),
  dispatchNotes: z.string().trim().max(1200).optional(),
})
const receiveBody = z.object({
  receivedQuantity: z.number().int().min(0).max(100000000),
  discrepancyReason: z.string().trim().max(1200).optional(),
})
const reportQuery = z.object({
  type: z.enum(['inventory', 'consumption', 'stockout', 'expiry', 'transfers']).default('inventory'),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  facilityId: objectId.optional(),
  medicineId: objectId.optional(),
})

function httpError(status, message) {
  const error = new Error(message)
  error.status = status
  return error
}

const passwordResetResponse = { message: 'If an active account matches that email, a verification code has been sent if the account exists.', expiresInSeconds: 300, resendAfterSeconds: 60 }
const passwordResetRequestBuckets = new Map()
function enforcePasswordResetRequestLimit(email, ip) {
  const key = email + ':' + ip; const now = Date.now(); const bucket = passwordResetRequestBuckets.get(key)
  if (bucket !== undefined && now - bucket.startedAt < 900000 && bucket.count >= 5) throw httpError(429, 'Too many password reset requests. Try again later.')
  if (bucket === undefined || now - bucket.startedAt >= 900000) passwordResetRequestBuckets.set(key, { startedAt: now, count: 1 }); else bucket.count += 1
}
async function issuePasswordResetOtp(user, email) {
  const otp = String(randomBytes(4).readUInt32BE(0) % 1000000).padStart(6, '0')
  user.passwordResetOtpHash = createHash('sha256').update(otp).digest('hex'); user.passwordResetOtpExpiresAt = new Date(Date.now() + 300000); user.passwordResetOtpAttempts = 0; user.passwordResetOtpResendAfter = new Date(Date.now() + 60000); await user.save()
  try { await sendPasswordResetOtp({ email, otp }) } catch (error) { user.passwordResetOtpHash = null; user.passwordResetOtpExpiresAt = null; user.passwordResetOtpAttempts = 0; user.passwordResetOtpResendAfter = null; await user.save(); console.error('Password reset email delivery failed', { reason: error.message }) }
}

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next)
}

function parsePage(req, res) {
  const parsed = z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(500).default(100),
  }).safeParse(req.query)
  if (!parsed.success) throw httpError(400, 'page must be a positive integer and limit must be between 1 and 500')
  return parsed.data
}

function sendPage(res, req, rows) {
  const { page, limit } = parsePage(req, res)
  const start = (page - 1) * limit
  res.set('X-Total-Count', String(rows.length))
  res.set('X-Page', String(page))
  res.set('X-Page-Size', String(limit))
  return res.json(rows.slice(start, start + limit))
}

function scopedFacilityId(req, requestedId) {
  if (req.user.role === 'facilityManager') {
    if (!req.user.facilityId) throw httpError(403, 'Facility manager account has no assigned facility')
    if (requestedId && String(requestedId) !== req.user.facilityId) throw httpError(403, 'You cannot access another facility')
    return req.user.facilityId
  }
  return requestedId ? String(requestedId) : null
}

function assertCanManageFacility(req, facilityId) {
  if (!assertFacilityAccess(req, facilityId)) throw httpError(403, 'You cannot manage another facility')
}

function riskLabel(risk) {
  return risk.charAt(0).toUpperCase() + risk.slice(1)
}

function pairKey(facilityId, medicineId) {
  return `${String(facilityId)}:${String(medicineId)}`
}

function dateIso(value) {
  return value ? new Date(value).toISOString().slice(0, 10) : null
}

function entitySnapshot(row, fields) {
  return Object.fromEntries(fields.map(field => {
    const value = row[field]
    return [field, value instanceof Date ? value.toISOString() : value === undefined ? null : value]
  }))
}

function auditEvent({ entityType, entityId, facilityId = null, medicineId = null, actorId, action, before = null, after = null, notes = '' }) {
  const keys = new Set([...Object.keys(before || {}), ...Object.keys(after || {})])
  const changedFields = [...keys].filter(key => JSON.stringify(before?.[key]) !== JSON.stringify(after?.[key]))
  return {
    entityType,
    entityId: String(entityId),
    facilityId,
    medicineId,
    actorId,
    action,
    changedFields,
    before,
    after,
    notes,
  }
}

function auditInventorySnapshot(row) {
  return entitySnapshot(row, [
    'facilityId', 'medicineId', 'batchNumber', 'quantityAvailable', 'expiryDate',
    'storageConditions', 'supplier', 'safetyStockLevel', 'supplierLeadTime',
    'sourceTransferId', 'originalBatchNumber',
  ])
}

function auditMedicineSnapshot(row) {
  return entitySnapshot(row, [
    'medicineName', 'genericName', 'category', 'unit', 'manufacturer',
    'minimumStockLevel', 'safetyStockLevel', 'supplierLeadTime',
  ])
}

function assertTransferFacility(req, transfer, side) {
  if (req.user.role === 'admin') return
  const allowedFacilityId = side === 'source' ? transfer.sourceFacilityId : transfer.destinationFacilityId
  if (req.user.facilityId !== String(allowedFacilityId)) {
    throw httpError(403, `Only the ${side} facility manager or an administrator can perform this action`)
  }
}

async function loadNetwork({ facilityId = null, now = new Date() } = {}) {
  const facilityFilter = { status: 'active' }
  if (facilityId) facilityFilter._id = facilityId
  const facilities = await HealthcareFacility.find(facilityFilter).lean()
  const facilityIds = facilities.map(row => row._id)
  const [medicines, batches, histories] = await Promise.all([
    Medicine.find().lean(),
    Inventory.find({ facilityId: { $in: facilityIds } }).lean(),
    ConsumptionHistory.find({
      facilityId: { $in: facilityIds },
      date: { $gte: new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000), $lte: now },
    }).lean(),
  ])
  const facilityById = new Map(facilities.map(row => [String(row._id), row]))
  const medicineById = new Map(medicines.map(row => [String(row._id), row]))
  const batchesByPair = new Map()
  for (const batch of batches) {
    const key = pairKey(batch.facilityId, batch.medicineId)
    if (!batchesByPair.has(key)) batchesByPair.set(key, [])
    batchesByPair.get(key).push(batch)
  }
  const historyByPair = new Map()
  for (const record of histories) {
    const key = pairKey(record.facilityId, record.medicineId)
    if (!historyByPair.has(key)) historyByPair.set(key, [])
    historyByPair.get(key).push(record)
  }
  const rows = []
  for (const [key, facilityBatches] of batchesByPair) {
    const first = facilityBatches[0]
    const facility = facilityById.get(String(first.facilityId))
    const medicine = medicineById.get(String(first.medicineId))
    if (!facility || !medicine) continue
    const history = historyByPair.get(key) || []
    const consumption = analyzeConsumption(history, now)
    const unexpired = facilityBatches.filter(batch => new Date(batch.expiryDate) > now)
    const expired = facilityBatches.filter(batch => new Date(batch.expiryDate) <= now)
    const facilitySafetyStock = facilityBatches.find(batch => batch.safetyStockLevel !== undefined)?.safetyStockLevel
    const facilityLeadTime = facilityBatches.find(batch => batch.supplierLeadTime !== undefined)?.supplierLeadTime
    rows.push({
      facilityId: first.facilityId,
      medicineId: first.medicineId,
      facility,
      medicine,
      facilityName: facility.facilityName,
      medicineName: medicine.medicineName,
      batches: facilityBatches,
      unexpiredBatches: unexpired,
      history,
      dailyDemand: consumption.dailyDemand,
      recentAverage: consumption.recentAverage,
      priorAverage: consumption.priorAverage,
      trendPercent: consumption.trendPercent,
      historyDays: consumption.historyDays,
      confidence: consumption.confidence,
      currentStock: unexpired.reduce((total, batch) => total + batch.quantityAvailable, 0),
      expiredStock: expired.reduce((total, batch) => total + batch.quantityAvailable, 0),
      safetyStock: facilitySafetyStock ?? medicine.safetyStockLevel,
      supplierLeadTime: facilityLeadTime ?? medicine.supplierLeadTime,
    })
  }
  const demandByPair = new Map(rows.map(row => [pairKey(row.facilityId, row.medicineId), row.dailyDemand]))
  return { rows, facilities, medicines, batches, histories, facilityById, medicineById, demandByPair }
}

function predictionFor(row, now = new Date()) {
  const forecast = calculateForecast({
    currentStock: row.currentStock,
    expiredStock: row.expiredStock,
    safetyStock: row.safetyStock,
    supplierLeadTime: row.supplierLeadTime,
    history: row.history,
    now,
  })
  const explanation = explainPrediction({
    facilityName: row.facilityName,
    medicineName: row.medicineName,
    forecast,
  })
  return {
    ...forecast,
    facilityId: row.facilityId,
    medicineId: row.medicineId,
    facilityName: row.facilityName,
    medicineName: row.medicineName,
    safetyStock: row.safetyStock,
    leadTime: row.supplierLeadTime,
    explanation,
    id: `${String(row.facilityId)}-${String(row.medicineId)}`,
  }
}

function toPredictionApi(prediction) {
  return {
    id: prediction.id,
    facility_id: String(prediction.facilityId),
    medicine_id: String(prediction.medicineId),
    facility: prediction.facilityName,
    medicine: prediction.medicineName,
    currentStock: prediction.currentStock,
    quantity: prediction.currentStock,
    averageDailyConsumption: prediction.averageDailyConsumption,
    daily_consumption: prediction.averageDailyConsumption,
    stockout_date: dateIso(prediction.predictedStockoutDate),
    predictedStockoutDate: dateIso(prediction.predictedStockoutDate),
    days: prediction.daysUntilStockout === null ? null : Number(prediction.daysUntilStockout.toFixed(1)),
    daysUntilStockout: prediction.daysUntilStockout,
    safety_stock: prediction.safetyStock ?? undefined,
    lead_time: prediction.leadTime,
    projected: Number((prediction.currentStock - prediction.averageDailyConsumption * prediction.leadTime).toFixed(1)),
    risk: riskLabel(prediction.riskLevel),
    riskLevel: prediction.riskLevel,
    predictedDemand: prediction.predictedDemand,
    predictionConfidence: prediction.predictionConfidence,
    explanation: prediction.explanation,
    action: prediction.currentStock < prediction.reorderPoint ? 'Review replenishment' : 'Continue monitoring',
  }
}

async function generatedPredictions(network, now = new Date(), persist = false) {
  const results = network.rows.map(row => predictionFor(row, now))
  if (persist) {
    await Promise.all(results.map(prediction => Prediction.findOneAndUpdate(
      { facilityId: prediction.facilityId, medicineId: prediction.medicineId },
      {
        $set: {
          currentStock: prediction.currentStock,
          averageDailyConsumption: prediction.averageDailyConsumption,
          predictedStockoutDate: prediction.predictedStockoutDate,
          daysUntilStockout: prediction.daysUntilStockout,
          riskLevel: prediction.riskLevel,
          predictedDemand: prediction.predictedDemand,
          predictionConfidence: prediction.predictionConfidence,
          explanation: prediction.explanation,
          generatedAt: now,
        },
      },
      { upsert: true, returnDocument: "after", runValidators: true },
    )))
  }
  return results
}

function inventoryStatus(row, now = new Date()) {
  return predictionFor(row, now).riskLevel
}

function toInventoryApi(row, now = new Date()) {
  const prediction = predictionFor(row, now)
  const firstBatch = row.batches[0]
  return {
    id: String(firstBatch?._id ?? `${String(row.facilityId)}-${String(row.medicineId)}`),
    inventory_id: firstBatch ? String(firstBatch.inventoryId) : null,
    facility_id: String(row.facilityId),
    medicine_id: String(row.medicineId),
    medicine: row.medicineName,
    category: row.medicine.category,
    facility: row.facilityName,
    quantity: row.currentStock,
    total_quantity: row.batches.reduce((total, batch) => total + batch.quantityAvailable, 0),
    expired_quantity: row.expiredStock,
    safety_stock: row.safetyStock,
    reorder_threshold: prediction.reorderPoint,
    daily_consumption: row.dailyDemand,
    lead_time: row.supplierLeadTime,
    supplier: firstBatch?.supplier || row.medicine.manufacturer || 'Not specified',
    status: riskLabel(inventoryStatus(row, now)),
    batches: row.batches.map(batch => ({
      id: String(batch._id),
      batchNumber: batch.batchNumber,
      quantityAvailable: batch.quantityAvailable,
      expiryDate: dateIso(batch.expiryDate),
    })),
  }
}

function toExpiryApi(network, now = new Date()) {
  const facilityNames = new Map(network.facilities.map(row => [String(row._id), row.facilityName]))
  const medicineNames = new Map(network.medicines.map(row => [String(row._id), row.medicineName]))
  return analyzeExpiry(network.batches, network.demandByPair, now).map(row => ({
    id: String(row._id),
    batch: row.batchNumber,
    medicine: medicineNames.get(String(row.medicineId)) || 'Unknown medicine',
    medicine_id: String(row.medicineId),
    facility: facilityNames.get(String(row.facilityId)) || 'Unknown facility',
    facility_id: String(row.facilityId),
    quantity: row.quantityAvailable,
    expiry_date: dateIso(row.expiryDate),
    days_remaining: row.daysRemaining,
    risk: row.riskLevel,
    eligible: row.daysRemaining >= 0 && row.quantityAvailable > 0,
    estimated_consumption: row.estimatedConsumption,
    quantity_at_expiry_risk: row.quantityAtExpiryRisk,
  }))
}

function requireFacilityManagerOrAdmin(req, res, next) {
  if (!['admin', 'facilityManager'].includes(req.user.role)) {
    return res.status(403).json({ error: 'You do not have permission to perform this action' })
  }
  return next()
}

router.get('/health', (req, res) => {
  const state = mongoose.connection.readyState
  return res.status(state === 1 ? 200 : 503).json({
    status: state === 1 ? 'healthy' : 'unavailable',
    database: 'mongodb',
    databaseState: state,
    timestamp: new Date().toISOString(),
  })
})

router.get('/auth/facilities', asyncRoute(async (req, res) => {
  const rows = await HealthcareFacility.find({ status: 'active' }).sort({ facilityName: 1 }).select('_id facilityName').lean()
  return res.json(rows.map(row => ({ id: String(row._id), name: row.facilityName })))
}))

router.post('/auth/register', loginLimit, validateRequest({ body: registerBody }), asyncRoute(async (req, res) => {
  const facility = await HealthcareFacility.findOne({ _id: req.body.facilityId, status: 'active' }).select('_id facilityName')
  if (!facility) throw httpError(400, 'Choose an active healthcare facility')
  const user = await User.create({
    fullName: req.body.fullName,
    email: req.body.email.toLowerCase(),
    passwordHash: await bcrypt.hash(req.body.password, 12),
    role: 'facilityManager',
    facilityId: facility._id,
    active: true,
  })
  return res.status(201).json({
    id: String(user._id),
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    facilityName: facility.facilityName,
    status: 'created',
  })
}))

async function handlePasswordResetRequest(req, res) { const email = req.body.email.toLowerCase(); enforcePasswordResetRequestLimit(email, req.ip); const user = await User.findOne({ email, active: true }).select('+passwordResetOtpHash +passwordResetOtpExpiresAt +passwordResetOtpResendAfter'); if (user && (!user.passwordResetOtpResendAfter || user.passwordResetOtpResendAfter <= new Date())) await issuePasswordResetOtp(user, email); return res.status(202).json(passwordResetResponse); }
router.post('/auth/password-reset/request', validateRequest({ body: resetRequestBody }), asyncRoute(handlePasswordResetRequest));
router.post('/auth/password-reset/resend', validateRequest({ body: resetRequestBody }), asyncRoute(handlePasswordResetRequest));
router.post('/auth/password-reset/verify', validateRequest({ body: resetVerifyBody }), asyncRoute(async (req, res) => { const email = req.body.email.toLowerCase(); const user = await User.findOne({ email, active: true }).select('+passwordResetOtpHash +passwordResetOtpExpiresAt +passwordResetTokenHash +passwordResetExpiresAt'); if (!user || !user.passwordResetOtpHash || !user.passwordResetOtpExpiresAt || user.passwordResetOtpExpiresAt <= new Date() || user.passwordResetOtpAttempts >= 5) throw httpError(400, 'Verification code is invalid or expired'); const otpHash = createHash('sha256').update(req.body.otp).digest('hex'); if (otpHash !== user.passwordResetOtpHash) { user.passwordResetOtpAttempts += 1; await user.save(); throw httpError(400, 'Verification code is invalid or expired'); } const resetToken = randomBytes(32).toString('hex'); user.passwordResetTokenHash = createHash('sha256').update(resetToken).digest('hex'); user.passwordResetExpiresAt = new Date(Date.now() + 600000); user.passwordResetOtpHash = null; user.passwordResetOtpExpiresAt = null; user.passwordResetOtpAttempts = 0; user.passwordResetOtpResendAfter = null; await user.save(); return res.json({ resetToken }); }));
router.post('/auth/password-reset/confirm', validateRequest({ body: resetConfirmBody }), asyncRoute(async (req, res) => { const tokenHash = createHash('sha256').update(req.body.resetToken).digest('hex'); const user = await User.findOne({ passwordResetTokenHash: tokenHash, passwordResetExpiresAt: { $gt: new Date() }, active: true }).select('_id'); if (!user) throw httpError(400, 'Password reset token is invalid or expired'); const passwordHash = await bcrypt.hash(req.body.password, 12); const updated = await User.updateOne({ _id: user._id, passwordResetTokenHash: tokenHash, passwordResetExpiresAt: { $gt: new Date() }, active: true }, { $set: { passwordHash, passwordResetTokenHash: null, passwordResetExpiresAt: null }, $inc: { sessionVersion: 1 } }); if (updated.modifiedCount !== 1) throw httpError(400, 'Password reset token is invalid or expired'); return res.json({ status: 'password-updated', sessionsRevoked: true }); }));
router.post('/auth/login', loginLimit, validateRequest({
  body: z.object({
    email: z.string().trim().email().max(254),
    password: z.string().min(1).max(256),
  }),
}), asyncRoute(async (req, res) => {
  const user = await User.findOne({ email: req.body.email.toLowerCase(), active: true }).select('+passwordHash')
  if (!user || !(await bcrypt.compare(req.body.password, user.passwordHash))) {
    return res.status(401).json({ error: 'Invalid email or password' })
  }
  const token = signAccessToken(user)
  return res.json({
    token,
    tokenType: 'Bearer',
    expiresIn: process.env.JWT_EXPIRES_IN || '1h',
    user: {
      id: String(user._id),
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      facilityId: user.facilityId ? String(user.facilityId) : null,
    },
  })
}))

router.use(authenticate)
  // India Intelligence: geography location APIs

router.get('/intelligence/locations/states', asyncRoute(async (req, res) => {
  return res.json(INDIA_STATE_CATALOG.map(state => ({
    id: state.code,
    code: state.code,
    name: state.name,
  })))
}))

router.get('/intelligence/locations/districts', asyncRoute(async (req, res) => {
  const stateId = String(req.query.stateId || '').trim().toUpperCase()

  if (!INDIA_STATE_CATALOG.some(state => state.code === stateId)) {
    throw httpError(400, 'A valid stateId is required')
  }

  const districts = INDIA_DISTRICT_CATALOG
    .filter(district => district.stateCode === stateId)
    .map(district => ({
      id: district.code,
      code: district.code,
      name: district.name,
      stateId: district.stateCode,
    }))

  return res.json(districts)
}))

router.get('/intelligence/locations/cities', asyncRoute(async (req, res) => {
  const stateId = String(req.query.stateId || '').trim().toUpperCase()
  const districtId = String(req.query.districtId || '').trim().toUpperCase()

  const filter = { status: 'active' }
  
  if (stateId) filter.stateId = stateId
  if (districtId) filter.districtId = districtId

  if (req.user.role === 'facilityManager') {
    filter._id = scopedFacilityId(req, req.user.facilityId)
  }

  const names = await HealthcareFacility.distinct('city', filter)

  return res.json(
    names
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b))
      .map(name => ({ id: name, name }))
  )
}))

// India Intelligence: regional and facility summary
router.get('/intelligence/summary', asyncRoute(async (req, res) => {
  const now = new Date()
  const requestedFacilityId = req.query.facilityId
    ? String(req.query.facilityId)
    : null
  const facilityId = scopedFacilityId(req, requestedFacilityId)

  if (facilityId && !mongoose.isValidObjectId(facilityId)) {
    throw httpError(400, 'Invalid facilityId')
  }

  const stateId = String(req.query.stateId || '').trim().toUpperCase()
  const districtId = String(req.query.districtId || '').trim().toUpperCase()
  const city = String(req.query.city || '').trim()

  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1)
  const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 100))

  const network = await loadNetwork({ facilityId, now })
  const predictions = await generatedPredictions(network, now)
  const expiryRows = toExpiryApi(network, now)

  const facilityIds = network.facilities.map(row => row._id)

  const [procurementRows, redistributionRows] = await Promise.all([
    ProcurementRecommendation.find({
      facilityId: { $in: facilityIds },
      status: { $in: ['Proposed', 'Approved'] },
    }).lean(),
    RedistributionRecommendation.find({
      status: 'Proposed',
      $or: [
        { sourceFacilityId: { $in: facilityIds } },
        { destinationFacilityId: { $in: facilityIds } },
      ],
    }).lean(),
  ])

  const selectedFacilities = network.facilities.filter(facility => {
    if (stateId && String(facility.stateId || '').toUpperCase() !== stateId) return false
    if (districtId && String(facility.districtId || '').toUpperCase() !== districtId) return false
    if (city && String(facility.city || '').toLowerCase() !== city.toLowerCase()) return false
    return true
  })

  const selectedIds = new Set(selectedFacilities.map(row => String(row._id)))
  const selectedRows = network.rows.filter(row => selectedIds.has(String(row.facilityId)))
  const selectedPredictions = predictions.filter(row => selectedIds.has(String(row.facilityId)))
  const selectedExpiry = expiryRows.filter(row => selectedIds.has(String(row.facility_id)))
  const selectedProcurement = procurementRows.filter(row => selectedIds.has(String(row.facilityId)))
  const selectedRedistribution = redistributionRows.filter(row =>
    selectedIds.has(String(row.sourceFacilityId))
    || selectedIds.has(String(row.destinationFacilityId))
  )

  const facilities = selectedFacilities.map(facility => {
    const id = String(facility._id)
    const rows = selectedRows.filter(row => String(row.facilityId) === id)
    const facilityPredictions = selectedPredictions.filter(row => String(row.facilityId) === id)
    const facilityExpiry = selectedExpiry.filter(row => String(row.facility_id) === id)
    const facilityProcurement = selectedProcurement.filter(row => String(row.facilityId) === id)

    const days = facilityPredictions
      .map(row => row.daysUntilStockout)
      .filter(value => value !== null && value !== undefined && Number.isFinite(Number(value)))

    const latitude = Number(facility.latitude)
    const longitude = Number(facility.longitude)
    const coordinates = facility.location?.coordinates

    const hasCoordinates = Number.isFinite(latitude)
      && Number.isFinite(longitude)
      && latitude >= -90 && latitude <= 90
      && longitude >= -180 && longitude <= 180

    const simulated = ['FAC-A', 'FAC-B', 'FAC-C'].includes(facility.facilityId)
      || facility.recordStatus === 'simulated'
      || facility.dataProvenance?.sourceType === 'legacy_seed'

    return {
      id,
      facilityId: facility.facilityId,
      name: facility.facilityName,
      type: facility.facilityType,
      address: facility.address || '',
      city: facility.city || '',
      state: facility.state || '',
      postalCode: facility.postalCode || '',
      status: facility.status,
      recordStatus: simulated ? 'simulated' : 'unverified',
      location: hasCoordinates
        ? { latitude, longitude }
        : Array.isArray(coordinates) && coordinates.length >= 2
          ? { latitude: Number(coordinates[1]), longitude: Number(coordinates[0]) }
          : null,
      metrics: {
        totalInventory: rows.reduce((sum, row) => sum + row.currentStock, 0),
        inventoryRecords: rows.length,
        medicines: new Set(rows.map(row => String(row.medicineId))).size,
        critical: facilityPredictions.filter(row => String(row.riskLevel).toLowerCase() === 'critical').length,
        high: facilityPredictions.filter(row => String(row.riskLevel).toLowerCase() === 'high').length,
        minimumDaysUntilStockout: days.length ? Math.min(...days) : null,
        expiringBatches: facilityExpiry.length,
        expiringUnits: facilityExpiry.reduce((sum, row) => sum + Number(row.quantity_at_expiry_risk || 0), 0),
        procurementQuantity: facilityProcurement.reduce((sum, row) => sum + Number(row.recommendedPurchaseQuantity || 0), 0),
        procurementRequirements: facilityProcurement.length,
        surplusQuantity: 0,
      },
    }
  })

  const start = (page - 1) * limit
  const total = facilities.length

  return res.json({
    pagination: {
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
    },
    regional: {
      totalInventory: selectedRows.reduce((sum, row) => sum + row.currentStock, 0),
      critical: selectedPredictions.filter(row => String(row.riskLevel).toLowerCase() === 'critical').length,
      high: selectedPredictions.filter(row => String(row.riskLevel).toLowerCase() === 'high').length,
      expiringUnits: selectedExpiry.reduce((sum, row) => sum + Number(row.quantity_at_expiry_risk || 0), 0),
      surplusQuantity: 0,
      procurementQuantity: selectedProcurement.reduce((sum, row) => sum + Number(row.recommendedPurchaseQuantity || 0), 0),
      redistributionOpportunities: selectedRedistribution.length,
    },
    facilities: facilities.slice(start, start + limit),
  })
}))
// India Intelligence: individual facility details
router.get('/intelligence/facilities/:id', asyncRoute(async (req, res) => {
  const facilityId = String(req.params.id)

  if (!mongoose.isValidObjectId(facilityId)) {
    throw httpError(400, 'Invalid facility ID')
  }

  const allowedId = scopedFacilityId(req, facilityId)
  const now = new Date()
  const network = await loadNetwork({ facilityId: allowedId, now })

  const facility = network.facilities[0]

  if (!facility) {
    throw httpError(404, 'Facility not found')
  }

  const predictions = await generatedPredictions(network, now)
  const expiryRows = toExpiryApi(network, now)

  const [procurementRows, redistributionRows] = await Promise.all([
    ProcurementRecommendation.find({
      facilityId: allowedId,
      status: { $in: ['Proposed', 'Approved'] },
    }).lean(),
    RedistributionRecommendation.find({
      status: 'Proposed',
      $or: [
        { sourceFacilityId: allowedId },
        { destinationFacilityId: allowedId },
      ],
    }).lean(),
  ])

  const facilityRows = network.rows
  const simulated = ['FAC-A', 'FAC-B', 'FAC-C'].includes(facility.facilityId)
    || facility.recordStatus === 'simulated'
    || facility.dataProvenance?.sourceType === 'legacy_seed'

  const latitude = Number(facility.latitude)
  const longitude = Number(facility.longitude)
  const coordinates = facility.location?.coordinates

  const hasCoordinates = Number.isFinite(latitude)
    && Number.isFinite(longitude)
    && latitude >= -90 && latitude <= 90
    && longitude >= -180 && longitude <= 180

  const days = predictions
    .map(row => row.daysUntilStockout)
    .filter(value => value !== null && value !== undefined && Number.isFinite(Number(value)))

  const facilityData = {
    id: String(facility._id),
    facilityId: facility.facilityId,
    name: facility.facilityName,
    type: facility.facilityType,
    address: facility.address || '',
    city: facility.city || '',
    state: facility.state || '',
    postalCode: facility.postalCode || '',
    status: facility.status,
    recordStatus: simulated ? 'simulated' : 'unverified',
    location: hasCoordinates
      ? { latitude, longitude }
      : Array.isArray(coordinates) && coordinates.length >= 2
        ? { latitude: Number(coordinates[1]), longitude: Number(coordinates[0]) }
        : null,
    metrics: {
      totalInventory: facilityRows.reduce((sum, row) => sum + row.currentStock, 0),
      inventoryRecords: facilityRows.length,
      medicines: new Set(facilityRows.map(row => String(row.medicineId))).size,
      critical: predictions.filter(row => String(row.riskLevel).toLowerCase() === 'critical').length,
      high: predictions.filter(row => String(row.riskLevel).toLowerCase() === 'high').length,
      minimumDaysUntilStockout: days.length ? Math.min(...days) : null,
      expiringBatches: expiryRows.length,
      expiringUnits: expiryRows.reduce((sum, row) => sum + Number(row.quantity_at_expiry_risk || 0), 0),
      procurementQuantity: procurementRows.reduce((sum, row) => sum + Number(row.recommendedPurchaseQuantity || 0), 0),
      procurementRequirements: procurementRows.length,
      surplusQuantity: 0,
    },
  }

  const medicines = facilityRows.map(row => {
    const prediction = predictionFor(row, now)

    return {
      medicineId: String(row.medicineId),
      medicine: row.medicineName,
      genericName: row.medicine.genericName || '',
      unit: row.medicine.unit || '',
      currentStock: row.currentStock,
      expiredStock: row.expiredStock,
      dailyDemand: row.dailyDemand,
      daysUntilStockout: prediction.daysUntilStockout,
      stockoutDate: dateIso(prediction.predictedStockoutDate),
      risk: prediction.riskLevel,
      explanation: prediction.explanation,
      batches: row.batches.map(batch => ({
        id: String(batch._id),
        batchNumber: batch.batchNumber,
        quantityAvailable: batch.quantityAvailable,
        expiryDate: dateIso(batch.expiryDate),
      })),
    }
  })

  const procurement = procurementRows.map(row => ({
    id: row.recommendationId || String(row._id),
    medicineId: String(row.medicineId),
    quantity: Number(row.recommendedPurchaseQuantity || 0),
    status: row.status,
    requiredDate: row.createdAt
      ? dateIso(new Date(new Date(row.createdAt).getTime() + Number(row.supplierLeadTime || 0) * 86400000))
      : null,
    explanation: row.recommendationReason || '',
  }))

  const redistribution = redistributionRows.map(row => ({
    id: row.recommendationId || String(row._id),
    sourceFacilityId: String(row.sourceFacilityId),
    destinationFacilityId: String(row.destinationFacilityId),
    medicineId: String(row.medicineId),
    quantity: Number(row.suggestedQuantity || 0),
    status: row.status,
    explanation: row.recommendationReason || '',
  }))

  return res.json({
    facility: facilityData,
    medicines,
    procurement,
    redistribution,
  })
}))

// India Intelligence: compare two regions
router.get('/intelligence/compare', asyncRoute(async (req, res) => {
  const now = new Date()

  const leftStateId = String(req.query.leftStateId || '').trim().toUpperCase()
  const leftDistrictId = String(req.query.leftDistrictId || '').trim().toUpperCase()
  const rightStateId = String(req.query.rightStateId || '').trim().toUpperCase()
  const rightDistrictId = String(req.query.rightDistrictId || '').trim().toUpperCase()

  if (!leftStateId && !leftDistrictId && !rightStateId && !rightDistrictId) {
    throw httpError(400, 'Select at least one region to compare')
  }

  const facilityId = req.user.role === 'facilityManager'
    ? scopedFacilityId(req, req.user.facilityId)
    : null

  const network = await loadNetwork({ facilityId, now })
  const predictions = await generatedPredictions(network, now)
  const expiryRows = toExpiryApi(network, now)
  const facilityIds = network.facilities.map(row => row._id)

  const [procurementRows, redistributionRows] = await Promise.all([
    ProcurementRecommendation.find({
      facilityId: { $in: facilityIds },
      status: { $in: ['Proposed', 'Approved'] },
    }).lean(),
    RedistributionRecommendation.find({
      status: 'Proposed',
      $or: [
        { sourceFacilityId: { $in: facilityIds } },
        { destinationFacilityId: { $in: facilityIds } },
      ],
    }).lean(),
  ])

  function summarizeRegion(stateId, districtId) {
    const facilities = network.facilities.filter(facility => {
      if (stateId && String(facility.stateId || '').toUpperCase() !== stateId) return false
      if (districtId && String(facility.districtId || '').toUpperCase() !== districtId) return false
      return true
    })

    const ids = new Set(facilities.map(row => String(row._id)))
    const rows = network.rows.filter(row => ids.has(String(row.facilityId)))
    const regionPredictions = predictions.filter(row => ids.has(String(row.facilityId)))
    const regionExpiry = expiryRows.filter(row => ids.has(String(row.facility_id)))
    const regionProcurement = procurementRows.filter(row => ids.has(String(row.facilityId)))
    const regionRedistribution = redistributionRows.filter(row =>
      ids.has(String(row.sourceFacilityId)) || ids.has(String(row.destinationFacilityId))
    )

    return {
      facilities: facilities.length,
      regional: {
        totalInventory: rows.reduce((sum, row) => sum + row.currentStock, 0),
        critical: regionPredictions.filter(row => String(row.riskLevel).toLowerCase() === 'critical').length,
        high: regionPredictions.filter(row => String(row.riskLevel).toLowerCase() === 'high').length,
        surplusQuantity: 0,
        procurementQuantity: regionProcurement.reduce(
          (sum, row) => sum + Number(row.recommendedPurchaseQuantity || 0), 0
        ),
        redistributionOpportunities: regionRedistribution.length,
      },
    }
  }

  return res.json({
    left: summarizeRegion(leftStateId, leftDistrictId),
    right: summarizeRegion(rightStateId, rightDistrictId),
  })
}))

router.get('/auth/me', asyncRoute(async (req, res) => {
  const user = await User.findById(req.user.id).populate('facilityId', 'facilityName')
  if (!user || !user.active) return res.status(401).json({ error: 'Account is inactive or no longer exists' })
  return res.json({
    id: String(user._id),
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    facilityId: user.facilityId?._id ? String(user.facilityId._id) : null,
    facilityName: user.facilityId?.facilityName || null,
  })
}))

router.get('/profile', asyncRoute(async (req, res) => {
  const user = await User.findById(req.user.id).populate('facilityId', 'facilityName')
  if (!user) throw httpError(404, 'User profile not found')
  return res.json({
    id: String(user._id),
    fullName: user.fullName,
    email: user.email,
    role: user.role,
    facilityId: user.facilityId?._id ? String(user.facilityId._id) : null,
    facilityName: user.facilityId?.facilityName || null,
    active: user.active,
    createdAt: user.createdAt,
  })
}))

router.put('/profile', validateRequest({ body: profileUpdateBody }), asyncRoute(async (req, res) => {
  const user = await User.findById(req.user.id)
  if (!user || !user.active) throw httpError(404, 'Active user profile not found')
  if (req.body.fullName !== undefined) user.fullName = req.body.fullName
  if (req.body.email !== undefined) user.email = req.body.email.toLowerCase()
  await user.save()
  return res.json({ id: String(user._id), fullName: user.fullName, email: user.email })
}))

router.post('/profile/password', loginLimit, validateRequest({ body: passwordChangeBody }), asyncRoute(async (req, res) => {
  const user = await User.findById(req.user.id).select('+passwordHash')
  if (!user || !user.active || !(await bcrypt.compare(req.body.currentPassword, user.passwordHash))) {
    throw httpError(400, 'Current password is incorrect')
  }
  user.passwordHash = await bcrypt.hash(req.body.newPassword, 12)
  user.sessionVersion += 1
  user.passwordResetTokenHash = null
  user.passwordResetExpiresAt = null
  await user.save()
  return res.json({ status: 'password-updated', sessionsRevoked: true })
}))

router.get('/users', requireRole('admin'), asyncRoute(async (req, res) => {
  const query = String(req.query.q || '').trim()
  if (query.length > 100) throw httpError(400, 'Search query must be 100 characters or fewer')
  const filter = {}
  if (req.query.role && req.query.role !== 'all') {
    if (!['admin', 'facilityManager'].includes(String(req.query.role))) throw httpError(400, 'role filter is invalid')
    filter.role = req.query.role
  }
  if (req.query.facilityId) {
    if (!mongoose.isValidObjectId(String(req.query.facilityId))) throw httpError(400, 'facilityId must be a valid MongoDB ObjectId')
    filter.facilityId = req.query.facilityId
  }
  if (req.query.active === 'true') filter.active = true
  else if (req.query.active === 'false') filter.active = false
  if (query) {
    const safeQuery = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    filter.$or = [
      { fullName: { $regex: safeQuery, $options: 'i' } },
      { email: { $regex: safeQuery, $options: 'i' } },
    ]
  }
  const rows = await User.find(filter).sort({ fullName: 1 }).populate('facilityId', 'facilityName').lean()
  return sendPage(res, req, rows.map(user => ({
    id: String(user._id),
    fullName: user.fullName,
    email: user.email,
    role: user.role,
    facilityId: user.facilityId?._id ? String(user.facilityId._id) : null,
    facilityName: user.facilityId?.facilityName || null,
    active: user.active,
    createdAt: user.createdAt,
  })))
}))

router.post('/users', requireRole('admin'), validateRequest({ body: userCreateBody }), asyncRoute(async (req, res) => {
  const role = req.body.role
  let facilityId = null
  if (role === 'facilityManager') {
    facilityId = req.body.facilityId
    if (!facilityId || facilityId === '') throw httpError(400, 'Assign an active facility to a facility manager')
    const facility = await HealthcareFacility.exists({ _id: facilityId, status: 'active' })
    if (!facility) throw httpError(400, 'Facility managers must be assigned to an active facility')
  }
  const user = await User.create({
    fullName: req.body.fullName,
    email: req.body.email.toLowerCase(),
    passwordHash: await bcrypt.hash(req.body.password, 12),
    role,
    facilityId,
    active: req.body.active ?? true,
  })
  return res.status(201).json({ id: String(user._id), status: 'created' })
}))

router.put('/users/:userId', requireRole('admin'), validateRequest({
  params: z.object({ userId: objectId }),
  body: userUpdateBody,
}), asyncRoute(async (req, res) => {
  const user = await User.findById(req.params.userId)
  if (!user) throw httpError(404, 'User not found')
  const body = req.body
  const nextRole = body.role ?? user.role
  const requestedFacility = Object.hasOwn(body, 'facilityId') ? body.facilityId : user.facilityId
  let nextFacilityId = null
  if (nextRole === 'facilityManager') {
    if (!requestedFacility) throw httpError(400, 'Assign an active facility to a facility manager')
    const facility = await HealthcareFacility.exists({ _id: requestedFacility, status: 'active' })
    if (!facility) throw httpError(400, 'Facility managers must be assigned to an active facility')
    nextFacilityId = requestedFacility
  }
  if (String(user._id) === req.user.id && (nextRole !== user.role || body.active === false)) {
    throw httpError(409, 'Administrators cannot change their own role or deactivate their own account')
  }
  const nextActive = body.active ?? user.active
  const removesActiveAdmin = user.role === 'admin' && user.active && (nextRole !== 'admin' || !nextActive)
  if (removesActiveAdmin && await User.countDocuments({ role: 'admin', active: true }) <= 1) {
    throw httpError(409, 'The last active administrator cannot be demoted or deactivated')
  }
  const accessChanged = nextRole !== user.role
    || String(nextFacilityId || '') !== String(user.facilityId || '')
    || nextActive !== user.active
  if (body.fullName !== undefined) user.fullName = body.fullName
  if (body.email !== undefined) user.email = body.email.toLowerCase()
  user.role = nextRole
  user.facilityId = nextFacilityId
  user.active = nextActive
  if (accessChanged) user.sessionVersion += 1
  await user.save()
  return res.json({ id: String(user._id), status: 'updated', sessionsRevoked: accessChanged })
}))

router.get('/facilities', asyncRoute(async (req, res) => {
  const requested = req.query.facilityId
  const facilityId = scopedFacilityId(req, requested)
  const filter = facilityId ? { _id: facilityId } : {}
  const rows = await HealthcareFacility.find(filter).sort({ facilityName: 1 }).lean()
  return sendPage(res, req, rows.map(row => ({
    id: String(row._id),
    facilityId: row.facilityId,
    name: row.facilityName,
    facilityName: row.facilityName,
    type: row.facilityType,
    location: row.city,
    city: row.city,
    address: row.address,
    state: row.state,
    postalCode: row.postalCode,
    phone: row.contactInformation?.phone,
    email: row.contactInformation?.email,
    status: row.status,
    latitude: row.latitude,
    longitude: row.longitude,
  })))
}))

router.get('/facilities/:facilityId', validateRequest({ params: z.object({ facilityId: objectId }) }), asyncRoute(async (req, res) => {
  const facilityId = scopedFacilityId(req, req.params.facilityId)
  const row = await HealthcareFacility.findById(facilityId).lean()
  if (!row) throw httpError(404, 'Healthcare facility not found')
  return res.json(row)
}))

router.post('/facilities', requireRole('admin'), validateRequest({ body: facilityBody }), asyncRoute(async (req, res) => {
  const row = await HealthcareFacility.create(req.body)
  return res.status(201).json({ id: String(row._id), facilityId: row.facilityId })
}))

router.put('/facilities/:facilityId', requireRole('admin'), validateRequest({
  params: z.object({ facilityId: objectId }),
  body: facilityBody.partial().refine(body => Object.keys(body).length > 0, 'At least one field is required'),
}), asyncRoute(async (req, res) => {
  const row = await HealthcareFacility.findByIdAndUpdate(req.params.facilityId, req.body, { returnDocument: "after", runValidators: true })
  if (!row) throw httpError(404, 'Healthcare facility not found')
  return res.json({ id: String(row._id), facilityId: row.facilityId, facilityName: row.facilityName })
}))

router.delete('/facilities/:facilityId', requireRole('admin'), validateRequest({ params: z.object({ facilityId: objectId }) }), asyncRoute(async (req, res) => {
  const facilityId = req.params.facilityId
  const related = await Promise.all([
    Inventory.exists({ facilityId }),
    ConsumptionHistory.exists({ facilityId }),
    User.exists({ facilityId }),
    RedistributionRecommendation.exists({ $or: [{ sourceFacilityId: facilityId }, { destinationFacilityId: facilityId }] }),
  ])
  if (related.some(Boolean)) throw httpError(409, 'Facility has inventory, history, users, or recommendations and cannot be deleted')
  const row = await HealthcareFacility.findByIdAndDelete(facilityId)
  if (!row) throw httpError(404, 'Healthcare facility not found')
  return res.json({ status: 'deleted' })
}))

router.get('/medicines', asyncRoute(async (req, res) => {
  const rows = await Medicine.find().sort({ medicineName: 1 }).lean()
  return sendPage(res, req, rows.map(row => ({
    id: String(row._id),
    medicineId: row.medicineId,
    name: row.medicineName,
    medicineName: row.medicineName,
    genericName: row.genericName,
    category: row.category,
    unit: row.unit,
    manufacturer: row.manufacturer,
    minimumStockLevel: row.minimumStockLevel,
    safetyStockLevel: row.safetyStockLevel,
    supplierLeadTime: row.supplierLeadTime,
  })))
}))

router.get('/medicines/:medicineId', validateRequest({ params: z.object({ medicineId: objectId }) }), asyncRoute(async (req, res) => {
  const row = await Medicine.findById(req.params.medicineId).lean()
  if (!row) throw httpError(404, 'Medicine not found')
  return res.json(row)
}))

router.post('/medicines', requireRole('admin'), validateRequest({ body: medicineBody }), asyncRoute(async (req, res) => {
  const session = await mongoose.startSession()
  let created
  try {
    await session.withTransaction(async () => {
      const [row] = await Medicine.create([req.body], { session })
      await AuditEvent.create([auditEvent({
        entityType: 'medicine',
        entityId: row._id,
        medicineId: row._id,
        actorId: req.user.id,
        action: 'created',
        after: auditMedicineSnapshot(row),
      })], { session })
      created = row
    })
  } finally {
    await session.endSession()
  }
  return res.status(201).json({ id: String(created._id), medicineId: created.medicineId })
}))

router.put('/medicines/:medicineId', requireRole('admin'), validateRequest({
  params: z.object({ medicineId: objectId }),
  body: medicineBody.partial().refine(body => Object.keys(body).length > 0, 'At least one field is required'),
}), asyncRoute(async (req, res) => {
  const session = await mongoose.startSession()
  let updated
  try {
    await session.withTransaction(async () => {
      const row = await Medicine.findById(req.params.medicineId).session(session)
      if (!row) throw httpError(404, 'Medicine not found')
      const before = auditMedicineSnapshot(row)
      Object.assign(row, req.body)
      await row.save({ session })
      await AuditEvent.create([auditEvent({
        entityType: 'medicine',
        entityId: row._id,
        medicineId: row._id,
        actorId: req.user.id,
        action: 'updated',
        before,
        after: auditMedicineSnapshot(row),
      })], { session })
      updated = row
    })
  } finally {
    await session.endSession()
  }
  return res.json({ id: String(updated._id), medicineId: updated.medicineId, medicineName: updated.medicineName })
}))

router.delete('/medicines/:medicineId', requireRole('admin'), validateRequest({
  params: z.object({ medicineId: objectId }),
}), asyncRoute(async (req, res) => {
  const session = await mongoose.startSession()
  let deleted = false
  try {
    await session.withTransaction(async () => {
      const row = await Medicine.findById(req.params.medicineId).session(session)
      if (!row) throw httpError(404, 'Medicine not found')
      const related = await Promise.all([
        Inventory.exists({ medicineId: row._id }).session(session),
        ConsumptionHistory.exists({ medicineId: row._id }).session(session),
        RedistributionRecommendation.exists({ medicineId: row._id }).session(session),
        TransferRequest.exists({ medicineId: row._id }).session(session),
      ])
      if (related.some(Boolean)) throw httpError(409, 'Medicine has inventory or operational history and cannot be deleted')
      await AuditEvent.create([auditEvent({
        entityType: 'medicine',
        entityId: row._id,
        medicineId: row._id,
        actorId: req.user.id,
        action: 'deleted',
        before: auditMedicineSnapshot(row),
      })], { session })
      await row.deleteOne({ session })
      deleted = true
    })
  } finally {
    await session.endSession()
  }
  return res.json({ status: deleted ? 'deleted' : 'unchanged' })
}))

router.get('/medicines/:medicineId/audit', requireRole('admin'), validateRequest({
  params: z.object({ medicineId: objectId }),
}), asyncRoute(async (req, res) => {
  const rows = await AuditEvent.find({ entityType: 'medicine', entityId: req.params.medicineId })
    .sort({ occurredAt: -1 })
    .populate('actorId', 'fullName email')
    .lean()
  return res.json(rows.map(row => ({
    id: String(row._id),
    action: row.action,
    actor: row.actorId?.fullName || row.actorId?.email || 'Unknown user',
    occurredAt: row.occurredAt,
    changedFields: row.changedFields,
    before: row.before,
    after: row.after,
  })))
}))

router.get('/inventory/audit', asyncRoute(async (req, res) => {
  const facilityId = scopedFacilityId(req, req.query.facilityId || req.query.facility_id)
  const filter = { entityType: 'inventoryBatch' }
  if (facilityId) filter.facilityId = facilityId
  const rows = await AuditEvent.find(filter).sort({ occurredAt: -1 }).limit(500)
    .populate('facilityId', 'facilityName')
    .populate('medicineId', 'medicineName')
    .populate('actorId', 'fullName email')
    .lean()
  return sendPage(res, req, rows.map(row => ({
    id: String(row._id),
    entityId: row.entityId,
    action: row.action,
    facility: row.facilityId?.facilityName || 'Unknown facility',
    medicine: row.medicineId?.medicineName || 'Unknown medicine',
    actor: row.actorId?.fullName || row.actorId?.email || 'Unknown user',
    occurredAt: row.occurredAt,
    changedFields: row.changedFields,
    before: row.before,
    after: row.after,
    notes: row.notes,
  })))
}))

router.get('/inventory/batches', asyncRoute(async (req, res) => {
  const facilityId = scopedFacilityId(req, req.query.facilityId || req.query.facility_id)
  const filter = facilityId ? { facilityId } : {}
  const rows = await Inventory.find(filter).sort({ expiryDate: 1, batchNumber: 1 })
    .populate('facilityId', 'facilityName')
    .populate('medicineId', 'medicineName category unit')
    .lean()
  return sendPage(res, req, rows.map(row => ({
    id: String(row._id),
    inventoryId: row.inventoryId,
    facilityId: String(row.facilityId?._id || row.facilityId),
    facility: row.facilityId?.facilityName || 'Unknown facility',
    medicineId: String(row.medicineId?._id || row.medicineId),
    medicine: row.medicineId?.medicineName || 'Unknown medicine',
    category: row.medicineId?.category || '',
    unit: row.medicineId?.unit || 'units',
    batchNumber: row.batchNumber,
    quantityAvailable: row.quantityAvailable,
    expiryDate: dateIso(row.expiryDate),
    storageConditions: row.storageConditions,
    supplier: row.supplier,
    safetyStockLevel: row.safetyStockLevel,
    supplierLeadTime: row.supplierLeadTime,
    lastUpdated: row.lastUpdated,
  })))
}))

router.get('/inventory/facility/:facilityId', validateRequest({ params: z.object({ facilityId: objectId }) }), asyncRoute(async (req, res) => {
  const facilityId = scopedFacilityId(req, req.params.facilityId)
  const network = await loadNetwork({ facilityId })
  return sendPage(res, req, network.rows.map(row => toInventoryApi(row)))
}))

router.get('/inventory', asyncRoute(async (req, res) => {
  const requested = req.query.facilityId || req.query.facility_id
  const facilityId = scopedFacilityId(req, requested)
  const network = await loadNetwork({ facilityId })
  const search = String(req.query.q || '').toLowerCase()
  const category = String(req.query.category || '')
  const rows = network.rows
    .filter(row => !search || row.medicineName.toLowerCase().includes(search))
    .filter(row => !category || row.medicine.category === category)
    .map(row => toInventoryApi(row))
  return sendPage(res, req, rows)
}))

router.post('/inventory', requireFacilityManagerOrAdmin, validateRequest({ body: inventoryBody }), asyncRoute(async (req, res) => {
  assertCanManageFacility(req, req.body.facilityId)
  const [facility, medicine] = await Promise.all([
    HealthcareFacility.exists({ _id: req.body.facilityId, status: 'active' }),
    Medicine.exists({ _id: req.body.medicineId }),
  ])
  if (!facility) throw httpError(404, 'Active healthcare facility not found')
  if (!medicine) throw httpError(404, 'Medicine not found')
  const session = await mongoose.startSession()
  let created
  try {
    await session.withTransaction(async () => {
      const [row] = await Inventory.create([{ ...req.body, lastUpdated: new Date() }], { session })
      await AuditEvent.create([auditEvent({
        entityType: 'inventoryBatch',
        entityId: row._id,
        facilityId: row.facilityId,
        medicineId: row.medicineId,
        actorId: req.user.id,
        action: 'created',
        after: auditInventorySnapshot(row),
      })], { session })
      created = row
    })
  } finally {
    await session.endSession()
  }
  return res.status(201).json({ id: String(created._id), inventoryId: created.inventoryId, status: 'created' })
}))

router.put('/inventory/:inventoryId', requireFacilityManagerOrAdmin, validateRequest({
  params: z.object({ inventoryId: objectId }),
  body: inventoryUpdateBody,
}), asyncRoute(async (req, res) => {
  const session = await mongoose.startSession()
  let updated
  try {
    await session.withTransaction(async () => {
      const current = await Inventory.findById(req.params.inventoryId).session(session)
      if (!current) throw httpError(404, 'Inventory batch not found')
      assertCanManageFacility(req, current.facilityId)
      const before = auditInventorySnapshot(current)
      Object.assign(current, req.body, { lastUpdated: new Date() })
      await current.save({ session })
      await AuditEvent.create([auditEvent({
        entityType: 'inventoryBatch',
        entityId: current._id,
        facilityId: current.facilityId,
        medicineId: current.medicineId,
        actorId: req.user.id,
        action: 'updated',
        before,
        after: auditInventorySnapshot(current),
      })], { session })
      updated = current
    })
  } finally {
    await session.endSession()
  }
  return res.json({ id: String(updated._id), inventoryId: updated.inventoryId, status: 'updated' })
}))

router.delete('/inventory/:inventoryId', requireFacilityManagerOrAdmin, validateRequest({
  params: z.object({ inventoryId: objectId }),
}), asyncRoute(async (req, res) => {
  const session = await mongoose.startSession()
  try {
    await session.withTransaction(async () => {
      const row = await Inventory.findById(req.params.inventoryId).session(session)
      if (!row) throw httpError(404, 'Inventory batch not found')
      assertCanManageFacility(req, row.facilityId)
      const transfer = await TransferRequest.exists({
        sourceBatchId: row._id,
        status: { $in: ['Approved', 'Dispatched', 'Received', 'Completed'] },
      }).session(session)
      if (transfer) throw httpError(409, 'This batch is referenced by a transfer and cannot be deleted')
      await AuditEvent.create([auditEvent({
        entityType: 'inventoryBatch',
        entityId: row._id,
        facilityId: row.facilityId,
        medicineId: row.medicineId,
        actorId: req.user.id,
        action: 'deleted',
        before: auditInventorySnapshot(row),
      })], { session })
      await row.deleteOne({ session })
    })
  } finally {
    await session.endSession()
  }
  return res.json({ status: 'deleted' })
}))

router.get('/inventory/:inventoryId/audit', validateRequest({
  params: z.object({ inventoryId: objectId }),
}), asyncRoute(async (req, res) => {
  const batch = await Inventory.findById(req.params.inventoryId).select('facilityId')
  const firstAudit = await AuditEvent.findOne({ entityType: 'inventoryBatch', entityId: req.params.inventoryId }).select('facilityId')
  const facilityId = batch?.facilityId || firstAudit?.facilityId
  if (!facilityId) throw httpError(404, 'Inventory batch or its audit history was not found')
  assertCanManageFacility(req, facilityId)
  const rows = await AuditEvent.find({ entityType: 'inventoryBatch', entityId: req.params.inventoryId })
    .sort({ occurredAt: -1 })
    .populate('actorId', 'fullName email')
    .lean()
  return res.json(rows.map(row => ({
    id: String(row._id),
    action: row.action,
    actor: row.actorId?.fullName || row.actorId?.email || 'Unknown user',
    occurredAt: row.occurredAt,
    changedFields: row.changedFields,
    before: row.before,
    after: row.after,
  })))
}))

router.get('/consumption', asyncRoute(async (req, res) => {
  const requested = req.query.facilityId
  const facilityId = scopedFacilityId(req, requested)
  const filter = facilityId ? { facilityId } : {}
  const rows = await ConsumptionHistory.find(filter).sort({ date: -1 }).lean()
  return sendPage(res, req, rows)
}))

router.get('/consumption/:facilityId/:medicineId', validateRequest({
  params: z.object({ facilityId: objectId, medicineId: objectId }),
}), asyncRoute(async (req, res) => {
  const facilityId = scopedFacilityId(req, req.params.facilityId)
  const rows = await ConsumptionHistory.find({
    facilityId,
    medicineId: req.params.medicineId,
  }).sort({ date: 1 }).lean()
  return sendPage(res, req, rows)
}))

router.post('/consumption', requireFacilityManagerOrAdmin, validateRequest({ body: consumptionBody }), asyncRoute(async (req, res) => {
  assertCanManageFacility(req, req.body.facilityId)
  const [facility, medicine] = await Promise.all([
    HealthcareFacility.exists({ _id: req.body.facilityId }),
    Medicine.exists({ _id: req.body.medicineId }),
  ])
  if (!facility) throw httpError(404, 'Healthcare facility not found')
  if (!medicine) throw httpError(404, 'Medicine not found')
  const row = await ConsumptionHistory.create(req.body)
  return res.status(201).json({ id: String(row._id), status: 'created' })
}))

router.get('/predictions/facility/:facilityId', validateRequest({ params: z.object({ facilityId: objectId }) }), asyncRoute(async (req, res) => {
  const facilityId = scopedFacilityId(req, req.params.facilityId)
  const network = await loadNetwork({ facilityId })
  const results = await generatedPredictions(network)
  return sendPage(res, req, results.map(toPredictionApi))
}))

router.post('/predictions/generate', requireFacilityManagerOrAdmin, asyncRoute(async (req, res) => {
  const facilityId = scopedFacilityId(req, req.body?.facilityId)
  const network = await loadNetwork({ facilityId })
  const results = await generatedPredictions(network, new Date(), true)
  return res.json({ generated: results.length, data: results.map(toPredictionApi) })
}))

router.get('/predictions', asyncRoute(async (req, res) => {
  const facilityId = scopedFacilityId(req, req.query.facilityId)
  const network = await loadNetwork({ facilityId })
  const results = await generatedPredictions(network)
  return sendPage(res, req, results.map(toPredictionApi))
}))

router.get('/expiry/alerts', asyncRoute(async (req, res) => {
  const facilityId = scopedFacilityId(req, req.query.facilityId)
  const parsed = z.coerce.number().int().min(1).max(365).default(60).safeParse(req.query.days)
  if (!parsed.success) throw httpError(400, 'days must be between 1 and 365')
  const network = await loadNetwork({ facilityId })
  const rows = toExpiryApi(network).filter(row => row.days_remaining <= parsed.data)
  return sendPage(res, req, rows)
}))

router.get('/expiry', asyncRoute(async (req, res) => {
  const facilityId = scopedFacilityId(req, req.query.facilityId)
  const network = await loadNetwork({ facilityId })
  return sendPage(res, req, toExpiryApi(network))
}))

function redistributionFilter(req) {
  if (req.user.role === 'facilityManager') {
    if (!req.user.facilityId) throw httpError(403, 'Facility manager account has no assigned facility')
    return { $or: [{ sourceFacilityId: req.user.facilityId }, { destinationFacilityId: req.user.facilityId }] }
  }
  const requested = req.query.facilityId
  if (!requested) return {}
  if (!mongoose.isValidObjectId(String(requested))) throw httpError(400, 'facilityId must be a valid MongoDB ObjectId')
  return { $or: [{ sourceFacilityId: requested }, { destinationFacilityId: requested }] }
}

async function populatedRedistribution(filter) {
  return RedistributionRecommendation.find(filter)
    .sort({ createdAt: -1 })
    .populate('sourceFacilityId', 'facilityName')
    .populate('destinationFacilityId', 'facilityName')
    .populate('medicineId', 'medicineName')
    .populate('sourceBatchId', 'batchNumber expiryDate')
    .lean()
}

function toRedistributionApi(row) {
  return {
    id: row.recommendationId,
    recommendationId: row.recommendationId,
    source: row.sourceFacilityId?.facilityName || 'Unknown facility',
    sourceFacilityId: String(row.sourceFacilityId?._id || row.sourceFacilityId),
    destination: row.destinationFacilityId?.facilityName || 'Unknown facility',
    destinationFacilityId: String(row.destinationFacilityId?._id || row.destinationFacilityId),
    medicine: row.medicineId?.medicineName || 'Unknown medicine',
    medicineId: String(row.medicineId?._id || row.medicineId),
    batch: row.sourceBatchId?.batchNumber || 'Batch unavailable',
    quantity: row.suggestedQuantity,
    score: Math.max(0, Math.min(100, Math.round(
      100 - Math.min(60, (row.transportationDistance || 0) * 0.3)
      + Math.min(20, row.estimatedDaysUntilStockout === null ? 0 : Math.max(0, 14 - row.estimatedDaysUntilStockout)),
    ))),
    status: row.status,
    expiry_date: dateIso(row.expiryDate),
    transport_hours: row.transportationHours === null ? null : Number(row.transportationHours.toFixed(1)),
    transportation_distance: row.transportationDistance,
    explanation: row.recommendationReason,
    sourceAvailableStock: row.sourceAvailableStock,
    destinationCurrentStock: row.destinationCurrentStock,
    estimatedDaysUntilStockout: row.estimatedDaysUntilStockout,
  }
}

router.get('/redistribution', asyncRoute(async (req, res) => {
  const rows = await populatedRedistribution(redistributionFilter(req))
  return sendPage(res, req, rows.map(toRedistributionApi))
}))

router.post('/redistribution/generate', requireFacilityManagerOrAdmin, asyncRoute(async (req, res) => {
  const facilityId = scopedFacilityId(req, req.body?.facilityId)
  const network = await loadNetwork({ facilityId })
  const recommendations = generateRedistributionRecommendations(network.rows)
  const scope = facilityId
    ? { $or: [{ sourceFacilityId: facilityId }, { destinationFacilityId: facilityId }], status: 'Proposed' }
    : { status: 'Proposed' }
  await RedistributionRecommendation.deleteMany(scope)
  if (recommendations.length) await RedistributionRecommendation.insertMany(recommendations, { ordered: true })
  const rows = await populatedRedistribution(facilityId
    ? { $or: [{ sourceFacilityId: facilityId }, { destinationFacilityId: facilityId }] }
    : {})
  return res.json({ generated: recommendations.length, data: rows.map(toRedistributionApi) })
}))

router.post('/redistribution/:recommendationId/approve', requireRole('admin'), validateRequest({
  params: z.object({ recommendationId: z.string().uuid() }),
}), asyncRoute(async (req, res) => {
  const session = await mongoose.startSession()
  let approved
  try {
    await session.withTransaction(async () => {
      const recommendation = await RedistributionRecommendation.findOne({
        recommendationId: req.params.recommendationId,
      }).session(session)
      if (!recommendation) throw httpError(404, 'Redistribution recommendation not found')
      if (recommendation.status !== 'Proposed') throw httpError(409, 'Recommendation has already been processed')

      const [sourceBatch, medicine, sourceFacility, destinationFacility] = await Promise.all([
        Inventory.findById(recommendation.sourceBatchId).session(session),
        Medicine.findById(recommendation.medicineId).session(session),
        HealthcareFacility.findById(recommendation.sourceFacilityId).session(session),
        HealthcareFacility.findById(recommendation.destinationFacilityId).session(session),
      ])
      if (!sourceBatch || !medicine || !sourceFacility || !destinationFacility) {
        throw httpError(409, 'Recommendation references unavailable supply records')
      }
      if (new Date(sourceBatch.expiryDate) <= new Date() || sourceBatch.quantityAvailable < recommendation.suggestedQuantity) {
        throw httpError(409, 'Selected batch is expired or no longer has the proposed quantity')
      }

      const now = new Date()
      const [sourceBatches, sourceHistory] = await Promise.all([
        Inventory.find({
          facilityId: recommendation.sourceFacilityId,
          medicineId: recommendation.medicineId,
          expiryDate: { $gt: now },
          quantityAvailable: { $gt: 0 },
        }).session(session),
        ConsumptionHistory.find({
          facilityId: recommendation.sourceFacilityId,
          medicineId: recommendation.medicineId,
          date: { $gte: new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000), $lte: now },
        }).session(session).lean(),
      ])
      const availableStock = sourceBatches.reduce((total, batch) => total + batch.quantityAvailable, 0)
      const sourceDemand = analyzeConsumption(sourceHistory, now).dailyDemand
      const protectedStock = (sourceBatch.safetyStockLevel ?? medicine.safetyStockLevel)
        + sourceDemand * (sourceBatch.supplierLeadTime ?? medicine.supplierLeadTime)
      if (availableStock - recommendation.suggestedQuantity < protectedStock) {
        throw httpError(409, 'The transfer would reduce source stock below its safety and lead-time buffer')
      }

      const quantity = recommendation.suggestedQuantity
      recommendation.status = 'Approved'
      await recommendation.save({ session })
      const [transfer] = await TransferRequest.create([{
        sourceFacilityId: recommendation.sourceFacilityId,
        destinationFacilityId: recommendation.destinationFacilityId,
        medicineId: recommendation.medicineId,
        sourceBatchId: sourceBatch._id,
        recommendationId: recommendation.recommendationId,
        requestedQuantity: quantity,
        approvedQuantity: quantity,
        status: 'Approved',
        requestedAt: now,
        approvedAt: now,
        approvedBy: req.user.id,
        sourceBatchNumber: sourceBatch.batchNumber,
        notes: `Approved from batch ${sourceBatch.batchNumber}; awaiting dispatch.`,
        history: [{ action: 'approved', status: 'Approved', actorId: req.user.id, occurredAt: now }],
      }], { session })
      await AuditEvent.create([auditEvent({
        entityType: 'transfer',
        entityId: transfer.transferId,
        facilityId: recommendation.sourceFacilityId,
        medicineId: recommendation.medicineId,
        actorId: req.user.id,
        action: 'approved',
        after: { status: 'Approved', approvedQuantity: quantity, sourceBatchNumber: sourceBatch.batchNumber },
      })], { session })
      await Notification.create([
        {
          facilityId: recommendation.sourceFacilityId,
          title: 'Transfer ready for dispatch',
          message: `${quantity} units of ${medicine.medicineName} were approved from ${sourceFacility.facilityName} to ${destinationFacility.facilityName}.`,
          severity: 'success',
        },
        {
          facilityId: recommendation.destinationFacilityId,
          title: 'Transfer approved',
          message: `${quantity} units of ${medicine.medicineName} are awaiting dispatch from ${sourceFacility.facilityName}.`,
          severity: 'info',
        },
      ], { session, ordered: true })
      approved = { recommendationId: recommendation.recommendationId, transferId: transfer.transferId, status: recommendation.status, quantity }
    })
  } finally {
    await session.endSession()
  }
  return res.json(approved)
}))

router.post('/redistribution/:recommendationId/reject', requireRole('admin'), validateRequest({
  params: z.object({ recommendationId: z.string().uuid() }),
}), asyncRoute(async (req, res) => {
  const session = await mongoose.startSession()
  let rejected
  try {
    await session.withTransaction(async () => {
      const row = await RedistributionRecommendation.findOne({
        recommendationId: req.params.recommendationId,
      }).session(session)
      if (!row) throw httpError(404, 'Redistribution recommendation not found')
      if (row.status !== 'Proposed') throw httpError(409, 'Recommendation has already been processed')
      const sourceBatch = await Inventory.findById(row.sourceBatchId).session(session)
      const now = new Date()
      row.status = 'Rejected'
      await row.save({ session })
      const [transfer] = await TransferRequest.create([{
        sourceFacilityId: row.sourceFacilityId,
        destinationFacilityId: row.destinationFacilityId,
        medicineId: row.medicineId,
        sourceBatchId: row.sourceBatchId,
        sourceBatchNumber: sourceBatch?.batchNumber || '',
        recommendationId: row.recommendationId,
        requestedQuantity: row.suggestedQuantity,
        status: 'Rejected',
        requestedAt: now,
        rejectedAt: now,
        rejectedBy: req.user.id,
        notes: String(req.body?.notes || '').slice(0, 1200),
        history: [{ action: 'rejected', status: 'Rejected', actorId: req.user.id, occurredAt: now, notes: String(req.body?.notes || '').slice(0, 1200) }],
      }], { session })
      await AuditEvent.create([auditEvent({
        entityType: 'transfer',
        entityId: transfer.transferId,
        facilityId: row.sourceFacilityId,
        medicineId: row.medicineId,
        actorId: req.user.id,
        action: 'rejected',
        after: { status: 'Rejected', reason: transfer.notes },
      })], { session })
      rejected = { recommendationId: row.recommendationId, transferId: transfer.transferId, status: row.status }
    })
  } finally {
    await session.endSession()
  }
  return res.json(rejected)
}))

async function generateProcurement(network, now = new Date()) {
  const pendingTransfers = await TransferRequest.find({ status: 'Dispatched' }).lean()
  const openRedistribution = await RedistributionRecommendation.find({ status: 'Proposed' }).lean()
  const recommendations = []
  for (const row of network.rows) {
    if (!row.dailyDemand || row.historyDays < 7) continue
    const incomingRedistribution = openRedistribution
      .filter(item => String(item.destinationFacilityId) === String(row.facilityId)
        && String(item.medicineId) === String(row.medicineId))
      .reduce((total, item) => total + item.suggestedQuantity, 0)
    const pendingTransferQuantity = pendingTransfers
      .filter(item => String(item.destinationFacilityId) === String(row.facilityId)
        && String(item.medicineId) === String(row.medicineId))
      .reduce((total, item) => total + item.dispatchedQuantity, 0)
    const calculation = calculateProcurement({
      facilityName: row.facilityName,
      medicineName: row.medicineName,
      currentStock: row.currentStock,
      averageDailyConsumption: row.dailyDemand,
      safetyStock: row.safetyStock,
      supplierLeadTime: row.supplierLeadTime,
      incomingRedistribution,
      pendingTransferQuantity,
    })
    if (calculation.recommendedPurchaseQuantity === 0) continue
    recommendations.push({
      facilityId: row.facilityId,
      medicineId: row.medicineId,
      currentStock: row.currentStock,
      expectedDemand: calculation.expectedDemand,
      recommendedPurchaseQuantity: calculation.recommendedPurchaseQuantity,
      supplierLeadTime: row.supplierLeadTime,
      recommendationReason: calculation.recommendationReason,
      status: 'Proposed',
      createdAt: now,
    })
  }
  return recommendations
}

function procurementFilter(req) {
  if (req.user.role === 'facilityManager') {
    if (!req.user.facilityId) throw httpError(403, 'Facility manager account has no assigned facility')
    return { facilityId: req.user.facilityId }
  }
  const requested = req.query.facilityId
  if (!requested) return {}
  if (!mongoose.isValidObjectId(String(requested))) throw httpError(400, 'facilityId must be a valid MongoDB ObjectId')
  return { facilityId: requested }
}

async function populatedProcurement(filter) {
  return ProcurementRecommendation.find(filter)
    .sort({ createdAt: -1 })
    .populate('facilityId', 'facilityName')
    .populate('medicineId', 'medicineName')
    .lean()
}

function toProcurementApi(row) {
  return {
    id: row.recommendationId,
    recommendationId: row.recommendationId,
    facility: row.facilityId?.facilityName || 'Unknown facility',
    facilityId: String(row.facilityId?._id || row.facilityId),
    medicine: row.medicineId?.medicineName || 'Unknown medicine',
    medicineId: String(row.medicineId?._id || row.medicineId),
    currentStock: row.currentStock,
    quantity: row.recommendedPurchaseQuantity,
    recommendedPurchaseQuantity: row.recommendedPurchaseQuantity,
    expectedDemand: row.expectedDemand,
    required_date: dateIso(new Date(row.createdAt.getTime() + row.supplierLeadTime * 24 * 60 * 60 * 1000)),
    priority: row.recommendedPurchaseQuantity >= row.expectedDemand ? 'Urgent' : 'Normal',
    status: row.status,
    explanation: row.recommendationReason,
    supplierLeadTime: row.supplierLeadTime,
  }
}

router.get('/procurement', asyncRoute(async (req, res) => {
  const rows = await populatedProcurement(procurementFilter(req))
  return sendPage(res, req, rows.map(toProcurementApi))
}))

router.post('/procurement/generate', requireFacilityManagerOrAdmin, asyncRoute(async (req, res) => {
  const facilityId = scopedFacilityId(req, req.body?.facilityId)
  const network = await loadNetwork({ facilityId })
  const recommendations = await generateProcurement(network)
  await ProcurementRecommendation.deleteMany(facilityId
    ? { facilityId, status: 'Proposed' }
    : { status: 'Proposed' })
  if (recommendations.length) await ProcurementRecommendation.insertMany(recommendations, { ordered: true })
  const rows = await populatedProcurement(facilityId ? { facilityId } : {})
  return res.json({ generated: recommendations.length, data: rows.map(toProcurementApi) })
}))

router.post('/procurement/:recommendationId/approve', requireRole('admin'), validateRequest({
  params: z.object({ recommendationId: z.string().uuid() }),
}), asyncRoute(async (req, res) => {
  const row = await ProcurementRecommendation.findOneAndUpdate(
    { recommendationId: req.params.recommendationId, status: 'Proposed' },
    { $set: { status: 'Approved' } },
    { returnDocument: "after", runValidators: true },
  )
  if (!row) {
    const exists = await ProcurementRecommendation.exists({ recommendationId: req.params.recommendationId })
    if (!exists) throw httpError(404, 'Procurement recommendation not found')
    throw httpError(409, 'Recommendation has already been processed')
  }
  return res.json({ recommendationId: row.recommendationId, status: row.status })
}))

router.post('/procurement/:recommendationId/reject', requireRole('admin'), validateRequest({
  params: z.object({ recommendationId: z.string().uuid() }),
}), asyncRoute(async (req, res) => {
  const row = await ProcurementRecommendation.findOneAndUpdate(
    { recommendationId: req.params.recommendationId, status: 'Proposed' },
    { $set: { status: 'Rejected' } },
    { returnDocument: "after", runValidators: true },
  )
  if (!row) {
    const exists = await ProcurementRecommendation.exists({ recommendationId: req.params.recommendationId })
    if (!exists) throw httpError(404, 'Procurement recommendation not found')
    throw httpError(409, 'Recommendation has already been processed')
  }
  return res.json({ recommendationId: row.recommendationId, status: row.status })
}))

function transferFilter(req) {
  if (req.user.role === 'facilityManager') {
    if (!req.user.facilityId) throw httpError(403, 'Facility manager account has no assigned facility')
    return { $or: [{ sourceFacilityId: req.user.facilityId }, { destinationFacilityId: req.user.facilityId }] }
  }
  const requested = req.query.facilityId
  if (!requested) return {}
  if (!mongoose.isValidObjectId(String(requested))) throw httpError(400, 'facilityId must be a valid MongoDB ObjectId')
  return { $or: [{ sourceFacilityId: requested }, { destinationFacilityId: requested }] }
}

function toTransferApi(row) {
  const actor = value => value?.fullName || value?.email || null
  return {
    id: row.transferId,
    transferId: row.transferId,
    recommendationId: row.recommendationId,
    source: row.sourceFacilityId?.facilityName || 'Unknown facility',
    sourceFacilityId: String(row.sourceFacilityId?._id || row.sourceFacilityId),
    destination: row.destinationFacilityId?.facilityName || 'Unknown facility',
    destinationFacilityId: String(row.destinationFacilityId?._id || row.destinationFacilityId),
    medicine: row.medicineId?.medicineName || 'Unknown medicine',
    medicineId: String(row.medicineId?._id || row.medicineId),
    sourceBatchId: row.sourceBatchId ? String(row.sourceBatchId?._id || row.sourceBatchId) : null,
    destinationBatchId: row.destinationBatchId ? String(row.destinationBatchId?._id || row.destinationBatchId) : null,
    sourceBatchNumber: row.sourceBatchNumber,
    requestedQuantity: row.requestedQuantity,
    approvedQuantity: row.approvedQuantity,
    dispatchedQuantity: row.dispatchedQuantity,
    receivedQuantity: row.receivedQuantity,
    dispatchReference: row.dispatchReference,
    dispatchNotes: row.dispatchNotes,
    discrepancyReason: row.discrepancyReason,
    status: row.status,
    requestedAt: row.requestedAt,
    approvedAt: row.approvedAt,
    rejectedAt: row.rejectedAt,
    dispatchedAt: row.dispatchedAt,
    receivedAt: row.receivedAt,
    reconciledAt: row.reconciledAt,
    completedAt: row.completedAt,
    approvedBy: actor(row.approvedBy),
    rejectedBy: actor(row.rejectedBy),
    dispatchedBy: actor(row.dispatchedBy),
    receivedBy: actor(row.receivedBy),
    completedBy: actor(row.completedBy),
    history: (row.history || []).map(event => ({
      action: event.action,
      status: event.status,
      actor: actor(event.actorId) || 'Unknown user',
      occurredAt: event.occurredAt,
      notes: event.notes,
    })),
    notes: row.notes,
  }
}

async function populatedTransfers(filter) {
  return TransferRequest.find(filter).sort({ requestedAt: -1 })
    .populate('sourceFacilityId', 'facilityName')
    .populate('destinationFacilityId', 'facilityName')
    .populate('medicineId', 'medicineName')
    .populate('approvedBy rejectedBy dispatchedBy receivedBy completedBy', 'fullName email')
    .populate('history.actorId', 'fullName email')
    .lean()
}

router.get('/transfer-requests', asyncRoute(async (req, res) => {
  const rows = await populatedTransfers(transferFilter(req))
  return sendPage(res, req, rows.map(toTransferApi))
}))

router.post('/transfers/:transferId/dispatch', requireFacilityManagerOrAdmin, validateRequest({
  params: z.object({ transferId: z.string().uuid() }),
  body: dispatchBody,
}), asyncRoute(async (req, res) => {
  const session = await mongoose.startSession()
  let result
  try {
    await session.withTransaction(async () => {
      const transfer = await TransferRequest.findOne({ transferId: req.params.transferId }).session(session)
      if (!transfer) throw httpError(404, 'Transfer not found')
      assertTransferFacility(req, transfer, 'source')
      if (transfer.status !== 'Approved') throw httpError(409, 'Only an approved transfer can be dispatched')
      if (req.body.dispatchedQuantity > transfer.approvedQuantity) {
        throw httpError(400, 'Dispatched quantity cannot exceed the approved quantity')
      }
      const sourceBatch = await Inventory.findById(transfer.sourceBatchId).session(session)
      const medicine = await Medicine.findById(transfer.medicineId).session(session)
      if (!sourceBatch || !medicine) throw httpError(409, 'The approved source stock is no longer available')
      const now = new Date()
      if (sourceBatch.expiryDate <= now || sourceBatch.quantityAvailable < req.body.dispatchedQuantity) {
        throw httpError(409, 'Source batch is expired or has insufficient stock')
      }
      const [sourceBatches, sourceHistory] = await Promise.all([
        Inventory.find({
          facilityId: transfer.sourceFacilityId,
          medicineId: transfer.medicineId,
          expiryDate: { $gt: now },
          quantityAvailable: { $gt: 0 },
        }).session(session),
        ConsumptionHistory.find({
          facilityId: transfer.sourceFacilityId,
          medicineId: transfer.medicineId,
          date: { $gte: new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000), $lte: now },
        }).session(session).lean(),
      ])
      const totalStock = sourceBatches.reduce((total, batch) => total + batch.quantityAvailable, 0)
      const dailyDemand = analyzeConsumption(sourceHistory, now).dailyDemand
      const buffer = (sourceBatch.safetyStockLevel ?? medicine.safetyStockLevel)
        + dailyDemand * (sourceBatch.supplierLeadTime ?? medicine.supplierLeadTime)
      if (totalStock - req.body.dispatchedQuantity < buffer) {
        throw httpError(409, 'Dispatch would reduce source stock below its safety and lead-time buffer')
      }
      const before = auditInventorySnapshot(sourceBatch)
      sourceBatch.quantityAvailable -= req.body.dispatchedQuantity
      sourceBatch.lastUpdated = now
      await sourceBatch.save({ session })
      const after = auditInventorySnapshot(sourceBatch)
      transfer.dispatchedQuantity = req.body.dispatchedQuantity
      transfer.dispatchReference = req.body.dispatchReference
      transfer.dispatchNotes = req.body.dispatchNotes || ''
      transfer.dispatchedAt = now
      transfer.dispatchedBy = req.user.id
      transfer.status = 'Dispatched'
      transfer.history.push({
        action: 'dispatched',
        status: 'Dispatched',
        actorId: req.user.id,
        occurredAt: now,
        notes: `${req.body.dispatchedQuantity} units · ${req.body.dispatchReference}${req.body.dispatchNotes ? ` · ${req.body.dispatchNotes}` : ''}`,
      })
      await transfer.save({ session })
      await AuditEvent.create([
        auditEvent({
          entityType: 'inventoryBatch',
          entityId: sourceBatch._id,
          facilityId: sourceBatch.facilityId,
          medicineId: sourceBatch.medicineId,
          actorId: req.user.id,
          action: 'updated',
          before,
          after,
          notes: `Dispatched to transfer ${transfer.transferId}`,
        }),
        auditEvent({
          entityType: 'transfer',
          entityId: transfer.transferId,
          facilityId: transfer.sourceFacilityId,
          medicineId: transfer.medicineId,
          actorId: req.user.id,
          action: 'dispatched',
          before: { status: 'Approved' },
          after: { status: 'Dispatched', dispatchedQuantity: req.body.dispatchedQuantity, dispatchReference: req.body.dispatchReference },
        }),
      ], { session, ordered: true })
      result = { transferId: transfer.transferId, status: transfer.status, dispatchedQuantity: transfer.dispatchedQuantity }
    })
  } finally {
    await session.endSession()
  }
  return res.json(result)
}))

router.post('/transfers/:transferId/receive', requireFacilityManagerOrAdmin, validateRequest({
  params: z.object({ transferId: z.string().uuid() }),
  body: receiveBody,
}), asyncRoute(async (req, res) => {
  const session = await mongoose.startSession()
  let result
  try {
    await session.withTransaction(async () => {
      const transfer = await TransferRequest.findOne({ transferId: req.params.transferId }).session(session)
      if (!transfer) throw httpError(404, 'Transfer not found')
      assertTransferFacility(req, transfer, 'destination')
      if (transfer.status !== 'Dispatched') throw httpError(409, 'Only a dispatched transfer can be received')
      if (req.body.receivedQuantity > transfer.dispatchedQuantity) {
        throw httpError(400, 'Received quantity cannot exceed the dispatched quantity')
      }
      if (req.body.receivedQuantity < transfer.dispatchedQuantity && !req.body.discrepancyReason?.trim()) {
        throw httpError(400, 'Explain the discrepancy when received quantity is lower than dispatched quantity')
      }
      const sourceBatch = await Inventory.findById(transfer.sourceBatchId).session(session)
      if (!sourceBatch) throw httpError(409, 'Source batch reference is unavailable')
      const now = new Date()
      const [destinationBatch] = await Inventory.create([{
        facilityId: transfer.destinationFacilityId,
        medicineId: transfer.medicineId,
        batchNumber: `TR-${transfer.transferId}`,
        quantityAvailable: req.body.receivedQuantity,
        expiryDate: sourceBatch.expiryDate,
        lastUpdated: now,
        storageConditions: sourceBatch.storageConditions,
        supplier: sourceBatch.supplier,
        safetyStockLevel: sourceBatch.safetyStockLevel,
        supplierLeadTime: sourceBatch.supplierLeadTime,
        sourceTransferId: transfer.transferId,
        originalBatchNumber: transfer.sourceBatchNumber || sourceBatch.batchNumber,
      }], { session })
      const discrepancy = req.body.receivedQuantity < transfer.dispatchedQuantity
      transfer.destinationBatchId = destinationBatch._id
      transfer.receivedQuantity = req.body.receivedQuantity
      transfer.discrepancyReason = discrepancy ? req.body.discrepancyReason.trim() : ''
      transfer.receivedAt = now
      transfer.reconciledAt = now
      transfer.receivedBy = req.user.id
      transfer.status = 'Received'
      transfer.history.push({
        action: 'received',
        status: 'Received',
        actorId: req.user.id,
        occurredAt: now,
        notes: discrepancy
          ? `Received ${req.body.receivedQuantity} of ${transfer.dispatchedQuantity}; discrepancy: ${req.body.discrepancyReason.trim()}`
          : `Received and reconciled ${req.body.receivedQuantity} units`,
      })
      await transfer.save({ session })
      await AuditEvent.create([
        auditEvent({
          entityType: 'inventoryBatch',
          entityId: destinationBatch._id,
          facilityId: transfer.destinationFacilityId,
          medicineId: transfer.medicineId,
          actorId: req.user.id,
          action: 'created',
          after: auditInventorySnapshot(destinationBatch),
          notes: `Received from transfer ${transfer.transferId}`,
        }),
        auditEvent({
          entityType: 'transfer',
          entityId: transfer.transferId,
          facilityId: transfer.destinationFacilityId,
          medicineId: transfer.medicineId,
          actorId: req.user.id,
          action: 'received',
          before: { status: 'Dispatched' },
          after: {
            status: 'Received',
            dispatchedQuantity: transfer.dispatchedQuantity,
            receivedQuantity: transfer.receivedQuantity,
            discrepancyReason: transfer.discrepancyReason,
            reconciledAt: now.toISOString(),
          },
        }),
      ], { session, ordered: true })
      await Notification.create([{
        facilityId: transfer.destinationFacilityId,
        title: discrepancy ? 'Transfer discrepancy recorded' : 'Transfer received',
        message: discrepancy
          ? `${req.body.receivedQuantity} of ${transfer.dispatchedQuantity} units were reconciled. A discrepancy reason was recorded.`
          : `${req.body.receivedQuantity} units were received and added to facility inventory.`,
        severity: discrepancy ? 'warning' : 'success',
      }], { session })
      result = {
        transferId: transfer.transferId,
        status: transfer.status,
        destinationBatchId: String(destinationBatch._id),
        dispatchedQuantity: transfer.dispatchedQuantity,
        receivedQuantity: transfer.receivedQuantity,
        discrepancyReason: transfer.discrepancyReason,
      }
    })
  } finally {
    await session.endSession()
  }
  return res.json(result)
}))

router.post('/transfers/:transferId/complete', requireFacilityManagerOrAdmin, validateRequest({
  params: z.object({ transferId: z.string().uuid() }),
}), asyncRoute(async (req, res) => {
  const session = await mongoose.startSession()
  let result
  try {
    await session.withTransaction(async () => {
      const transfer = await TransferRequest.findOne({ transferId: req.params.transferId }).session(session)
      if (!transfer) throw httpError(404, 'Transfer not found')
      assertTransferFacility(req, transfer, 'destination')
      if (transfer.status !== 'Received' || !transfer.destinationBatchId || transfer.reconciledAt === null) {
        throw httpError(409, 'Only a received and reconciled transfer can be completed')
      }
      const now = new Date()
      transfer.status = 'Completed'
      transfer.completedAt = now
      transfer.completedBy = req.user.id
      transfer.history.push({
        action: 'completed',
        status: 'Completed',
        actorId: req.user.id,
        occurredAt: now,
        notes: 'Inventory receipt has been reconciled and the transfer is complete.',
      })
      await transfer.save({ session })
      await AuditEvent.create([auditEvent({
        entityType: 'transfer',
        entityId: transfer.transferId,
        facilityId: transfer.destinationFacilityId,
        medicineId: transfer.medicineId,
        actorId: req.user.id,
        action: 'completed',
        before: { status: 'Received' },
        after: { status: 'Completed', completedAt: now.toISOString() },
      })], { session })
      result = { transferId: transfer.transferId, status: transfer.status, completedAt: transfer.completedAt }
    })
  } finally {
    await session.endSession()
  }
  return res.json(result)
}))

router.get('/notifications', asyncRoute(async (req, res) => {
  const filter = req.user.role === 'facilityManager'
    ? { facilityId: scopedFacilityId(req) }
    : {}
  const rows = await Notification.find(filter).sort({ createdAt: -1 }).limit(50).lean()
  return res.json(rows.map(row => ({
    id: String(row._id),
    title: row.title,
    message: row.message,
    severity: row.severity,
    read: row.read,
  })))
}))

router.get('/dashboard/overview', asyncRoute(async (req, res) => {
  const facilityId = scopedFacilityId(req, req.query.facilityId)
  const network = await loadNetwork({ facilityId })
  const predictions = await generatedPredictions(network)
  const expiry = toExpiryApi(network)
  const recommendations = await RedistributionRecommendation.find({
    status: 'Proposed',
    ...(facilityId ? { $or: [{ sourceFacilityId: facilityId }, { destinationFacilityId: facilityId }] } : {}),
  }).lean()
  return res.json({
    generatedAt: new Date().toISOString(),
    healthcareFacilities: network.facilities.length,
    medicinesMonitored: network.medicines.length,
    inventoryRecords: network.rows.length,
    predictedStockoutRisks: predictions.filter(row => row.riskLevel === 'critical' || row.riskLevel === 'high').length,
    expiringWithin90Days: expiry.filter(row => row.days_remaining >= 0 && row.days_remaining <= 90).length,
    proposedRedistributions: recommendations.length,
  })
}))

router.get('/dashboard/inventory-trends', asyncRoute(async (req, res) => {
  const facilityId = scopedFacilityId(req, req.query.facilityId)
  const filter = {
    date: { $gte: new Date(Date.now() - 14 * 24 * 60 * 60 * 1000) },
    ...(facilityId ? { facilityId } : {}),
  }
  const history = await ConsumptionHistory.find(filter).lean()
  const network = await loadNetwork({ facilityId })
  const rows = []
  for (let offset = 13; offset >= 0; offset--) {
    const date = new Date()
    date.setUTCHours(0, 0, 0, 0)
    date.setUTCDate(date.getUTCDate() - offset)
    const key = date.toISOString().slice(0, 10)
    const actual = history.filter(item => dateIso(item.date) === key)
      .reduce((total, item) => total + item.quantityConsumed, 0)
    const average = network.rows.reduce((total, row) => total + row.dailyDemand, 0)
    rows.push({ date: key, actual, forecast: Number(average.toFixed(1)) })
  }
  return res.json(rows)
}))

router.get('/dashboard/stockout-risks', asyncRoute(async (req, res) => {
  const facilityId = scopedFacilityId(req, req.query.facilityId)
  const network = await loadNetwork({ facilityId })
  const rows = (await generatedPredictions(network))
    .filter(row => ['critical', 'high', 'medium'].includes(row.riskLevel))
    .sort((a, b) => (a.daysUntilStockout ?? Number.MAX_SAFE_INTEGER) - (b.daysUntilStockout ?? Number.MAX_SAFE_INTEGER))
    .map(toPredictionApi)
  return sendPage(res, req, rows)
}))

router.get('/dashboard/expiry-summary', asyncRoute(async (req, res) => {
  const facilityId = scopedFacilityId(req, req.query.facilityId)
  const network = await loadNetwork({ facilityId })
  const rows = toExpiryApi(network)
  return res.json({
    within7Days: rows.filter(row => row.days_remaining >= 0 && row.days_remaining <= 7).length,
    within30Days: rows.filter(row => row.days_remaining >= 0 && row.days_remaining <= 30).length,
    within60Days: rows.filter(row => row.days_remaining >= 0 && row.days_remaining <= 60).length,
    expired: rows.filter(row => row.days_remaining < 0).length,
  })
}))

function reportDate(value, label) {
  if (!value) return null
  const date = new Date(`${value}T00:00:00.000Z`)
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw httpError(400, `${label} must be a valid calendar date`)
  }
  return date
}

async function reportRows({ type, facilityId, medicineId, start, end }) {
  const range = { $gte: start, $lt: end }
  if (type === 'inventory') {
    const filter = { entityType: 'inventoryBatch', occurredAt: range }
    if (facilityId) filter.facilityId = facilityId
    if (medicineId) filter.medicineId = medicineId
    const rows = await AuditEvent.find(filter).sort({ occurredAt: -1 }).limit(5000)
      .populate('facilityId', 'facilityName')
      .populate('medicineId', 'medicineName')
      .populate('actorId', 'fullName email')
      .lean()
    return rows.map(row => ({
      date: row.occurredAt,
      action: row.action,
      facility: row.facilityId?.facilityName || 'Unknown facility',
      medicine: row.medicineId?.medicineName || 'Unknown medicine',
      batch: row.after?.batchNumber || row.before?.batchNumber || '',
      quantityBefore: row.before?.quantityAvailable ?? '',
      quantityAfter: row.after?.quantityAvailable ?? '',
      changedFields: row.changedFields.join(', '),
      actor: row.actorId?.fullName || row.actorId?.email || 'Unknown user',
      notes: row.notes,
    }))
  }
  if (type === 'consumption') {
    const filter = { date: range }
    if (facilityId) filter.facilityId = facilityId
    if (medicineId) filter.medicineId = medicineId
    const rows = await ConsumptionHistory.find(filter).sort({ date: -1 }).limit(5000)
      .populate('facilityId', 'facilityName')
      .populate('medicineId', 'medicineName unit')
      .lean()
    return rows.map(row => ({
      date: row.date,
      facility: row.facilityId?.facilityName || 'Unknown facility',
      medicine: row.medicineId?.medicineName || 'Unknown medicine',
      quantityConsumed: row.quantityConsumed,
      unit: row.medicineId?.unit || 'units',
      period: row.consumptionPeriod,
    }))
  }
  if (type === 'stockout') {
    const filter = { generatedAt: range }
    if (facilityId) filter.facilityId = facilityId
    if (medicineId) filter.medicineId = medicineId
    const rows = await Prediction.find(filter).sort({ generatedAt: -1 }).limit(5000)
      .populate('facilityId', 'facilityName')
      .populate('medicineId', 'medicineName')
      .lean()
    return rows.map(row => ({
      generatedAt: row.generatedAt,
      facility: row.facilityId?.facilityName || 'Unknown facility',
      medicine: row.medicineId?.medicineName || 'Unknown medicine',
      currentStock: row.currentStock,
      averageDailyConsumption: row.averageDailyConsumption,
      daysUntilStockout: row.daysUntilStockout ?? '',
      predictedStockoutDate: dateIso(row.predictedStockoutDate) || '',
      riskLevel: row.riskLevel,
      confidence: row.predictionConfidence,
      explanation: row.explanation,
    }))
  }
  if (type === 'expiry') {
    const filter = { expiryDate: range }
    if (facilityId) filter.facilityId = facilityId
    if (medicineId) filter.medicineId = medicineId
    const rows = await Inventory.find(filter).sort({ expiryDate: 1 }).limit(5000)
      .populate('facilityId', 'facilityName')
      .populate('medicineId', 'medicineName unit')
      .lean()
    return rows.map(row => ({
      expiryDate: dateIso(row.expiryDate),
      facility: row.facilityId?.facilityName || 'Unknown facility',
      medicine: row.medicineId?.medicineName || 'Unknown medicine',
      batch: row.batchNumber,
      quantity: row.quantityAvailable,
      unit: row.medicineId?.unit || 'units',
      status: row.expiryDate < new Date() ? 'Expired' : 'Expiry date in selected range',
    }))
  }
  const filter = {
    $or: ['requestedAt', 'approvedAt', 'rejectedAt', 'dispatchedAt', 'receivedAt', 'completedAt']
      .map(field => ({ [field]: range })),
  }
  if (facilityId) filter.$and = [{ $or: [{ sourceFacilityId: facilityId }, { destinationFacilityId: facilityId }] }]
  if (medicineId) filter.medicineId = medicineId
  const rows = await TransferRequest.find(filter).sort({ requestedAt: -1 }).limit(5000)
    .populate('sourceFacilityId', 'facilityName')
    .populate('destinationFacilityId', 'facilityName')
    .populate('medicineId', 'medicineName')
    .lean()
  return rows.map(row => ({
    transferId: row.transferId,
    status: row.status,
    requestedAt: row.requestedAt,
    approvedAt: row.approvedAt || '',
    dispatchedAt: row.dispatchedAt || '',
    receivedAt: row.receivedAt || '',
    completedAt: row.completedAt || '',
    source: row.sourceFacilityId?.facilityName || 'Unknown facility',
    destination: row.destinationFacilityId?.facilityName || 'Unknown facility',
    medicine: row.medicineId?.medicineName || 'Unknown medicine',
    requestedQuantity: row.requestedQuantity,
    dispatchedQuantity: row.dispatchedQuantity,
    receivedQuantity: row.receivedQuantity ?? '',
    discrepancyReason: row.discrepancyReason,
  }))
}

router.get('/reports', asyncRoute(async (req, res) => {
  const parsed = reportQuery.safeParse(req.query)
  if (!parsed.success) throw httpError(400, 'Report filters must use a supported type and valid identifiers/dates')
  const { type, startDate, endDate, medicineId } = parsed.data
  const facilityId = scopedFacilityId(req, parsed.data.facilityId)
  const now = new Date()
  const endInclusive = reportDate(endDate, 'endDate') || new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  const start = reportDate(startDate, 'startDate')
    || new Date(endInclusive.getTime() - 29 * 24 * 60 * 60 * 1000)
  if (start > endInclusive) throw httpError(400, 'startDate must be on or before endDate')
  const end = new Date(endInclusive.getTime() + 24 * 60 * 60 * 1000)
  if (end.getTime() - start.getTime() > 5 * 366 * 24 * 60 * 60 * 1000) {
    throw httpError(400, 'Report date range cannot exceed five years')
  }
  if (medicineId && !await Medicine.exists({ _id: medicineId })) throw httpError(404, 'Medicine not found')
  const [rows, network] = await Promise.all([
    reportRows({ type, facilityId, medicineId, start, end }),
    loadNetwork({ facilityId }),
  ])
  const predictions = await generatedPredictions(network)
  const expiry = toExpiryApi(network)
  return res.json({
    reportType: type,
    startDate: dateIso(start),
    endDate: dateIso(endInclusive),
    generated_at: now.toISOString(),
    total: rows.length,
    truncated: rows.length === 5000,
    rows,
    facilities: network.facilities.length,
    medicines: network.medicines.length,
    inventory_records: network.rows.length,
    total_unexpired_units: network.rows.reduce((total, row) => total + row.currentStock, 0),
    critical: predictions.filter(row => row.riskLevel === 'critical').length,
    high: predictions.filter(row => row.riskLevel === 'high').length,
    medium: predictions.filter(row => row.riskLevel === 'medium').length,
    expiry_risk: expiry.filter(row => row.days_remaining >= 0 && row.days_remaining <= 30).length,
    expired_batches: expiry.filter(row => row.days_remaining < 0).length,
  })
}))

export default router
