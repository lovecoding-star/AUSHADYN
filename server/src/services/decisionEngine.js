function fmt(value, maximumFractionDigits = 1) {
  return Number(value).toLocaleString('en', { maximumFractionDigits })
}

export function explainPrediction({ facilityName, medicineName, forecast }) {
  if (forecast.currentStock === 0 && forecast.expiredStock > 0) {
    return `No unexpired ${medicineName} stock is available at ${facilityName}; ${fmt(forecast.expiredStock)} units are expired and excluded from the forecast. Authorised review is required.`
  }
  if (!forecast.averageDailyConsumption) {
    return `There is not enough recent consumption history for ${medicineName} at ${facilityName} to estimate a stockout date. Current unexpired stock is ${fmt(forecast.currentStock)} units.`
  }
  const trend = forecast.trendPercent === null
    ? 'No prior-period comparison is available'
    : `Recent consumption is ${fmt(Math.abs(forecast.trendPercent))}% ${forecast.trendPercent >= 0 ? 'above' : 'below'} the preceding period`
  const timing = forecast.daysUntilStockout === null
    ? 'a stockout date cannot be estimated'
    : `approximately ${fmt(forecast.daysUntilStockout)} days of stock remain`
  const confidence = forecast.historyDays < 7
    ? 'The estimate is provisional because fewer than 7 days of history are available'
    : `${forecast.historyDays} days of recorded consumption support the estimate`
  return `${facilityName} has ${fmt(forecast.currentStock)} unexpired units of ${medicineName}; at an adjusted average of ${fmt(forecast.averageDailyConsumption)} units/day, ${timing}. ${trend}. ${confidence}. Reorder point: ${fmt(forecast.reorderPoint)} units, including safety stock and supplier lead-time demand.`
}

export function explainRedistribution({ medicineName, sourceName, destinationName, quantity, sourceStock, sourceSafetyBuffer, destinationStock, daysUntilStockout, distanceKm, expiryDate }) {
  const distanceText = distanceKm === null ? 'distance data is unavailable' : `the facilities are approximately ${fmt(distanceKm)} km apart`
  const stockoutText = daysUntilStockout === null ? 'destination demand history is insufficient to date a stockout' : `the destination has approximately ${fmt(daysUntilStockout)} days of stock`
  return `${destinationName} has ${fmt(destinationStock)} unexpired ${medicineName} units and ${stockoutText}. ${sourceName} has ${fmt(sourceStock)} eligible units; a proposal for ${fmt(quantity)} units leaves the source above its ${fmt(sourceSafetyBuffer)}-unit safety-and-lead-time buffer. ${distanceText}; the selected batch expires ${new Date(expiryDate).toISOString().slice(0, 10)}. This proposal requires authorised approval.`
}

export function explainProcurement({ facilityName, medicineName, purchaseQuantity, targetStock, projectedAvailableStock, incomingRedistribution, leadTime }) {
  const redistributionText = incomingRedistribution > 0
    ? `${fmt(incomingRedistribution)} units of feasible or pending redistribution are included in projected supply`
    : 'no safe redistribution quantity is available to cover the requirement'
  return `${facilityName} needs ${fmt(purchaseQuantity)} ${medicineName} units to reach a ${fmt(targetStock)}-unit target after lead-time demand; projected available stock is ${fmt(projectedAvailableStock)} units. ${redistributionText}. Supplier lead time is ${fmt(leadTime)} days.`
}
