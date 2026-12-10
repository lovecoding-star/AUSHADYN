import 'dotenv/config'
import { createHash } from 'node:crypto'
import bcrypt from 'bcryptjs'
import mongoose from 'mongoose'
import { connectDatabase, disconnectDatabase } from '../config/db.js'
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
import { analyzeConsumption, calculateForecast } from '../services/forecasting.js'
import { analyzeExpiry } from '../services/expiryEngine.js'
import { generateRedistributionRecommendations } from '../services/redistributionEngine.js'
import { calculateProcurement } from '../services/procurementEngine.js'
import { explainPrediction } from '../services/decisionEngine.js'

const DAY_MS = 24 * 60 * 60 * 1000
const facilitySeeds = [
  { id: 1, code: 'FAC-A', name: 'North District Hospital', type: 'District Hospital', latitude: 20.00, longitude: 73.00 },
  { id: 2, code: 'FAC-B', name: 'East Community Clinic', type: 'Community Clinic', latitude: 20.12, longitude: 73.15 },
  { id: 3, code: 'FAC-C', name: 'West Medical Centre', type: 'Medical Centre', latitude: 20.25, longitude: 72.88 },
]
const medicineSeeds = [
  { id: 101, code: 'MED-X', name: 'Medicine X (Demo)', generic: 'Simulated medicine X', category: 'Demonstration', unit: 'units', safety: 15, lead: 7 },
  { id: 102, code: 'MED-Y', name: 'Medicine Y (Demo)', generic: 'Simulated medicine Y', category: 'Demonstration', unit: 'units', safety: 12, lead: 7 },
  { id: 103, code: 'MED-Z', name: 'Medicine Z (Demo)', generic: 'Simulated medicine Z', category: 'Demonstration', unit: 'units', safety: 15, lead: 7 },
  { id: 104, code: 'MED-AMOX', name: 'Amoxicillin 500 mg', generic: 'Amoxicillin', category: 'Antibiotic', unit: 'capsules', safety: 20, lead: 7 },
  { id: 105, code: 'MED-INS', name: 'Insulin Glargine', generic: 'Insulin glargine', category: 'Diabetes', unit: 'vials', safety: 25, lead: 14 },
  { id: 106, code: 'MED-SALB', name: 'Salbutamol Inhaler', generic: 'Salbutamol', category: 'Respiratory', unit: 'inhalers', safety: 12, lead: 6 },
  { id: 107, code: 'MED-PARA', name: 'Paracetamol 500 mg', generic: 'Paracetamol', category: 'Analgesic', unit: 'tablets', safety: 30, lead: 5 },
  { id: 108, code: 'MED-MET', name: 'Metformin 500 mg', generic: 'Metformin', category: 'Diabetes', unit: 'tablets', safety: 20, lead: 9 },
  { id: 109, code: 'MED-AMLO', name: 'Amlodipine 5 mg', generic: 'Amlodipine', category: 'Cardiovascular', unit: 'tablets', safety: 15, lead: 8 },
  { id: 110, code: 'MED-ORS', name: 'Oral Rehydration Salts', generic: 'Oral rehydration salts', category: 'Rehydration', unit: 'sachets', safety: 20, lead: 7 },
]
const stocks = [
  [5, 100, 20], [80, 10, 15], [20, 15, 120], [10, 130, 45], [12, 5, 8],
  [8, 60, 14], [150, 100, 12], [30, 200, 45], [45, 18, 16], [75, 50, 5],
]
const demandRates = [
  [1.25, 2, 0.8], [2, 1.2, 0.7], [1.2, 1, 2.4], [3.2, 2, 1.5], [2, 2.2, 1.8],
  [1.5, 1.4, 1.2], [5, 4, 3], [2.5, 2, 1.8], [2, 1.2, 1], [3, 2, 2.2],
]
const safetyByPair = [
  [8, 30, 8], [16, 12, 12], [12, 12, 30], [20, 30, 15], [25, 20, 20],
  [12, 10, 10], [30, 25, 20], [20, 25, 20], [15, 15, 15], [20, 15, 15],
]
const leadByPair = [
  [6, 7, 6], [7, 6, 6], [6, 7, 7], [7, 7, 6], [14, 14, 14],
  [5, 5, 6], [5, 5, 5], [10, 10, 8], [8, 8, 7], [6, 7, 7],
]

function objectId(number) {
  return new mongoose.Types.ObjectId(number.toString(16).padStart(24, '0'))
}

