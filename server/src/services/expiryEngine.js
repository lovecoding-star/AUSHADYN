const DAY_MS = 24 * 60 * 60 * 1000

export function analyzeExpiry(batches, demandByPair, now = new Date()) {
  return batches.map(batch => {
    const remaining = Math.floor((new Date(batch.expiryDate).getTime() - now.getTime()) / DAY_MS)
    const key = `${String(batch.facilityId)}:${String(batch.medicineId)}`
    const dailyDemand = Math.max(0, Number(demandByPair.get(key) || 0))
    const riskLevel = remaining < 0
      ? 'Expired'
      : remaining <= 7
        ? 'Expiring 7 days'
        : remaining <= 30
          ? 'Expiring 30 days'
          : remaining <= 60
            ? 'Expiring 60 days'
            : 'Long-term'
    const estimatedConsumption = dailyDemand * Math.max(0, remaining)
    const quantityAtExpiryRisk = remaining < 0
      ? Number(batch.quantityAvailable)
      : Math.max(0, Number(batch.quantityAvailable) - estimatedConsumption)

    return {
      ...batch,
      daysRemaining: remaining,
      riskLevel,
      estimatedConsumption: Math.min(Number(batch.quantityAvailable), estimatedConsumption),
      quantityAtExpiryRisk,
      fefoPriority: remaining < 0 ? 0 : remaining,
    }
  }).sort((a, b) => a.fefoPriority - b.fefoPriority)
}
