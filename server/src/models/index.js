import { randomUUID } from 'node:crypto'
import mongoose from 'mongoose'

const { Schema } = mongoose
const objectId = Schema.Types.ObjectId
const uuid = () => randomUUID()

const geoPointSchema = new Schema({
  type: { type: String, enum: ['Point'], required: true },
  coordinates: {
    type: [Number],
    required: true,
    validate: {
      validator: values =>
        Array.isArray(values) &&
        values.length === 2 &&
        Number.isFinite(values[0]) &&
        Number.isFinite(values[1]) &&
        values[0] >= -180 && values[0] <= 180 &&
        values[1] >= -90 && values[1] <= 90,
      message: 'Invalid GeoJSON coordinates',
    },
  },
}, { _id: false })

const facilitySchema = new Schema({
  facilityId: { type: String, unique: true, default: uuid, index: true },
  facilityName: { type: String, required: true, trim: true, maxlength: 160 },
  facilityType: { type: String, required: true, trim: true, maxlength: 80 },
  address: { type: String, default: '', trim: true, maxlength: 240 },
  city: { type: String, required: true, trim: true, maxlength: 100 },
  state: { type: String, default: '', trim: true, maxlength: 100 },
  stateId: { type: String, default: '', trim: true, index: true },
  districtId: { type: String, default: '', trim: true, index: true },
  district: { type: String, default: '', trim: true, maxlength: 100 },
  postalCode: { type: String, default: '', trim: true, maxlength: 20 },
  latitude: { type: Number, min: -90, max: 90 },
  longitude: { type: Number, min: -180, max: 180 },
  location: { type: geoPointSchema, default: undefined },
  contactInformation: {
    phone: { type: String, default: '', trim: true },
    email: { type: String, default: '', trim: true, lowercase: true },
  },
  status: { type: String, enum: ['active', 'inactive', 'maintenance'], default: 'active', index: true },
}, { timestamps: true })

facilitySchema.index({ city: 1, status: 1 })
facilitySchema.index({ stateId: 1, districtId: 1, city: 1, status: 1 })

const medicineSchema = new Schema({
  medicineId: { type: String, unique: true, default: uuid, index: true },
  medicineName: { type: String, required: true, trim: true, maxlength: 160 },
  genericName: { type: String, required: true, trim: true, maxlength: 160 },
  category: { type: String, required: true, trim: true, maxlength: 100 },
  unit: { type: String, required: true, default: 'units', trim: true, maxlength: 40 },
  manufacturer: { type: String, default: '', trim: true, maxlength: 120 },
  minimumStockLevel: { type: Number, min: 0, default: 0 },
  safetyStockLevel: { type: Number, min: 0, default: 0 },
  supplierLeadTime: { type: Number, min: 1, default: 7 },
}, { timestamps: true })
medicineSchema.index({ medicineName: 1 }, { unique: true })
medicineSchema.index({ category: 1 })

const inventorySchema = new Schema({
  inventoryId: { type: String, unique: true, default: uuid, index: true },
  facilityId: { type: objectId, ref: 'HealthcareFacility', required: true, index: true },
  medicineId: { type: objectId, ref: 'Medicine', required: true, index: true },
  batchNumber: { type: String, required: true, trim: true, maxlength: 100 },
  quantityAvailable: { type: Number, required: true, min: 0 },
  expiryDate: { type: Date, required: true, index: true },
  lastUpdated: { type: Date, default: Date.now },
  storageConditions: { type: String, default: '', trim: true, maxlength: 240 },
  supplier: { type: String, default: '', trim: true, maxlength: 120 },
  safetyStockLevel: { type: Number, min: 0 },
  supplierLeadTime: { type: Number, min: 1, max: 365 },
  sourceTransferId: { type: String, trim: true, maxlength: 100 },
  originalBatchNumber: { type: String, default: null, trim: true, maxlength: 100 },
}, { timestamps: true })
inventorySchema.index({ facilityId: 1, medicineId: 1, expiryDate: 1 })
inventorySchema.index({ facilityId: 1, medicineId: 1, batchNumber: 1 }, { unique: true })
inventorySchema.index({ sourceTransferId: 1 }, { unique: true, sparse: true })

const consumptionHistorySchema = new Schema({
  facilityId: { type: objectId, ref: 'HealthcareFacility', required: true },
  medicineId: { type: objectId, ref: 'Medicine', required: true },
  date: { type: Date, required: true },
  quantityConsumed: { type: Number, required: true, min: 0 },
  consumptionPeriod: { type: String, default: 'daily', enum: ['daily'] },
}, { timestamps: true })
consumptionHistorySchema.index({ facilityId: 1, medicineId: 1, date: 1 }, { unique: true })
consumptionHistorySchema.index({ date: -1 })