function stableUuid(value) {
  const hex = createHash('sha256').update(value).digest('hex').slice(0, 32).split('')
  hex[12] = '5'
  hex[16] = ((parseInt(hex[16], 16) & 3) | 8).toString(16)
  const joined = hex.join('')
  return `${joined.slice(0, 8)}-${joined.slice(8, 12)}-${joined.slice(12, 16)}-${joined.slice(16, 20)}-${joined.slice(20)}`
}

function expiryDate(now, offsetDays) {
  return new Date(now.getTime() + offsetDays * DAY_MS)
}

function safeUserConfig(email, password, label) {
  if (!email && !password) return null
  if (!email || !password || password.length < 12) {
    throw new Error(`${label} email and a password of at least 12 characters must both be configured`)
  }
  return { email: email.toLowerCase(), password }
}

async function seed() {
  if (process.env.NODE_ENV === 'production' && process.env.SEED_CONFIRM !== 'YES') {
    throw new Error('Refusing to clear production collections; set SEED_CONFIRM=YES only when a destructive reseed is intended')
  }
  await connectDatabase()
  await Promise.all([
    HealthcareFacility.deleteMany({}),
    Medicine.deleteMany({}),
    Inventory.deleteMany({}),
    ConsumptionHistory.deleteMany({}),
    Prediction.deleteMany({}),
    RedistributionRecommendation.deleteMany({}),
    ProcurementRecommendation.deleteMany({}),
    TransferRequest.deleteMany({}),
    AuditEvent.deleteMany({}),
    Notification.deleteMany({}),
  ])

  const now = new Date()
  const facilities = await HealthcareFacility.insertMany(facilitySeeds.map((row, index) => ({
    _id: objectId(row.id),
    facilityId: row.code,
    facilityName: row.name,
    facilityType: row.type,
    address: `Demonstration site ${index + 1}`,
    city: 'Demo City',
    latitude: row.latitude,
    longitude: row.longitude,
    contactInformation: {},
    status: 'active',
  })))
  const medicines = await Medicine.insertMany(medicineSeeds.map(row => ({
    _id: objectId(row.id),
    medicineId: row.code,
    medicineName: row.name,
    genericName: row.generic,
    category: row.category,
    unit: row.unit,
    manufacturer: 'Demonstration supplier',
    minimumStockLevel: 10,
    safetyStockLevel: row.safety,
    supplierLeadTime: row.lead,
  })))

  const facilityByIndex = facilities
  const medicineByIndex = medicines
  const inventoryRows = []
  const historyRows = []
  const network = []
  let inventoryObjectId = 1001

  for (let medicineIndex = 0; medicineIndex < medicineSeeds.length; medicineIndex++) {
    const medicine = medicineByIndex[medicineIndex]
    for (let facilityIndex = 0; facilityIndex < facilitySeeds.length; facilityIndex++) {
      const facility = facilityByIndex[facilityIndex]
      const totalStock = stocks[medicineIndex][facilityIndex]
      const firstBatchQuantity = Math.floor(totalStock / 2)
      const batchQuantities = [firstBatchQuantity, totalStock - firstBatchQuantity]
      const batchRows = []
      for (let batchIndex = 0; batchIndex < batchQuantities.length; batchIndex++) {
        const batchNumber = `${medicineSeeds[medicineIndex].code}-${facilitySeeds[facilityIndex].code}-${batchIndex + 1}`
        const offsetDays = 75 + ((medicineIndex * 43 + facilityIndex * 19 + batchIndex * 61) % 310)
        const batch = {
          _id: objectId(inventoryObjectId++),
          inventoryId: `INV-${medicineSeeds[medicineIndex].code}-${facilitySeeds[facilityIndex].code}-${batchIndex + 1}`,
          facilityId: facility._id,
          medicineId: medicine._id,
          batchNumber,
          quantityAvailable: batchQuantities[batchIndex],
          expiryDate: expiryDate(now, offsetDays),
          lastUpdated: now,
          storageConditions: 'Store according to product label',
          supplier: 'DemoMed Supply',
          safetyStockLevel: safetyByPair[medicineIndex][facilityIndex],
          supplierLeadTime: leadByPair[medicineIndex][facilityIndex],
        }
        inventoryRows.push(batch)
        batchRows.push(batch)
      }

      if (medicineIndex === 0 && facilityIndex === 2) {
        const expiredBatch = {
          _id: objectId(inventoryObjectId++),
          inventoryId: `INV-MED-X-FAC-C-EXPIRED`,
          facilityId: facility._id,
          medicineId: medicine._id,
          batchNumber: 'MED-X-FAC-C-EXPIRED',
          quantityAvailable: 3,
          expiryDate: expiryDate(now, -5),
          lastUpdated: now,
          storageConditions: 'Review required; expired stock is excluded',
          supplier: 'DemoMed Supply',
          safetyStockLevel: safetyByPair[medicineIndex][facilityIndex],
          supplierLeadTime: leadByPair[medicineIndex][facilityIndex],
        }
        inventoryRows.push(expiredBatch)
        batchRows.push(expiredBatch)
      }

      const historyForPair = []
      for (let offset = 89; offset >= 0; offset--) {
        const day = new Date(now)
        day.setUTCHours(12, 0, 0, 0)
        day.setUTCDate(day.getUTCDate() - offset)
        const trendFactor = offset <= 29 ? 1.1 : 0.95
        const wave = 1 + 0.12 * Math.sin((offset + medicineIndex * 3 + facilityIndex * 7) * Math.PI / 15)
        const quantityConsumed = Number((demandRates[medicineIndex][facilityIndex] * trendFactor * wave).toFixed(2))
        const record = {
          facilityId: facility._id,
          medicineId: medicine._id,
          date: day,
          quantityConsumed,
          consumptionPeriod: 'daily',
        }
        historyRows.push(record)
        historyForPair.push(record)
      }

      const dailyDemand = analyzeConsumption(historyForPair, now).dailyDemand
      const safetyStock = safetyByPair[medicineIndex][facilityIndex]
      const supplierLeadTime = leadByPair[medicineIndex][facilityIndex]
      const unexpiredBatches = batchRows.filter(batch => batch.expiryDate > now)
      const expiredStock = batchRows.filter(batch => batch.expiryDate <= now)
        .reduce((total, batch) => total + batch.quantityAvailable, 0)
      network.push({
        facilityId: facility._id,
        medicineId: medicine._id,
        facility,
        medicine,
        facilityName: facility.facilityName,
        medicineName: medicine.medicineName,
        batches: batchRows,
        unexpiredBatches,
        history: historyForPair,
        dailyDemand,
        historyDays: historyForPair.length,
        currentStock: unexpiredBatches.reduce((total, batch) => total + batch.quantityAvailable, 0),
        expiredStock,
        safetyStock,
        supplierLeadTime,
      })
    }
  }

  await Inventory.insertMany(inventoryRows, { ordered: true })
  await ConsumptionHistory.insertMany(historyRows, { ordered: true })

  const predicted = network.map(row => {
    const forecast = calculateForecast({
      currentStock: row.currentStock,
      expiredStock: row.expiredStock,
      safetyStock: row.safetyStock,
      supplierLeadTime: row.supplierLeadTime,
      history: row.history,
      now,
    })
    return {
      facilityId: row.facilityId,
      medicineId: row.medicineId,
      currentStock: forecast.currentStock,
      averageDailyConsumption: forecast.averageDailyConsumption,
      predictedStockoutDate: forecast.predictedStockoutDate,
      daysUntilStockout: forecast.daysUntilStockout,
      riskLevel: forecast.riskLevel,
      predictedDemand: forecast.predictedDemand,
      predictionConfidence: forecast.predictionConfidence,
      explanation: explainPrediction({
        facilityName: row.facilityName,
        medicineName: row.medicineName,
        forecast,
      }),
      generatedAt: now,
    }
  })
  await Prediction.insertMany(predicted, { ordered: true })

  const proposedRedistributions = generateRedistributionRecommendations(network, { now })
    .map(row => ({
      ...row,
      recommendationId: stableUuid(`${row.sourceFacilityId}-${row.destinationFacilityId}-${row.medicineId}`),
    }))
  if (proposedRedistributions.length) {
    await RedistributionRecommendation.insertMany(proposedRedistributions, { ordered: true })
  }

  const procurementRows = []
  for (const row of network) {
    if (!row.dailyDemand || row.historyDays < 7) continue
    const incomingRedistribution = proposedRedistributions
      .filter(item => String(item.destinationFacilityId) === String(row.facilityId)
        && String(item.medicineId) === String(row.medicineId))
      .reduce((total, item) => total + item.suggestedQuantity, 0)
    const result = calculateProcurement({
      facilityName: row.facilityName,
      medicineName: row.medicineName,
      currentStock: row.currentStock,
      averageDailyConsumption: row.dailyDemand,
      safetyStock: row.safetyStock,
      supplierLeadTime: row.supplierLeadTime,
      incomingRedistribution,
    })
    if (result.recommendedPurchaseQuantity > 0) {
      procurementRows.push({
        recommendationId: stableUuid(`procurement-${row.facilityId}-${row.medicineId}`),
        facilityId: row.facilityId,
        medicineId: row.medicineId,
        currentStock: row.currentStock,
        expectedDemand: result.expectedDemand,
        recommendedPurchaseQuantity: result.recommendedPurchaseQuantity,
        supplierLeadTime: row.supplierLeadTime,
        recommendationReason: result.recommendationReason,
        status: 'Proposed',
        createdAt: now,
      })
    }
  }
  if (procurementRows.length) await ProcurementRecommendation.insertMany(procurementRows, { ordered: true })

  const expiryRows = analyzeExpiry(
    inventoryRows,
    new Map(network.map(row => [`${String(row.facilityId)}:${String(row.medicineId)}`, row.dailyDemand])),
    now,
  )
  const notifications = []
  for (const prediction of predicted.filter(row => row.riskLevel === 'critical' || row.riskLevel === 'high').slice(0, 4)) {
    const facility = facilityByIndex.find(row => String(row._id) === String(prediction.facilityId))
    const medicine = medicineByIndex.find(row => String(row._id) === String(prediction.medicineId))
    notifications.push({
      facilityId: prediction.facilityId,
      title: `${prediction.riskLevel === 'critical' ? 'Critical' : 'High'} stockout risk`,
      message: `${facility.facilityName} has approximately ${prediction.daysUntilStockout.toFixed(1)} days of ${medicine.medicineName} stock at recent consumption.`,
      severity: prediction.riskLevel === 'critical' ? 'critical' : 'warning',
    })
  }
  const expiring = expiryRows.find(row => row.daysRemaining >= 0 && row.daysRemaining <= 30)
  if (expiring) {
    const facility = facilityByIndex.find(row => String(row._id) === String(expiring.facilityId))
    const medicine = medicineByIndex.find(row => String(row._id) === String(expiring.medicineId))
    notifications.push({
      facilityId: expiring.facilityId,
      title: 'Expiry warning',
      message: `Batch ${expiring.batchNumber} of ${medicine.medicineName} at ${facility.facilityName} expires in ${expiring.daysRemaining} days.`,
      severity: 'warning',
    })
  }
  if (proposedRedistributions.length) {
    notifications.push({
      title: 'Redistribution proposal available',
      message: `${proposedRedistributions.length} calculated transfer proposal(s) are available for authorised review.`,
      severity: 'info',
    })
  }
  if (notifications.length) await Notification.insertMany(notifications)

  const adminConfig = safeUserConfig(process.env.ADMIN_EMAIL, process.env.ADMIN_PASSWORD, 'ADMIN')
  const managerConfig = safeUserConfig(
    process.env.FACILITY_MANAGER_EMAIL,
    process.env.FACILITY_MANAGER_PASSWORD,
    'FACILITY_MANAGER',
  )
  const users = []

 if (adminConfig && !(await User.exists({ email: adminConfig.email }))) {
   users.push({
    fullName: process.env.ADMIN_NAME || 'Network Administrator',
    email: adminConfig.email,
    passwordHash: await bcrypt.hash(adminConfig.password, 12),
    role: 'admin',
    active: true,
   })
  }
  if (managerConfig) {
    const facilityCode = process.env.FACILITY_MANAGER_FACILITY || 'FAC-A'
    const facility = facilitySeeds.find(row => row.code === facilityCode)
    if (!facility) throw new Error('FACILITY_MANAGER_FACILITY must be FAC-A, FAC-B, or FAC-C')
    users.push({
      fullName: process.env.FACILITY_MANAGER_NAME || 'Facility Manager',
      email: managerConfig.email,
      passwordHash: await bcrypt.hash(managerConfig.password, 12),
      role: 'facilityManager',
      facilityId: facilities[facilitySeeds.indexOf(facility)]._id,
      active: true,
    })
  }
  if (users.length) await User.insertMany(users)

  console.log(`Seeded ${facilities.length} facilities, ${medicines.length} medicines, ${inventoryRows.length} batches, ${historyRows.length} consumption records, ${proposedRedistributions.length} redistribution proposals, and ${procurementRows.length} procurement proposals.`)
  console.log(users.length ? `Created ${users.length} user account(s).` : 'No login accounts created; configure ADMIN_EMAIL and ADMIN_PASSWORD, then reseed.')
}

seed()
  .catch(error => {
    console.error(`Database seed failed: ${error.message}`)
    process.exitCode = 1
  })
  .finally(async () => {
    await disconnectDatabase()
  })
