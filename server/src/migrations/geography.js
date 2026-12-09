import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import mongoose from 'mongoose'

export const INDIA_STATE_CATALOG = [
  { code: 'AN', name: 'Andaman and Nicobar Islands' },
  { code: 'AP', name: 'Andhra Pradesh' },
  { code: 'AR', name: 'Arunachal Pradesh' },
  { code: 'AS', name: 'Assam' },
  { code: 'BR', name: 'Bihar' },
  { code: 'CH', name: 'Chandigarh' },
  { code: 'CT', name: 'Chhattisgarh' },
  { code: 'DN', name: 'Dadra and Nagar Haveli and Daman and Diu' },
  { code: 'DL', name: 'Delhi' },
  { code: 'GA', name: 'Goa' },
  { code: 'GJ', name: 'Gujarat' },
  { code: 'HR', name: 'Haryana' },
  { code: 'HP', name: 'Himachal Pradesh' },
  { code: 'JK', name: 'Jammu and Kashmir' },
  { code: 'JH', name: 'Jharkhand' },
  { code: 'KA', name: 'Karnataka' },
  { code: 'KL', name: 'Kerala' },
  { code: 'LA', name: 'Ladakh' },
  { code: 'LD', name: 'Lakshadweep' },
  { code: 'MP', name: 'Madhya Pradesh' },
  { code: 'MH', name: 'Maharashtra' },
  { code: 'MN', name: 'Manipur' },
  { code: 'ML', name: 'Meghalaya' },
  { code: 'MZ', name: 'Mizoram' },
  { code: 'NL', name: 'Nagaland' },
  { code: 'OD', name: 'Odisha' },
  { code: 'PY', name: 'Puducherry' },
  { code: 'PB', name: 'Punjab' },
  { code: 'RJ', name: 'Rajasthan' },
  { code: 'SK', name: 'Sikkim' },
  { code: 'TN', name: 'Tamil Nadu' },
  { code: 'TG', name: 'Telangana' },
  { code: 'TR', name: 'Tripura' },
  { code: 'UP', name: 'Uttar Pradesh' },
  { code: 'UT', name: 'Uttarakhand' },
  { code: 'WB', name: 'West Bengal' },
]

const stateAliases = new Map([
  ['andaman nicobar islands', 'AN'],
  ['dadra nagar haveli', 'DN'],
  ['daman diu', 'DN'],
  ['orissa', 'OD'],
  ['pondicherry', 'PY'],
  ['uttaranchal', 'UT'],
  ['jammu kashmir', 'JK'],
  ['nct of delhi', 'DL'],
  ['national capital territory of delhi', 'DL'],
])

function normalizeLocationName(value) {
  return String(value || '').trim().toLocaleLowerCase('en-IN').replace(/\s+/g, ' ')
}

const stateCodesByName = new Map(INDIA_STATE_CATALOG.map(state => [
  normalizeLocationName(state.name),
  state.code,
]))

export function indiaStateForName(name) {
  const normalizedName = normalizeLocationName(name)
  const code = stateCodesByName.get(normalizedName) || stateAliases.get(normalizedName)
  return INDIA_STATE_CATALOG.find(state => state.code === code) || null
}

function districtCodeForName(name) {
  const slug = normalizeLocationName(name)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toUpperCase()
  if (!slug) throw new Error('District name cannot produce an identifier')
  if (slug.length <= 30) return slug
  const suffix = createHash('sha256').update(slug).digest('hex').slice(0, 8).toUpperCase()
  return `${slug.slice(0, 21)}_${suffix}`
}

const sourceDistrictData = JSON.parse(readFileSync(
  new URL('./data/india-states-districts-latest.json', import.meta.url),
  'utf8',
))

export const INDIA_DISTRICT_CATALOG = sourceDistrictData.flatMap(({ state: stateName, districts }) => {
  const state = indiaStateForName(stateName)
  if (!state) throw new Error(`Unknown state in India district dataset: ${stateName}`)
  return districts.map(name => ({
    stateCode: state.code,
    code: districtCodeForName(name),
    name,
    normalizedName: normalizeLocationName(name),
  }))
})

export const LEGACY_SEED_FACILITIES = [
  { id: '000000000000000000000001', facilityId: 'FAC-A' },
  { id: '000000000000000000000002', facilityId: 'FAC-B' },
  { id: '000000000000000000000003', facilityId: 'FAC-C' },
]
export const LEGACY_SEED_STATE = INDIA_STATE_CATALOG.find(state => state.code === 'MH')

export function legacySeedFacilityFilter(seed) {
  return {
    _id: new mongoose.Types.ObjectId(seed.id),
    facilityId: seed.facilityId,
  }
}

export function isValidCoordinatePair(longitude, latitude) {
  return Number.isFinite(longitude)
    && Number.isFinite(latitude)
    && longitude >= -180
    && longitude <= 180
    && latitude >= -90
    && latitude <= 90
}

export function legacySeedFacilityUpdate(facility, stateId) {
  if (!isValidCoordinatePair(facility.longitude, facility.latitude)) {
    throw new Error(`Facility ${facility.facilityId} has invalid or incomplete coordinates`)
  }

  return {
    $set: {
      state: LEGACY_SEED_STATE.name,
      stateId,
      location: {
        type: 'Point',
        coordinates: [facility.longitude, facility.latitude],
      },
      locationAccuracy: 'exact',
      dataProvenance: {
        sourceType: 'legacy_seed',
        sourceName: 'AUSHADYN demonstration seed',
        sourceUrl: '',
        externalId: '',
        datasetVersion: '',
        importedAt: null,
        importedBy: null,
        verified: false,
      },
      recordStatus: 'simulated',
    },
  }
}

export function normalizeFacilitySnapshot(row) {
  return JSON.parse(JSON.stringify(row, (key, value) => {
    if (key === '_id' || key.endsWith('Id')) return value?.toString?.() || value
    if (value instanceof Date) return value.toISOString()
    return value
  }))
}
