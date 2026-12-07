import { calculateForecast } from './forecasting.js'
import { explainRedistribution } from './decisionEngine.js'

const DAY_MS = 24 * 60 * 60 * 1000
const RISK_ORDER = { critical: 0, high: 1, medium: 2, low: 3, unknown: 4 }

function validCoordinate(value, minimum, maximum) {
  return Number.isFinite(Number(value)) && Number(value) >= minimum && Number(value) <= maximum
}

export function distanceInKm(source, destination) {
  if (!source || !destination
    || !validCoordinate(source.latitude, -90, 90)
    || !validCoordinate(source.longitude, -180, 180)
    || !validCoordinate(destination.latitude, -90, 90)
    || !validCoordinate(destination.longitude, -180, 180)) return null
  const radians = value => value * Math.PI / 180
  const lat1 = radians(Number(source.latitude))
  const lat2 = radians(Number(destination.latitude))
  const deltaLat = radians(Number(destination.latitude) - Number(source.latitude))
  const deltaLon = radians(Number(destination.longitude) - Number(source.longitude))
  const a = Math.sin(deltaLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLon / 2) ** 2
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

export function generateRedistributionRecommendations(network, { now = new Date(), maxRiskDays = 14, maxTransitSpeedKmh = 45 } = {}) {
  const recommendations = []
  const remainingSurplus = new Map()
  const remainingBatchStock = new Map()
  const byMedicine = new Map()
  for (const row of network) {
    const key = String(row.medicineId)
    if (!byMedicine.has(key)) byMedicine.set(key, [])
    byMedicine.get(key).push(row)
    const sourceKey = `${key}:${String(row.facilityId)}`
    const protection = row.safetyStock + row.dailyDemand * row.supplierLeadTime
    remainingSurplus.set(sourceKey, Math.max(0, Math.floor(row.currentStock - protection)))
    for (const batch of row.batches) remainingBatchStock.set(String(batch._id), Number(batch.quantityAvailable))
  }

  for (const [medicineId, facilities] of byMedicine) {
    const destinations = facilities
      .map(row => ({
        row,
        forecast: calculateForecast({
          currentStock: row.currentStock,
          expiredStock: row.expiredStock,
          safetyStock: row.safetyStock,
          supplierLeadTime: row.supplierLeadTime,
          history: row.history,
          now,
        }),
      }))
      .filter(({ row, forecast }) => row.dailyDemand > 0
        && forecast.historyDays >= 7
        && forecast.currentStock < forecast.reorderPoint
        && forecast.daysUntilStockout !== null
        && forecast.daysUntilStockout <= maxRiskDays)
      .sort((a, b) => (RISK_ORDER[a.forecast.riskLevel] ?? 4) - (RISK_ORDER[b.forecast.riskLevel] ?? 4)
        || a.forecast.daysUntilStockout - b.forecast.daysUntilStockout)

    for (const destination of destinations) {
      const need = Math.ceil(destination.forecast.reorderPoint - destination.forecast.currentStock)
      if (need <= 0) continue
      const sources = facilities
        .filter(row => String(row.facilityId) !== String(destination.row.facilityId))
        .map(row => {
          const eligibleBatches = row.batches
            .filter(batch => Number(batch.quantityAvailable) > 0 && new Date(batch.expiryDate) > now)
            .sort((a, b) => new Date(a.expiryDate) - new Date(b.expiryDate))
          const distanceKm = distanceInKm(row.facility, destination.row.facility)
          const transportHours = distanceKm === null ? null : Math.max(1, distanceKm / maxTransitSpeedKmh)
          const transitDays = transportHours === null ? 1 : transportHours / 24
          const protectedStock = row.safetyStock + row.dailyDemand * row.supplierLeadTime
          const sourceKey = `${medicineId}:${String(row.facilityId)}`
          const surplus = remainingSurplus.get(sourceKey) || 0
          const batch = eligibleBatches.find(item => {
            const remainingDays = (new Date(item.expiryDate).getTime() - now.getTime()) / DAY_MS
            const maximumUseful = Math.floor(destination.row.dailyDemand * Math.max(0, remainingDays - transitDays))
            const batchStock = remainingBatchStock.get(String(item._id)) || 0
            return remainingDays > transitDays && Math.min(need, surplus, batchStock, maximumUseful) > 0
          })
          if (!batch || surplus <= 0) return null
          const remainingDays = (new Date(batch.expiryDate).getTime() - now.getTime()) / DAY_MS
          const usefulBeforeExpiry = Math.floor(destination.row.dailyDemand * Math.max(0, remainingDays - transitDays))
          const batchStock = remainingBatchStock.get(String(batch._id)) || 0
          const quantity = Math.min(need, surplus, batchStock, usefulBeforeExpiry)
          if (quantity <= 0) return null
          return { row, batch, surplus, quantity, distanceKm, transportHours, protectedStock, sourceKey }
        })
        .filter(Boolean)
        .sort((a, b) => (a.distanceKm ?? Number.MAX_SAFE_INTEGER) - (b.distanceKm ?? Number.MAX_SAFE_INTEGER)
          || b.quantity - a.quantity)

      const source = sources[0]
      if (!source) continue
      remainingSurplus.set(source.sourceKey, source.surplus - source.quantity)
      remainingBatchStock.set(String(source.batch._id), (remainingBatchStock.get(String(source.batch._id)) || 0) - source.quantity)
      const reason = explainRedistribution({
        medicineName: destination.row.medicineName,
        sourceName: source.row.facility.facilityName,
        destinationName: destination.row.facility.facilityName,
        quantity: source.quantity,
        sourceStock: source.row.currentStock,
        sourceSafetyBuffer: source.protectedStock,
        destinationStock: destination.row.currentStock,
        daysUntilStockout: destination.forecast.daysUntilStockout,
        distanceKm: source.distanceKm,
        expiryDate: source.batch.expiryDate,
      })
      recommendations.push({
        recommendationId: undefined,
        sourceFacilityId: source.row.facilityId,
        destinationFacilityId: destination.row.facilityId,
        medicineId,
        sourceBatchId: source.batch._id,
        suggestedQuantity: source.quantity,
        sourceAvailableStock: source.row.currentStock,
        destinationCurrentStock: destination.row.currentStock,
        estimatedDaysUntilStockout: destination.forecast.daysUntilStockout,
        expiryDate: source.batch.expiryDate,
        transportationDistance: source.distanceKm,
        transportationHours: source.transportHours,
        recommendationReason: reason,
        status: 'Proposed',
      })
    }
  }
  return recommendations
}
