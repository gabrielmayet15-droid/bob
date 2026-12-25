import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  APIProvider,
  InfoWindow,
  Map,
  Pin,
  useAdvancedMarkerRef,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  Bike,
  Car,
  Compass,
  Footprints,
  Loader2,
  MapPin,
  Navigation,
  Search,
  Star,
  TrainFront,
} from 'lucide-react';
import type { TripStop } from '../types/bob';

interface TripMapViewProps {
  stops: TripStop[];
  onSelectPlaceForQuickAdd?: (placeName: string) => void;
}

interface LatLngLiteral {
  lat: number;
  lng: number;
}

interface PolylineLike {
  setMap: (map: unknown) => void;
  setOptions: (opts: Record<string, unknown>) => void;
}

interface LatLngBoundsLike {
  extend: (point: LatLngLiteral) => void;
}

interface PlaceResultLike {
  id?: string;
  displayName?: string;
  formattedAddress?: string;
  rating?: number | null;
  location?: {
    lat: () => number;
    lng: () => number;
  } | null;
}

interface DiscoveredStopPlace {
  id: string;
  stopName: string;
  displayName: string;
  formattedAddress: string;
  location: LatLngLiteral;
  rating?: number;
  isOpen?: boolean;
  isGrocery: boolean;
  orderIndex: number;
}

type TravelModeKey = 'WALKING' | 'TRANSIT' | 'DRIVING' | 'BICYCLING';

const DEFAULT_ZURICH_CENTER: LatLngLiteral = {
  lat: 47.3769,
  lng: 8.5417,
};

function isQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('OVER_QUERY_LIMIT') ||
    msg.includes('OverQuota') ||
    msg.includes('429')
  );
}

const STOP_COLORS = [
  { bg: '#6366f1', border: '#4338ca', glyph: '#ffffff' },
  { bg: '#0ea5e9', border: '#0369a1', glyph: '#ffffff' },
  { bg: '#10b981', border: '#047857', glyph: '#ffffff' },
  { bg: '#f59e0b', border: '#b45309', glyph: '#ffffff' },
  { bg: '#f43f5e', border: '#be123c', glyph: '#ffffff' },
];

const StopMarkerWithInfo: React.FC<{
  place: DiscoveredStopPlace;
  selected: boolean;
  onSelect: () => void;
  onClose: () => void;
  onUsePlace?: (name: string) => void;
}> = ({ place, selected, onSelect, onClose, onUsePlace }) => {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const palette = STOP_COLORS[place.orderIndex % STOP_COLORS.length];

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={place.location}
        title={`${place.orderIndex + 1}. ${place.displayName}`}
        onClick={onSelect}
      >
        <Pin
          background={palette.bg}
          borderColor={palette.border}
          glyphColor={palette.glyph}
          glyphText={String(place.orderIndex + 1)}
          scale={selected ? 1.25 : 1.05}
        />
      </AdvancedMarker>
      {selected && marker ? (
        <InfoWindow anchor={marker} maxWidth={260} onCloseClick={onClose}>
          <div className="p-1 text-slate-900 space-y-1.5">
            <p className="text-xs font-bold text-indigo-700">
              Stop 0{place.orderIndex + 1} · {place.stopName}
            </p>
            <p className="text-sm font-semibold leading-snug">
              {place.displayName}
            </p>
            {place.formattedAddress ? (
              <p className="text-xs text-slate-600 leading-snug">
                {place.formattedAddress}
              </p>
            ) : null}
            {typeof place.rating === 'number' ? (
              <p className="text-xs text-amber-700 font-medium inline-flex items-center gap-1">
                <Star className="w-3 h-3 fill-amber-500 text-amber-500" />
                <span>{place.rating.toFixed(1)}</span>
              </p>
            ) : null}
            {onUsePlace ? (
              <button
                type="button"
                onClick={() => onUsePlace(place.displayName)}
                className="mt-1 block w-full py-1.5 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold text-center cursor-pointer"
              >
                Use this place
              </button>
            ) : null}
          </div>
        </InfoWindow>
      ) : null}
    </>
  );
};

