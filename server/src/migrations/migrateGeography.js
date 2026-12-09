import 'dotenv/config'
import mongoose from 'mongoose'
import { connectDatabase, disconnectDatabase } from '../config/db.js'
import {
  AuditEvent,
  ConsumptionHistory,
  District,
  HealthcareFacility,
  Inventory,
  Medicine,
  Notification,
  Prediction,
  ProcurementRecommendation,
  RedistributionRecommendation,
  State,
  TransferRequest,
  User,
} from '../models/index.js'
import {
  INDIA_DISTRICT_CATALOG,
  INDIA_STATE_CATALOG,
  LEGACY_SEED_FACILITIES,
  LEGACY_SEED_STATE,
  indiaStateForName,
  legacySeedFacilityFilter,
  legacySeedFacilityUpdate,
  normalizeFacilitySnapshot,
} from './geography.js'

const models = {
  HealthcareFacility,
  State,
  District,
  Medicine,
  Inventory,
  ConsumptionHistory,
  Prediction,
  RedistributionRecommendation,
  ProcurementRecommendation,
  TransferRequest,
  User,
  AuditEvent,
  Notification,
}

const dryRun = process.argv.includes('--dry-run')

async function captureSnapshot() {
  const counts = {}
  for (const [name, model] of Object.entries(models)) {
    counts[name] = await model.countDocuments()
  }

  const facilities = await HealthcareFacility.find({}).sort({ _id: 1 }).lean()
  return {
    counts,
    facilities: facilities.map(normalizeFacilitySnapshot),
  }
}

function facilityById(facilities, id) {
  return facilities.find(row => String(row._id) === id)
}

function assertNoUnexpectedChanges(before, after, updatedIds, expectedCounts) {
  for (const [name, count] of Object.entries(before.counts)) {
    const expectedCount = expectedCounts[name] === undefined ? count : expectedCounts[name]
    if (after.counts[name] !== expectedCount) {
      throw new Error(`Migration changed ${name} count from ${count} to ${after.counts[name]}`)
    }
  }

  const updated = new Set(updatedIds)
  for (const facility of before.facilities) {
    if (updated.has(String(facility._id))) continue
    const current = facilityById(after.facilities, String(facility._id))
    if (!current || JSON.stringify(current) !== JSON.stringify(facility)) {
      throw new Error(`Migration unexpectedly changed facility ${facility._id}`)
    }
  }
}

