import { explainProcurement } from './decisionEngine.js'

export function calculateProcurement({
  facilityName,
  medicineName,
  currentStock,
  averageDailyConsumption,
  safetyStock,
  supplierLeadTime,
  incomingRedistribution = 0,
  pendingTransferQuantity = 0,
}) {
  const demand = Math.max(0, Number(averageDailyConsumption) || 0)
  const leadTime = Math.max(1, Number(supplierLeadTime) || 1)
  const leadTimeDemand = demand * leadTime
  const expectedDemand = leadTimeDemand
  const targetStock = Math.max(0, Number(safetyStock) || 0) + expectedDemand
  const incoming = Math.max(0, Number(incomingRedistribution) || 0)
    + Math.max(0, Number(pendingTransferQuantity) || 0)
  const projectedAvailableStock = Math.max(0, Number(currentStock) + incoming)
  const recommendedPurchaseQuantity = Math.max(0, Math.ceil(targetStock - projectedAvailableStock))
  const recommendationReason = explainProcurement({
    facilityName,
    medicineName,
    purchaseQuantity: recommendedPurchaseQuantity,
    targetStock,
    projectedAvailableStock,
    incomingRedistribution: incoming,
    leadTime,
  })

  return {
    currentStock: Number(currentStock),
    expectedDemand,
    supplierLeadTime: leadTime,
    targetStock,
    projectedAvailableStock,
    incomingRedistribution: incoming,
    recommendedPurchaseQuantity,
    recommendationReason,
  }
}
