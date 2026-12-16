"use client"

import { useEffect, useMemo, useState } from "react"
import { MapContainer, TileLayer, Marker, useMapEvents } from "react-leaflet"
import "leaflet/dist/leaflet.css"
import L from "leaflet"
import { OpenStreetMapProvider } from "leaflet-geosearch"
import { Search, Loader2 } from "lucide-react"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"

// Self-contained inline SVG marker (works even under strict CSP without third-party CDN)
const DEFAULT_MARKER_ICON = L.divIcon({
  className: "sacms-map-pin",
  html: `<div style="width:24px;height:24px;border-radius:9999px 9999px 9999px 0;background:#6366f1;border:2px solid #ffffff;transform:rotate(-45deg);box-shadow:0 2px 6px rgba(0,0,0,0.35);"></div>`,
  iconSize: [24, 24],
  iconAnchor: [12, 24],
})

interface MapPickerProps {
  value: { lat?: number; lng?: number }
  onChange: (value: { lat: number; lng: number }) => void
}

function LocationMarker({
  position,
  onPick,
}: {
  position: L.LatLng | null
  onPick: (p: L.LatLng) => void
}) {
  useMapEvents({
    click(e) {
      onPick(e.latlng)
    },
  })

  return position === null ? null : <Marker position={position} icon={DEFAULT_MARKER_ICON} />
}

export default function MapPicker({ value, onChange }: MapPickerProps) {
  const hasInitialCoords =
    typeof value?.lat === "number" &&
    Number.isFinite(value.lat) &&
    typeof value?.lng === "number" &&
    Number.isFinite(value.lng)

  const [position, setPosition] = useState<L.LatLng | null>(
    hasInitialCoords ? new L.LatLng(value.lat!, value.lng!) : null,
  )
  const [searchQuery, setSearchQuery] = useState("")
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)
  const [map, setMap] = useState<L.Map | null>(null)
  const provider = useMemo(() => new OpenStreetMapProvider(), [])

  // Sync external lat/lng edits (without firing onChange on mount!)
  useEffect(() => {
    if (
      typeof value?.lat === "number" &&
      Number.isFinite(value.lat) &&
      typeof value?.lng === "number" &&
      Number.isFinite(value.lng)
    ) {
      setPosition((prev) =>
        prev && prev.lat === value.lat && prev.lng === value.lng
          ? prev
          : new L.LatLng(value.lat!, value.lng!),
      )
    } else if (value?.lat === undefined && value?.lng === undefined) {
      setPosition(null)
    }
  }, [value?.lat, value?.lng])

  const handlePick = (newPos: L.LatLng) => {
    setPosition(newPos)
    onChange({ lat: newPos.lat, lng: newPos.lng })
  }

  const handleSearch = async () => {
    const q = searchQuery.trim()
    if (!q) return
    setSearching(true)
    setSearchError(null)
    try {
      const results = await provider.search({ query: q })
      if (results && results.length > 0) {
        const { x, y } = results[0]
        const newPos = new L.LatLng(y, x)
        handlePick(newPos)
        if (map) {
          map.flyTo(newPos, 14)
        }
      } else {
        setSearchError("Lokasi tidak ditemukan.")
      }
    } catch {
      setSearchError("Pencarian lokasi gagal. Coba lagi sebentar.")
    } finally {
      setSearching(false)
    }
  }

  return (
    <div className="space-y-2 border p-2 rounded-xl bg-muted/30">
      <div className="flex gap-2">
        <Input
          aria-label="Cari lokasi di peta"
          placeholder="Cari lokasi (contoh: Jakarta)"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), handleSearch())}
          className="h-9 text-xs bg-background rounded-lg"
        />
        <Button type="button" onClick={handleSearch} disabled={searching} variant="secondary" className="h-9 text-xs rounded-lg">
          {searching ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <Search className="w-4 h-4 mr-1.5" />}
          Cari
        </Button>
      </div>
      {searchError && <p className="text-xs text-destructive px-1">{searchError}</p>}
      <div className="h-[300px] w-full rounded-lg overflow-hidden relative z-0">
        <MapContainer
          center={position || [-6.2088, 106.8456]}
          zoom={13}
          scrollWheelZoom={true}
          style={{ height: "100%", width: "100%" }}
          ref={setMap}
        >
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a>'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          <LocationMarker position={position} onPick={handlePick} />
        </MapContainer>
      </div>
    </div>
  )
}