const predictionSchema = new Schema({
  facilityId: { type: objectId, ref: 'HealthcareFacility', required: true },
  medicineId: { type: objectId, ref: 'Medicine', required: true },
  currentStock: { type: Number, required: true, min: 0 },
  averageDailyConsumption: { type: Number, required: true, min: 0 },
  predictedStockoutDate: { type: Date, default: null },
  daysUntilStockout: { type: Number, default: null, min: 0 },
  riskLevel: { type: String, enum: ['critical', 'high', 'medium', 'low', 'unknown'], required: true },
  predictedDemand: { type: Number, required: true, min: 0 },
  predictionConfidence: { type: Number, required: true, min: 0, max: 1 },
  explanation: { type: String, required: true, maxlength: 1200 },
  generatedAt: { type: Date, default: Date.now, index: true },
}, { timestamps: true })
predictionSchema.index({ facilityId: 1, medicineId: 1 }, { unique: true })

const redistributionSchema = new Schema({
  recommendationId: { type: String, unique: true, default: uuid, index: true },
  sourceFacilityId: { type: objectId, ref: 'HealthcareFacility', required: true, index: true },
  destinationFacilityId: { type: objectId, ref: 'HealthcareFacility', required: true, index: true },
  medicineId: { type: objectId, ref: 'Medicine', required: true, index: true },
  sourceBatchId: { type: objectId, ref: 'Inventory', required: true },
  suggestedQuantity: { type: Number, required: true, min: 1 },
  sourceAvailableStock: { type: Number, required: true, min: 0 },
  destinationCurrentStock: { type: Number, required: true, min: 0 },
  estimatedDaysUntilStockout: { type: Number, default: null, min: 0 },
  expiryDate: { type: Date, required: true },
  transportationDistance: { type: Number, default: null, min: 0 },
  transportationHours: { type: Number, default: null, min: 0 },
  recommendationReason: { type: String, required: true, maxlength: 1200 },
  status: { type: String, enum: ['Proposed', 'Approved', 'Rejected'], default: 'Proposed', index: true },
}, { timestamps: true })
redistributionSchema.index({ status: 1, createdAt: -1 })

const procurementSchema = new Schema({
  recommendationId: { type: String, unique: true, default: uuid, index: true },
  facilityId: { type: objectId, ref: 'HealthcareFacility', required: true, index: true },
  medicineId: { type: objectId, ref: 'Medicine', required: true, index: true },
  currentStock: { type: Number, required: true, min: 0 },
  expectedDemand: { type: Number, required: true, min: 0 },
  recommendedPurchaseQuantity: { type: Number, required: true, min: 0 },
  supplierLeadTime: { type: Number, required: true, min: 1 },
  recommendationReason: { type: String, required: true, maxlength: 1200 },
  status: { type: String, enum: ['Proposed', 'Approved', 'Rejected'], default: 'Proposed', index: true },
}, { timestamps: true })
procurementSchema.index({ facilityId: 1, medicineId: 1, status: 1 })

const transferRequestSchema = new Schema({
  transferId: { type: String, unique: true, default: uuid, index: true },
  sourceFacilityId: { type: objectId, ref: 'HealthcareFacility', required: true },
  destinationFacilityId: { type: objectId, ref: 'HealthcareFacility', required: true },
  medicineId: { type: objectId, ref: 'Medicine', required: true },
  sourceBatchId: { type: objectId, ref: 'Inventory', default: null },
  destinationBatchId: { type: objectId, ref: 'Inventory', default: null },
  recommendationId: { type: String, required: true, unique: true },
  requestedQuantity: { type: Number, required: true, min: 1 },
  approvedQuantity: { type: Number, default: 0, min: 0 },
  dispatchedQuantity: { type: Number, default: 0, min: 0 },
  receivedQuantity: { type: Number, default: null, min: 0 },
  sourceBatchNumber: { type: String, default: '', trim: true, maxlength: 100 },
  dispatchReference: { type: String, default: '', trim: true, maxlength: 120 },
  dispatchNotes: { type: String, default: '', maxlength: 1200 },
  discrepancyReason: { type: String, default: '', maxlength: 1200 },
  status: { type: String, enum: ['Pending', 'Approved', 'Rejected', 'Dispatched', 'Received', 'Completed'], default: 'Pending', index: true },
  requestedAt: { type: Date, default: Date.now },
  approvedAt: { type: Date, default: null },
  rejectedAt: { type: Date, default: null },
  dispatchedAt: { type: Date, default: null },
  receivedAt: { type: Date, default: null },
  reconciledAt: { type: Date, default: null },
  completedAt: { type: Date, default: null },
  approvedBy: { type: objectId, ref: 'User', default: null },
  rejectedBy: { type: objectId, ref: 'User', default: null },
  dispatchedBy: { type: objectId, ref: 'User', default: null },
  receivedBy: { type: objectId, ref: 'User', default: null },
  completedBy: { type: objectId, ref: 'User', default: null },
  history: [{
    action: { type: String, required: true, maxlength: 40 },
    status: { type: String, required: true, maxlength: 24 },
    actorId: { type: objectId, ref: 'User', required: true },
    occurredAt: { type: Date, required: true, default: Date.now },
    notes: { type: String, default: '', maxlength: 1200 },
  }],
  notes: { type: String, default: '', maxlength: 1200 },
}, { timestamps: true })
transferRequestSchema.index({ sourceFacilityId: 1, status: 1, requestedAt: -1 })
transferRequestSchema.index({ destinationFacilityId: 1, status: 1, requestedAt: -1 })

