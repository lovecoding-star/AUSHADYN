import { useEffect, useState } from 'react'
import { CircleMarker, MapContainer, Popup, TileLayer, useMap } from 'react-leaflet'
import type { LatLngTuple } from 'leaflet'
import 'leaflet/dist/leaflet.css'

type FacilityMapItem = {
  id: string
  name: string
  city: string
  recordStatus: string
  location: { latitude: number; longitude: number } | null
  metrics: { totalInventory: number; critical: number; high: number }
}

function IntelligenceMapViewport({ facilities, selectedFacilityId }: { facilities: FacilityMapItem[]; selectedFacilityId: string | null }) {
  const map = useMap()
  useEffect(() => {
    const selected = facilities.find(facility => facility.id === selectedFacilityId)?.location
    if (selected) {
      map.setView([selected.latitude, selected.longitude], 12, { animate: true })
      return
    }
    const points = facilities.filter(facility => facility.location).map(facility => [facility.location!.latitude, facility.location!.longitude] as LatLngTuple)
    if (points.length > 1) map.fitBounds(points, { padding: [28, 28] })
    else if (points.length === 1) map.setView(points[0], 10)
    else map.setView([22.9734, 78.6569], 5)
  }, [facilities, map, selectedFacilityId])
  return null
}

export default function IntelligenceMap({ facilities, selectedFacilityId, onSelect }: { facilities: FacilityMapItem[]; selectedFacilityId: string | null; onSelect: (id: string) => void }) {
  const [baseLayer, setBaseLayer] = useState<'satellite' | 'streets'>('satellite')
  const tileUrl = baseLayer === 'satellite'
    ? import.meta.env.VITE_SATELLITE_TILE_URL || 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
    : import.meta.env.VITE_MAP_TILE_URL || 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
  const attribution = baseLayer === 'satellite'
    ? '&copy; <a href="https://www.esri.com/">Esri</a>, Maxar, Earthstar Geographics, and the GIS User Community'
    : '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  return (
    <div className="india-map">
      <div className="map-layer-control" role="group" aria-label="Map layer">
        <button type="button" aria-pressed={baseLayer === 'satellite'} onClick={() => setBaseLayer('satellite')} title="Satellite imagery is not a real-time feed">Satellite</button>
        <button type="button" aria-pressed={baseLayer === 'streets'} onClick={() => setBaseLayer('streets')}>Streets</button>
      </div>
      <MapContainer center={[22.9734, 78.6569]} zoom={5} scrollWheelZoom>
        <TileLayer key={baseLayer} attribution={attribution} url={tileUrl} />
        <IntelligenceMapViewport facilities={facilities} selectedFacilityId={selectedFacilityId} />
        {facilities.filter(facility => facility.location).map(facility => {
          const risk = facility.metrics.critical ? 'critical' : facility.metrics.high ? 'high' : 'healthy'
          const color = risk === 'critical' ? '#dc6971' : risk === 'high' ? '#e5a944' : '#3fa78b'
          return (
            <CircleMarker
              key={facility.id}
              center={[facility.location!.latitude, facility.location!.longitude]}
              radius={facility.id === selectedFacilityId ? 11 : 8}
              pathOptions={{ color, fillColor: color, fillOpacity: .82, weight: facility.id === selectedFacilityId ? 4 : 2 }}
              eventHandlers={{ click: () => onSelect(facility.id) }}
            >
              <Popup>
                <strong>{facility.name}</strong>
                <span className="map-popup-line">{facility.city || 'Location unavailable'} · {facility.recordStatus}</span>
                <span className="map-popup-line">{facility.metrics.totalInventory.toLocaleString()} units · {facility.metrics.critical} critical risks</span>
                <button className="text-button" onClick={() => onSelect(facility.id)}>Open facility intelligence</button>
              </Popup>
            </CircleMarker>
          )
        })}
      </MapContainer>
    </div>
  )
}