async function migrate() {
  await connectDatabase()

  const before = await captureSnapshot()
  const updatedIds = []
  const conflicts = []
  const legacyFacilityIds = new Set(LEGACY_SEED_FACILITIES.map(seed => seed.id))
  const facilityRows = await HealthcareFacility.find({})
    .select('_id facilityId state stateId')
    .lean()
  const stateCodes = INDIA_STATE_CATALOG.map(state => state.code)
  const existingStateCount = await State.countDocuments({ code: { $in: stateCodes } })
  const expectedStateCount = before.counts.State + stateCodes.length - existingStateCount

  for (const seed of LEGACY_SEED_FACILITIES) {
    const facility = facilityRows.find(row => String(row._id) === seed.id)
    if (!facility) continue
    const snapshot = facilityById(before.facilities, seed.id)
    if (facility.facilityId !== seed.facilityId) {
      conflicts.push(`Facility ${seed.id} exists but facilityId is not ${seed.facilityId}`)
      continue
    }
    if (snapshot?.recordStatus && !['unverified', 'simulated'].includes(snapshot.recordStatus)) {
      conflicts.push(`Facility ${seed.facilityId} already has recordStatus ${snapshot.recordStatus}`)
    }
    if (snapshot?.dataProvenance?.sourceType && snapshot.dataProvenance.sourceType !== 'legacy_seed') {
      conflicts.push(`Facility ${seed.facilityId} already has provenance ${snapshot.dataProvenance.sourceType}`)
    }
    if (facility.state && indiaStateForName(facility.state)?.code !== LEGACY_SEED_STATE.code) {
      conflicts.push(`Facility ${seed.facilityId} already has state ${facility.state}`)
    }
    if (facility.stateId) {
      const currentState = await State.findById(facility.stateId).select('code').lean()
      if (!currentState || currentState.code !== LEGACY_SEED_STATE.code) {
        conflicts.push(`Facility ${seed.facilityId} is already linked to a different state`)
      }
    }
  }

  if (conflicts.length) {
    throw new Error(`Migration conflicts detected: ${conflicts.join('; ')}`)
  }

  if (!dryRun) {
    await State.init()
    await State.bulkWrite(stateCodes.map(code => {
      const state = INDIA_STATE_CATALOG.find(row => row.code === code)
      return {
        updateOne: {
          filter: { code: state.code },
          update: {
            $setOnInsert: {
              name: state.name,
              normalizedName: state.name.toLocaleLowerCase('en-IN'),
              countryCode: 'IN',
              active: true,
            },
          },
          upsert: true,
        },
      }
    }))
  }

  const stateRows = stateCodes.length
    ? await State.find({ code: { $in: stateCodes } }).select('_id code name').lean()
    : []
  const statesByCode = new Map(stateRows.map(state => [state.code, state]))
  const legacyFacilityUpdates = new Map()
  let districtsAdded = 0

  if (!dryRun) {
    await District.init()
    const stateIds = [...statesByCode.values()].map(state => state._id)
    const existingDistricts = stateIds.length
      ? await District.find({ stateId: { $in: stateIds } }).select('stateId code normalizedName').lean()
      : []
    const existingByCode = new Map(existingDistricts.map(district => [
      `${String(district.stateId)}:${district.code}`,
      district,
    ]))
    const districtOperations = []

    for (const district of INDIA_DISTRICT_CATALOG) {
      const state = statesByCode.get(district.stateCode)
      if (!state) throw new Error(`State ${district.stateCode} is missing for district ${district.name}`)
      const existing = existingByCode.get(`${String(state._id)}:${district.code}`)
      if (existing && existing.normalizedName !== district.normalizedName) {
        conflicts.push(`District code ${district.code} in ${state.name} is already assigned to ${existing.normalizedName}`)
        continue
      }
      districtOperations.push({
        updateOne: {
          filter: { stateId: state._id, normalizedName: district.normalizedName },
          update: {
            $setOnInsert: {
              stateId: state._id,
              code: district.code,
              name: district.name,
              normalizedName: district.normalizedName,
              active: true,
              source: {
                sourceType: 'open_dataset',
                sourceName: 'KTBsomen Indian state and district dataset',
                sourceUrl: 'https://github.com/KTBsomen/Indian-state-district-json/blob/eca3f1febe35c7c5fc4c3c9bc78e3438529e4c80/india-states-districts-latest.json',
                externalId: `${district.stateCode}:${district.code}`,
                datasetVersion: 'eca3f1febe35c7c5fc4c3c9bc78e3438529e4c80',
                importedAt: new Date(),
                importedBy: null,
                verified: false,
              },
            },
          },
          upsert: true,
        },
      })
    }

    if (conflicts.length) {
      throw new Error(`Migration conflicts detected: ${conflicts.join('; ')}`)
    }
    if (districtOperations.length) {
      const result = await District.bulkWrite(districtOperations, { ordered: true })
      districtsAdded = result.upsertedCount
    }
  }

  for (const seed of LEGACY_SEED_FACILITIES) {
    const facility = facilityRows.find(row => String(row._id) === seed.id)
    if (!facility) continue
    if (facility.facilityId !== seed.facilityId) {
      conflicts.push(`Facility ${seed.id} exists but facilityId is not ${seed.facilityId}`)
      continue
    }

    const snapshot = facilityById(before.facilities, seed.id)
    if (snapshot?.recordStatus && snapshot.recordStatus !== 'unverified' && snapshot.recordStatus !== 'simulated') {
      conflicts.push(`Facility ${seed.facilityId} already has recordStatus ${snapshot.recordStatus}`)
      continue
    }
    if (snapshot?.dataProvenance?.sourceType && snapshot.dataProvenance.sourceType !== 'legacy_seed') {
      conflicts.push(`Facility ${seed.facilityId} already has provenance ${snapshot.dataProvenance.sourceType}`)
      continue
    }

    const state = statesByCode.get(LEGACY_SEED_STATE.code) || (dryRun ? { _id: null } : null)
    if (!state) continue
    if (facility.state && indiaStateForName(facility.state)?.code !== state.code) {
      conflicts.push(`Facility ${seed.facilityId} already has state ${facility.state}`)
      continue
    }
    if (facility.stateId && String(facility.stateId) !== String(state._id)) {
      conflicts.push(`Facility ${seed.facilityId} is already linked to a different state`)
      continue
    }

    const update = legacySeedFacilityUpdate(snapshot, state._id)
    const needsUpdate = !facility.state
      || !facility.stateId
      || snapshot.locationAccuracy !== 'exact'
      || snapshot.dataProvenance?.sourceType !== 'legacy_seed'
      || snapshot.recordStatus !== 'simulated'
      || JSON.stringify(snapshot.location) !== JSON.stringify(update.$set.location)
    if (needsUpdate) {
      updatedIds.push(seed.id)
      legacyFacilityUpdates.set(seed.id, { seed, update })
    }
  }

  for (const facility of facilityRows) {
    if (legacyFacilityIds.has(String(facility._id))) continue
    const catalogState = indiaStateForName(facility.state)
    if (!catalogState || !facility.stateId) continue
    const state = statesByCode.get(catalogState.code)
    if (state && String(facility.stateId) !== String(state._id)) {
      conflicts.push(`Facility ${facility.facilityId || facility._id} is linked to a different state than ${catalogState.name}`)
    }
  }

  if (conflicts.length) {
    throw new Error(`Migration conflicts detected: ${conflicts.join('; ')}`)
  }

  if (!dryRun) {
    for (const facility of facilityRows) {
      if (legacyFacilityIds.has(String(facility._id)) || facility.stateId) continue
      const catalogState = indiaStateForName(facility.state)
      const state = catalogState ? statesByCode.get(catalogState.code) : null
      if (!state) continue
      await HealthcareFacility.updateOne(
        { _id: facility._id, stateId: null },
        { $set: { stateId: state._id } },
        { timestamps: false },
      )
      updatedIds.push(String(facility._id))
    }
    for (const { seed, update } of legacyFacilityUpdates.values()) {
      await HealthcareFacility.updateOne(legacySeedFacilityFilter(seed), update, { timestamps: false })
    }
    await HealthcareFacility.init()
  }

  const after = await captureSnapshot()
  assertNoUnexpectedChanges(before, after, updatedIds, {
    State: dryRun ? before.counts.State : expectedStateCount,
    District: before.counts.District + districtsAdded,
  })

  return {
    beforeCounts: before.counts,
    afterCounts: after.counts,
    facilitiesCaptured: before.facilities.length,
    facilitiesLinkedToState: updatedIds,
    statesLoaded: stateCodes.map(code => INDIA_STATE_CATALOG.find(state => state.code === code)?.name),
    districtsInCatalog: INDIA_DISTRICT_CATALOG.length,
    districtsAdded,
    indexesInitialized: dryRun ? [] : ['State', 'District', 'HealthcareFacility'],
    dryRun,
    verified: true,
  }
}

try {
  const result = await migrate()
  console.log(JSON.stringify(result, null, 2))
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
} finally {
  if (mongoose.connection.readyState) await disconnectDatabase()
}