const MapLogicLayer: React.FC<{
  stops: TripStop[];
  searchQuery: string;
  travelMode: TravelModeKey;
  userCenter: LatLngLiteral;
  onSelectPlaceForQuickAdd?: (name: string) => void;
  onStatusChange: (status: {
    loading: boolean;
    error: string | null;
    discovered: DiscoveredStopPlace[];
    routeInfo: { distanceKm: string; durationMins: number } | null;
  }) => void;
}> = ({
  stops,
  searchQuery,
  travelMode,
  userCenter,
  onSelectPlaceForQuickAdd,
  onStatusChange,
}) => {
  const map = useMap();
  const placesLib = useMapsLibrary('places');
  const routesLib = useMapsLibrary('routes');
  const coreLib = useMapsLibrary('core');

  const [discovered, setDiscovered] = useState<DiscoveredStopPlace[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const polylinesRef = useRef<PolylineLike[]>([]);

  const stopNamesKey = useMemo(
    () => stops.map((s) => s.place).join('|'),
    [stops]
  );

  // Discover real-world Swiss places via Places API (New) Place.searchByText
  useEffect(() => {
    if (!placesLib || !map) return;

    let cancelled = false;
    const queries: Array<{ stopName: string; textQuery: string; orderIndex: number }> =
      searchQuery.trim()
        ? [
            {
              stopName: searchQuery.trim(),
              textQuery: `${searchQuery.trim()} Zurich Switzerland`,
              orderIndex: 0,
            },
          ]
        : stops.slice(0, 4).map((s, idx) => ({
            stopName: s.place,
            textQuery: `${s.place} Zurich Switzerland`,
            orderIndex: idx,
          }));

    if (queries.length === 0) {
      setDiscovered([]);
      onStatusChange({
        loading: false,
        error: null,
        discovered: [],
        routeInfo: null,
      });
      return;
    }

    onStatusChange({
      loading: true,
      error: null,
      discovered: [],
      routeInfo: null,
    });

    const runSearch = async () => {
      try {
        const results: DiscoveredStopPlace[] = [];

        if (searchQuery.trim()) {
          const { places } = (await placesLib.Place.searchByText({
            textQuery: queries[0].textQuery,
            fields: ['displayName', 'location', 'formattedAddress', 'rating'],
            locationBias: userCenter,
            maxResultCount: 5,
            region: 'ch',
            language: 'en',
          })) as { places?: PlaceResultLike[] };
          (places ?? []).forEach((p: PlaceResultLike, idx: number) => {
            if (!p.location) return;
            results.push({
              id: p.id || `search_${idx}`,
              stopName: searchQuery.trim(),
              displayName: p.displayName || searchQuery.trim(),
              formattedAddress: p.formattedAddress || '',
              location: {
                lat: p.location.lat(),
                lng: p.location.lng(),
              },
              rating: p.rating ?? undefined,
              isGrocery: false,
              orderIndex: idx,
            });
          });
        } else {
          for (const q of queries) {
            const { places } = await placesLib.Place.searchByText({
              textQuery: q.textQuery,
              fields: ['displayName', 'location', 'formattedAddress', 'rating'],
              locationBias: userCenter,
              maxResultCount: 1,
              region: 'ch',
              language: 'en',
            });
            const top = places?.[0];
            if (top?.location) {
              results.push({
                id: top.id || `stop_${q.orderIndex}`,
                stopName: q.stopName,
                displayName: top.displayName || q.stopName,
                formattedAddress: top.formattedAddress || '',
                location: {
                  lat: top.location.lat(),
                  lng: top.location.lng(),
                },
                rating: top.rating ?? undefined,
                isGrocery: ['migros', 'coop', 'lidl', 'aldi'].includes(
                  q.stopName.toLowerCase()
                ),
                orderIndex: q.orderIndex,
              });
            }
          }
        }

        if (cancelled) return;
        setDiscovered(results);

        if (results.length > 0 && coreLib) {
          const bounds = new (coreLib.LatLngBounds as unknown as new () => LatLngBoundsLike)();
          results.forEach((r) => bounds.extend(r.location));
          map.fitBounds(bounds as unknown as Parameters<typeof map.fitBounds>[0], 56);
        }

        onStatusChange({
          loading: false,
          error: null,
          discovered: results,
          routeInfo: null,
        });
      } catch (err) {
        if (cancelled) return;
        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        onStatusChange({
          loading: false,
          error:
            err instanceof Error
              ? err.message
              : 'Could not look up nearby places right now.',
          discovered: [],
          routeInfo: null,
        });
      }
    };

    void runSearch();

    return () => {
      cancelled = true;
    };
  }, [placesLib, map, coreLib, stopNamesKey, searchQuery, userCenter.lat, userCenter.lng]);

  // Compute multi-stop Route via Routes API (Route.computeRoutes)
  useEffect(() => {
    polylinesRef.current.forEach((p) => p.setMap(null));
    polylinesRef.current = [];

    if (!routesLib || !map || discovered.length < 2 || searchQuery.trim()) {
      return;
    }

    let cancelled = false;

    const computeTripRoute = async () => {
      try {
        const origin = discovered[0].location;
        const destination = discovered[discovered.length - 1].location;
        const intermediates = discovered
          .slice(1, -1)
          .map((d) => ({ location: d.location }));

        const sdkMode =
          routesLib.TravelMode[
            travelMode as keyof typeof routesLib.TravelMode
          ] || routesLib.TravelMode.WALKING;

        const request: Record<string, unknown> = {
          origin,
          destination,
          travelMode: sdkMode,
          fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
        };

        if (intermediates.length > 0 && travelMode !== 'TRANSIT') {
          request.intermediates = intermediates;
        }

        const { routes } = await (
          routesLib.Route as unknown as {
            computeRoutes: (req: Record<string, unknown>) => Promise<{
              routes?: Array<{
                distanceMeters?: number;
                durationMillis?: number;
                viewport?: unknown;
                createPolylines: () => PolylineLike[];
              }>;
            }>;
          }
        ).computeRoutes(request);

        if (cancelled) return;
        const primaryRoute = routes?.[0];
        if (!primaryRoute) return;

        const newPolylines = primaryRoute.createPolylines();
        newPolylines.forEach((polyline) => {
          polyline.setOptions({
            strokeColor: '#4f46e5',
            strokeOpacity: 0.9,
            strokeWeight: 5,
          });
          polyline.setMap(map);
        });
        polylinesRef.current = newPolylines;

        if (primaryRoute.viewport) {
          map.fitBounds(
            primaryRoute.viewport as Parameters<typeof map.fitBounds>[0],
            48
          );
        }

        const distKm = ((primaryRoute.distanceMeters ?? 0) / 1000).toFixed(1);
        const mins = Math.max(
          1,
          Math.round((primaryRoute.durationMillis ?? 0) / 60000)
        );
        onStatusChange({
          loading: false,
          error: null,
          discovered,
          routeInfo: { distanceKm: distKm, durationMins: mins },
        });
      } catch (err) {
        if (cancelled) return;
        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
      }
    };

    void computeTripRoute();

    return () => {
      cancelled = true;
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, [routesLib, map, discovered, travelMode, searchQuery]);

  return (
    <>
      {discovered.map((place) => (
        <StopMarkerWithInfo
          key={place.id}
          place={place}
          selected={selectedId === place.id}
          onSelect={() => setSelectedId(place.id)}
          onClose={() => setSelectedId(null)}
          onUsePlace={onSelectPlaceForQuickAdd}
        />
      ))}
    </>
  );
};

export const TripMapView: React.FC<TripMapViewProps> = ({
  stops,
  onSelectPlaceForQuickAdd,
}) => {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;
  const [searchInput, setSearchInput] = useState('');
  const [activeSearch, setActiveSearch] = useState('');
  const [travelMode, setTravelMode] = useState<TravelModeKey>('WALKING');
  const [userCenter, setUserCenter] = useState<LatLngLiteral>(
    DEFAULT_ZURICH_CENTER
  );
  const [mapState, setMapState] = useState<{
    loading: boolean;
    error: string | null;
    discovered: DiscoveredStopPlace[];
    routeInfo: { distanceKm: string; durationMins: number } | null;
  }>({
    loading: false,
    error: null,
    discovered: [],
    routeInfo: null,
  });

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserCenter({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
      },
      () => {
        // Keep Zurich center gracefully if location denied
      }
    );
  };

  if (!apiKey) {
    return (
      <div className="rounded-2xl bg-white dark:bg-[#171C22] border border-slate-200 dark:border-slate-800 p-5 text-sm text-slate-600 dark:text-slate-300">
        Google Maps key is not active yet. Enable Google Maps Platform to view live Swiss stores and trip routes.
      </div>
    );
  }

  const modeButtons: Array<{
    mode: TravelModeKey;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { mode: 'WALKING', label: 'Walk', icon: Footprints },
    { mode: 'TRANSIT', label: 'Transit', icon: TrainFront },
    { mode: 'BICYCLING', label: 'Bike', icon: Bike },
    { mode: 'DRIVING', label: 'Drive', icon: Car },
  ];

  return (
    <section
      aria-label="Trip route and nearby places map"
      className="rounded-2xl bg-white dark:bg-[#171C22] border border-slate-200/90 dark:border-slate-800 overflow-hidden shadow-xs"
    >
      {/* Controls bar */}
      <div className="p-4 border-b border-slate-100 dark:border-slate-800 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="w-8 h-8 rounded-xl bg-indigo-100 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300 flex items-center justify-center">
              <Navigation className="w-4 h-4" />
            </span>
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Live Trip Map & Nearby Swiss Places
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {mapState.routeInfo
                  ? `Optimized loop · ${mapState.routeInfo.distanceKm} km · ~${mapState.routeInfo.durationMins} min (${travelMode.toLowerCase()})`
                  : activeSearch
                    ? `Showing real places for "${activeSearch}"`
                    : `${stops.length} errand stop${stops.length === 1 ? '' : 's'} mapped`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900">
            {modeButtons.map(({ mode, label, icon: Icon }) => {
              const active = travelMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setTravelMode(mode)}
                  className={`min-h-[36px] px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 transition-colors cursor-pointer ${
                    active
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Place search bar */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setActiveSearch(searchInput.trim());
          }}
          className="flex items-center gap-2"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <label htmlFor="maps-place-search" className="sr-only">
              Search real-world stores or places
            </label>
            <input
              id="maps-place-search"
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Find real places nearby (e.g. Migros, Pharmacy, Bakery)..."
              className="w-full min-h-[42px] pl-9 pr-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          <button
            type="submit"
            className="min-h-[42px] px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            Find
          </button>
          {activeSearch ? (
            <button
              type="button"
              onClick={() => {
                setSearchInput('');
                setActiveSearch('');
              }}
              className="min-h-[42px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium cursor-pointer"
            >
              Trip
            </button>
          ) : null}
          <button
            type="button"
            onClick={handleUseCurrentLocation}
            aria-label="Center map on my current location"
            className="min-h-[42px] min-w-[42px] rounded-xl bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/50 dark:hover:bg-sky-900/60 text-sky-700 dark:text-sky-300 flex items-center justify-center cursor-pointer"
          >
            <Compass className="w-4 h-4" />
          </button>
        </form>
      </div>

      {/* Explicit-height Map Container (prevents CF2 collapse) */}
      <div className="relative h-[340px] sm:h-[390px] w-full bg-slate-100 dark:bg-slate-900">
        <APIProvider apiKey={apiKey} language="en" region="CH">
          <Map
            mapId="DEMO_MAP_ID"
            internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            defaultCenter={userCenter}
            defaultZoom={13}
            gestureHandling="greedy"
            mapTypeControl={false}
            streetViewControl={false}
            className="w-full h-full"
          >
            <MapLogicLayer
              stops={stops}
              searchQuery={activeSearch}
              travelMode={travelMode}
              userCenter={userCenter}
              onSelectPlaceForQuickAdd={onSelectPlaceForQuickAdd}
              onStatusChange={setMapState}
            />
          </Map>
        </APIProvider>

        {mapState.loading ? (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-xl bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 shadow-sm text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600" />
            <span>Finding Swiss places & route…</span>
          </div>
        ) : null}
      </div>

      {/* Discovered Places Strip */}
      {mapState.discovered.length > 0 ? (
        <div className="p-3.5 bg-slate-50/80 dark:bg-slate-900/50 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {mapState.discovered.map((place) => (
            <div
              key={place.id}
              className="rounded-xl bg-white dark:bg-[#171C22] border border-slate-200/80 dark:border-slate-800 px-3 py-2 flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                  <MapPin className="w-3 h-3 inline-block mr-1 -mt-0.5 text-indigo-600 dark:text-indigo-400" />
                  {place.displayName}
                </p>
                {place.formattedAddress ? (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {place.formattedAddress}
                  </p>
                ) : null}
              </div>
              {onSelectPlaceForQuickAdd ? (
                <button
                  type="button"
                  onClick={() => onSelectPlaceForQuickAdd(place.displayName)}
                  className="min-h-[34px] px-2.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:hover:bg-emerald-900 text-emerald-700 dark:text-emerald-300 text-xs font-medium shrink-0 cursor-pointer"
                >
                  Select
                </button>
              ) : null}
            </div>
          ))}
        </div>
      ) : mapState.error ? (
        <div className="px-4 py-2.5 text-xs text-rose-700 dark:text-rose-400 border-t border-slate-100 dark:border-slate-800">
          {mapState.error}
        </div>
      ) : null}
    </section>
  );
};