const userSchema = new Schema({
  fullName: { type: String, required: true, trim: true, maxlength: 120 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
  passwordHash: { type: String, required: true, select: false },
  passwordResetOtpHash: { type: String, default: null, select: false },
  passwordResetOtpExpiresAt: { type: Date, default: null, select: false },
  passwordResetOtpAttempts: { type: Number, default: 0, min: 0 },
  passwordResetOtpResendAfter: { type: Date, default: null, select: false },
  passwordResetTokenHash: { type: String, default: null, select: false },
  passwordResetExpiresAt: { type: Date, default: null, select: false },
  role: { type: String, enum: ['admin', 'facilityManager'], required: true },
  facilityId: { type: objectId, ref: 'HealthcareFacility', default: null },
  passwordResetTokenHash: { type: String, default: null, select: false },
  passwordResetExpiresAt: { type: Date, default: null, select: false },
  active: { type: Boolean, default: true },
  sessionVersion: { type: Number, default: 0, min: 0 },
}, { timestamps: true })
userSchema.index({ role: 1, facilityId: 1, active: 1 })

const auditEventSchema = new Schema({
  entityType: { type: String, enum: ['inventoryBatch', 'medicine', 'transfer'], required: true, index: true },
  entityId: { type: String, required: true, maxlength: 100, index: true },
  facilityId: { type: objectId, ref: 'HealthcareFacility', default: null, index: true },
  medicineId: { type: objectId, ref: 'Medicine', default: null },
  actorId: { type: objectId, ref: 'User', required: true, index: true },
  action: { type: String, enum: ['created', 'updated', 'deleted', 'approved', 'rejected', 'dispatched', 'received', 'completed'], required: true },
  changedFields: [{ type: String, maxlength: 80 }],
  before: { type: Schema.Types.Mixed, default: null },
  after: { type: Schema.Types.Mixed, default: null },
  notes: { type: String, default: '', maxlength: 1200 },
}, { timestamps: { createdAt: 'occurredAt', updatedAt: false } })
auditEventSchema.index({ entityType: 1, entityId: 1, occurredAt: -1 })
auditEventSchema.index({ facilityId: 1, occurredAt: -1 })

const notificationSchema = new Schema({
  facilityId: { type: objectId, ref: 'HealthcareFacility', default: null, index: true },
  title: { type: String, required: true, maxlength: 160 },
  message: { type: String, required: true, maxlength: 600 },
  severity: { type: String, enum: ['critical', 'warning', 'info', 'success'], required: true },
  read: { type: Boolean, default: false },
}, { timestamps: true })
notificationSchema.index({ createdAt: -1 })

function model(name, schema) {
  return mongoose.models[name] || mongoose.model(name, schema)
}

export const HealthcareFacility = model('HealthcareFacility', facilitySchema)
export const Medicine = model('Medicine', medicineSchema)
export const Inventory = model('Inventory', inventorySchema)
export const ConsumptionHistory = model('ConsumptionHistory', consumptionHistorySchema)
export const Prediction = model('Prediction', predictionSchema)
export const RedistributionRecommendation = model('RedistributionRecommendation', redistributionSchema)
export const ProcurementRecommendation = model('ProcurementRecommendation', procurementSchema)
export const TransferRequest = model('TransferRequest', transferRequestSchema)
export const User = model('User', userSchema)
export const AuditEvent = model('AuditEvent', auditEventSchema)
export const Notification = model('Notification', notificationSchema)