import assert from 'node:assert/strict'
import test from 'node:test'
import { HealthcareFacility, State } from '../src/models/index.js'
import {
  INDIA_DISTRICT_CATALOG,
  INDIA_STATE_CATALOG,
  isValidCoordinatePair,
  indiaStateForName,
  LEGACY_SEED_FACILITIES,
  legacySeedFacilityFilter,
  legacySeedFacilityUpdate,
  LEGACY_SEED_STATE,
} from '../src/migrations/geography.js'

async function validationErrorFor(location) {
  const facility = new HealthcareFacility({
    facilityName: 'Validation Facility',
    facilityType: 'Clinic',
    city: 'Test City',
    location,
  })
  return facility.validate().then(() => null, error => error)
}

test('GeoJSON coordinates require longitude first and latitude second', async () => {
  assert.equal(await validationErrorFor({ type: 'Point', coordinates: [73.1, 20.2] }), null)
  assert.equal(await validationErrorFor({ type: 'Point', coordinates: [-180, -90] }), null)
  assert.ok(await validationErrorFor({ type: 'Point', coordinates: [181, 20.2] }))
  assert.ok(await validationErrorFor({ type: 'Point', coordinates: [73.1, 91] }))
  assert.ok(await validationErrorFor({ type: 'Point', coordinates: [73.1] }))
  assert.ok(await validationErrorFor({ type: 'Point', coordinates: [73.1, 20.2, 4] }))
  assert.ok(await validationErrorFor({ type: 'Point' }))
})

test('coordinate helper validates longitude and latitude independently', () => {
  assert.equal(isValidCoordinatePair(180, 90), true)
  assert.equal(isValidCoordinatePair(-180, -90), true)
  assert.equal(isValidCoordinatePair(181, 20), false)
  assert.equal(isValidCoordinatePair(73, 91), false)
  assert.equal(isValidCoordinatePair(73, undefined), false)
})

test('legacy demonstration identification uses exact IDs and facility codes', () => {
  assert.deepEqual(
    legacySeedFacilityFilter(LEGACY_SEED_FACILITIES[0]).facilityId,
    'FAC-A',
  )
  assert.equal(String(legacySeedFacilityFilter(LEGACY_SEED_FACILITIES[0])._id), '000000000000000000000001')
})

test('India geography resolves supported states and common aliases', () => {
  assert.equal(INDIA_STATE_CATALOG.length, 36)
  assert.deepEqual(indiaStateForName('Maharashtra'), { code: 'MH', name: 'Maharashtra' })
  assert.deepEqual(indiaStateForName('Orissa'), { code: 'OD', name: 'Odisha' })
  assert.deepEqual(indiaStateForName('NCT of Delhi'), { code: 'DL', name: 'Delhi' })
  assert.equal(indiaStateForName('Unknown Region'), null)
})

test('India district catalog covers all states with unique bounded identifiers', () => {
  assert.equal(INDIA_DISTRICT_CATALOG.length, 784)
  assert.equal(INDIA_DISTRICT_CATALOG.filter(district => district.stateCode === 'AP').length, 28)
  assert.ok(INDIA_DISTRICT_CATALOG.some(district => district.stateCode === 'AP' && district.name === 'Visakhapatnam'))
  assert.ok(INDIA_DISTRICT_CATALOG.every(district => district.code.length <= 30))
  assert.equal(
    new Set(INDIA_DISTRICT_CATALOG.map(district => `${district.stateCode}:${district.code}`)).size,
    INDIA_DISTRICT_CATALOG.length,
  )
})

test('legacy demo migration links only to its known simulated state', () => {
  const update = legacySeedFacilityUpdate({
    facilityId: 'FAC-A',
    latitude: 20.2,
    longitude: 73.1,
  }, 'state-record-id')
  assert.equal(update.$set.state, LEGACY_SEED_STATE.name)
  assert.equal(update.$set.stateId, 'state-record-id')
})

test('state names receive normalized uniqueness keys before validation', async () => {
  const state = new State({ code: 'UP', name: ' Uttar Pradesh ' })
  await state.validate()
  assert.equal(state.normalizedName, 'uttar pradesh')
  assert.equal(state.countryCode, 'IN')
})
