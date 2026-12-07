import assert from 'node:assert/strict'
import test from 'node:test'
import { analyzeExpiry } from '../src/services/expiryEngine.js'
import { calculateForecast } from '../src/services/forecasting.js'
import { generateRedistributionRecommendations } from '../src/services/redistributionEngine.js'
import { calculateProcurement } from '../src/services/procurementEngine.js'

const now = new Date('2026-04-15T12:00:00.000Z')

function historyFor(dailyQuantity, days = 90) {
  return Array.from({ length: days }, (_, index) => {
    const date = new Date(now)
    date.setUTCDate(date.getUTCDate() - (days - index - 1))
    return { date, quantityConsumed: dailyQuantity }
  })
}

function facilityRow({
  id,
  stock,
  demand,
  safetyStock,
  leadTime,
  batchQuantity = stock,
  expiryOffset = 100,
}) {
  const facilityId = id
  const medicineId = 'medicine-x'
  return {
    facilityId,
    medicineId,
    facility: { _id: facilityId, facilityName: id, latitude: 20, longitude: 73 },
    facilityName: id,
    medicineName: 'Medicine X (Demo)',
    currentStock: stock,
    expiredStock: 0,
    dailyDemand: demand,
    history: historyFor(demand),
    safetyStock,
    supplierLeadTime: leadTime,
    batches: [{
      _id: `${id}-batch`,
      facilityId,
      medicineId,
      batchNumber: `${id}-batch`,
      quantityAvailable: batchQuantity,
      expiryDate: new Date(now.getTime() + expiryOffset * 24 * 60 * 60 * 1000),
    }],
  }
}

test('forecasts distinguish stockout thresholds and insufficient consumption history', () => {
  const history = historyFor(1)
  const forecastFor = currentStock => calculateForecast({
    currentStock,
    safetyStock: 10,
    supplierLeadTime: 7,
    history,
    now,
  })

  assert.equal(forecastFor(3).riskLevel, 'critical')
  assert.equal(forecastFor(7).riskLevel, 'high')
  assert.equal(forecastFor(14).riskLevel, 'medium')
  assert.equal(calculateForecast({ currentStock: 50, history: historyFor(1, 6), now }).riskLevel, 'unknown')
  assert.equal(calculateForecast({ currentStock: 0, history: [], now }).riskLevel, 'critical')
})

test('expiry engine marks expired stock and does not treat it as usable', () => {
  const rows = analyzeExpiry([
    {
      _id: 'expired',
      facilityId: 'facility-a',
      medicineId: 'medicine-x',
      quantityAvailable: 4,
      expiryDate: new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000),
    },
    {
      _id: 'upcoming',
      facilityId: 'facility-a',
      medicineId: 'medicine-x',
      quantityAvailable: 10,
      expiryDate: new Date(now.getTime() + 10 * 24 * 60 * 60 * 1000),
    },
  ], new Map([['facility-a:medicine-x', 0.5]]), now)

  assert.equal(rows[0].riskLevel, 'Expired')
  assert.equal(rows[0].quantityAtExpiryRisk, 4)
  assert.equal(rows[1].quantityAtExpiryRisk, 5)
})

test('redistribution proposes the Medicine X shortage quantity while preserving source buffer', () => {
  const destination = facilityRow({
    id: 'destination',
    stock: 5,
    demand: 1.25,
    safetyStock: 8,
    leadTime: 6,
  })
  const source = facilityRow({
    id: 'source',
    stock: 100,
    demand: 2,
    safetyStock: 30,
    leadTime: 7,
    batchQuantity: 50,
  })

  const [proposal] = generateRedistributionRecommendations([destination, source], { now })

  assert.ok(proposal)
  assert.equal(proposal.suggestedQuantity, 11)
  assert.ok(source.currentStock - proposal.suggestedQuantity >= source.safetyStock + source.dailyDemand * source.supplierLeadTime)
})

test('redistribution excludes expired source batches and procurement accounts for feasible incoming stock', () => {
  const destination = facilityRow({
    id: 'destination',
    stock: 5,
    demand: 1.25,
    safetyStock: 8,
    leadTime: 6,
  })
  const expiredSource = facilityRow({
    id: 'expired-source',
    stock: 100,
    demand: 2,
    safetyStock: 30,
    leadTime: 7,
    expiryOffset: -1,
  })

  assert.equal(generateRedistributionRecommendations([destination, expiredSource], { now }).length, 0)

  const procurement = calculateProcurement({
    facilityName: 'Destination',
    medicineName: 'Medicine X',
    currentStock: 5,
    averageDailyConsumption: 1,
    safetyStock: 8,
    supplierLeadTime: 6,
    incomingRedistribution: 9,
  })
  assert.equal(procurement.recommendedPurchaseQuantity, 0)
})
