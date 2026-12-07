const DAY_MS = 24 * 60 * 60 * 1000

function dayKey(value) {
  const date = new Date(value)
  return `${date.getUTCFullYear()}-${date.getUTCMonth()}-${date.getUTCDate()}`
}

function sum(rows) {
  return rows.reduce((total, row) => total + Number(row.quantityConsumed || 0), 0)
}

function distinctDays(rows) {
  return new Set(rows.map(row => dayKey(row.date))).size
}

export function analyzeConsumption(history, now = new Date()) {
  const currentStart = new Date(now.getTime() - 30 * DAY_MS)
  const priorStart = new Date(now.getTime() - 60 * DAY_MS)
  const recent = history.filter(row => new Date(row.date) > currentStart && new Date(row.date) <= now)
  const prior = history.filter(row => new Date(row.date) > priorStart && new Date(row.date) <= currentStart)
  const recentDays = Math.min(30, distinctDays(recent))
  const priorDays = Math.min(30, distinctDays(prior))
  const recentAverage = recentDays ? sum(recent) / recentDays : 0
  const priorAverage = priorDays ? sum(prior) / priorDays : 0
  const trend = priorAverage > 0 ? recentAverage / priorAverage - 1 : 0
  const trendAdjustment = Math.max(-0.25, Math.min(0.25, trend * 0.25))
  const dailyDemand = recentAverage * (1 + trendAdjustment)
  const historyDays = distinctDays(history.filter(row => new Date(row.date) <= now))
  const confidence = historyDays === 0 ? 0 : Math.min(0.98, 0.45 + historyDays / 180)

  return {
    dailyDemand,
    recentAverage,
    priorAverage,
    trendPercent: priorAverage > 0 ? trend * 100 : null,
    historyDays,
    confidence,
  }
}

export function calculateForecast({
  currentStock,
  expiredStock = 0,
  safetyStock = 0,
  supplierLeadTime = 0,
  history = [],
  now = new Date(),
}) {
  const stock = Math.max(0, Number(currentStock) || 0)
  const safety = Math.max(0, Number(safetyStock) || 0)
  const leadTime = Math.max(0, Number(supplierLeadTime) || 0)
  const consumption = analyzeConsumption(history, now)
  const demand = consumption.dailyDemand
  const daysUntilStockout = demand > 0 ? stock / demand : null
  const predictedStockoutDate = daysUntilStockout === null
    ? null
    : new Date(now.getTime() + daysUntilStockout * DAY_MS)
  let riskLevel = 'unknown'

  if (stock <= 0) riskLevel = 'critical'
  else if (consumption.historyDays >= 7 && daysUntilStockout !== null) {
    if (daysUntilStockout <= 3) riskLevel = 'critical'
    else if (daysUntilStockout <= 7) riskLevel = 'high'
    else if (daysUntilStockout <= 14) riskLevel = 'medium'
    else riskLevel = 'low'
  }

  const reorderPoint = demand * leadTime + safety
  return {
    currentStock: stock,
    expiredStock: Math.max(0, Number(expiredStock) || 0),
    averageDailyConsumption: demand,
    recentAverage: consumption.recentAverage,
    priorAverage: consumption.priorAverage,
    trendPercent: consumption.trendPercent,
    historyDays: consumption.historyDays,
    predictedStockoutDate,
    daysUntilStockout,
    riskLevel,
    reorderPoint,
    predictedDemand: demand * 14,
    predictionConfidence: consumption.confidence,
  }
}
