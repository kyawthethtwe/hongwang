'use client';

import type { ListingSummaryDto, Satang } from '@hongwang/shared';
import 'maplibre-gl/dist/maplibre-gl.css';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import Map, { AttributionControl, Marker, type MapRef, type ViewStateChangeEvent } from 'react-map-gl/maplibre';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/field';
import { shortTHB } from '@/components/listings/monthly-format';
import { formatTHB } from '@/lib/format';
import { cn } from '@/lib/utils';
import { BANGKOK_VIEW, MAP_STYLE_URL, bboxToBounds, boundsToBbox, tintMap } from './map-config';
import { indexPins, pinsAt, type MapPin } from './pin-groups';

export interface SearchMapProps {
  listings: ListingSummaryDto[];
  /** Pin to draw in the brand colour (hovered card or clicked pin). */
  highlightedId: string | null;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** Map box from the URL ("search as I move"). Decides the first view; never re-fitted. */
  bbox: string | null;
  /** The searched place's box: the map fits to it (or to the results) whenever `focusKey` changes. */
  fitBbox: string | null;
  focusKey: string;
  moveSearch: boolean;
  onMoveSearchChange: (on: boolean) => void;
  /** Called with 'w,s,e,n' when the visitor pans/zooms and "Search as I move" is on (or they press "Search this area"). */
  onSearchArea: (bbox: string) => void;
  listingHref: (id: string) => string;
  /** Monthly search: pins show the rent ("฿18k"). */
  monthly?: boolean;
}

/**
 * Results map (design A1): price pins, neighbours grouped into one tag that opens when pressed, "Search as I move the map",
 * zoom buttons. Client-only (loaded through next/dynamic with ssr: false).
 */
export function SearchMap({
  listings,
  highlightedId,
  selectedId,
  onSelect,
  bbox,
  fitBbox,
  focusKey,
  moveSearch,
  onMoveSearchChange,
  onSearchArea,
  listingHref,
  monthly = false,
}: SearchMapProps) {
  const pin = (l: ListingSummaryDto) =>
    monthly && l.monthly
      ? { short: shortTHB(l.monthly.price), full: `${formatTHB(l.monthly.price)} a month` }
      : { short: formatTHB(l.basePrice), full: `${formatTHB(l.basePrice)} a night` };
  const price = (satang: Satang) => (monthly ? shortTHB(satang) : formatTHB(satang));
  const mapRef = useRef<MapRef>(null);
  // Whole zoom levels only, so panning and small zooms don't redraw the tags.
  const [zoom, setZoom] = useState<number>(BANGKOK_VIEW.zoom);
  const index = useMemo(() => indexPins(listings, (l) => (monthly && l.monthly ? l.monthly.price : l.basePrice)), [listings, monthly]);
  const pins = useMemo(() => pinsAt(index, zoom), [index, zoom]);
  const [pendingBbox, setPendingBbox] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  const initialViewState = useMemo(() => {
    const bounds = bbox ? bboxToBounds(bbox) : null;
    if (bounds) return { bounds, fitBoundsOptions: { padding: 0 } };
    const fit = (fitBbox ? bboxToBounds(fitBbox) : null) ?? boundsOf(listings);
    if (fit) return { bounds: fit, fitBoundsOptions: { padding: 60, maxZoom: 15 } };
    return BANGKOK_VIEW;
    // Only the first render decides the initial view; later changes go through fitBounds below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // New search (another place, or the map box was cleared): fit to the place's box or the results.
  // While the URL has a box the visitor chose it by moving the map, so leave the view alone.
  const lastFocus = useRef(focusKey);
  useEffect(() => {
    if (!ready || lastFocus.current === focusKey) return;
    lastFocus.current = focusKey;
    const map = mapRef.current;
    if (!map || bbox) return;
    const bounds = (fitBbox ? bboxToBounds(fitBbox) : null) ?? boundsOf(listings);
    if (bounds) map.fitBounds(bounds, { padding: 40, maxZoom: 15, duration: 600 });
  }, [focusKey, bbox, fitBbox, listings, ready]);

  function onMoveEnd(e: ViewStateChangeEvent) {
    // Ignore programmatic moves (fitBounds / zoom buttons have no originalEvent).
    if (!e.originalEvent) return;
    const next = boundsToBbox(e.target.getBounds());
    if (moveSearch) onSearchArea(next);
    else setPendingBbox(next);
  }

  function openGroup(group: Extract<MapPin, { kind: 'group' }>) {
    onSelect(null);
    mapRef.current?.easeTo({
      center: [group.lng, group.lat],
      zoom: index.getClusterExpansionZoom(group.id) + 0.3,
      duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 500,
    });
  }

  const selected = listings.find((l) => l.id === selectedId) ?? null;

  return (
    <div className="relative size-full">
      <Map
        ref={mapRef}
        mapStyle={MAP_STYLE_URL}
        initialViewState={initialViewState}
        onStyleData={tintMap}
        onLoad={(e) => {
          setZoom(Math.round(e.target.getZoom()));
          setReady(true);
        }}
        onZoom={(e) => setZoom(Math.round(e.viewState.zoom))}
        onMoveEnd={onMoveEnd}
        onClick={() => onSelect(null)}
        dragRotate={false}
        touchPitch={false}
        attributionControl={false}
        style={{ width: '100%', height: '100%' }}
      >
        <AttributionControl compact position="bottom-right" />
        {pins.map((p) => {
          const on =
            p.kind === 'room'
              ? p.listing.id === highlightedId || p.listing.id === selectedId
              : p.listingIds.some((id) => id === highlightedId || id === selectedId);
          const tag = cn(
            'min-h-10 cursor-pointer rounded-field border-2 px-2.5 font-sans text-sm font-semibold whitespace-nowrap shadow-pop transition-[color,background-color,scale] duration-200',
            on ? 'scale-110 border-brand bg-brand text-sign' : 'border-brand bg-surface text-brand',
          );
          return (
            <Marker
              key={p.kind === 'room' ? p.listing.id : `group-${p.listingIds.join()}`}
              longitude={p.lng}
              latitude={p.lat}
              anchor="center"
              style={{ zIndex: on ? 3 : 2 }}
            >
              {p.kind === 'room' ? (
                <button
                  type="button"
                  aria-label={`${p.listing.title}, ${pin(p.listing).full}`}
                  aria-pressed={p.listing.id === selectedId}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelect(p.listing.id === selectedId ? null : p.listing.id);
                  }}
                  className={cn(tag, 'animate-in fade-in-0 zoom-in-90')}
                >
                  {pin(p.listing).short}
                </button>
              ) : (
                <button
                  type="button"
                  aria-label={`${p.rooms} rooms here, from ${price(p.from)}. Zoom in to see each one.`}
                  onClick={(e) => {
                    e.stopPropagation();
                    openGroup(p);
                  }}
                  className={cn(tag, 'flex animate-in items-center gap-2 pl-1.5 fade-in-0 zoom-in-90')}
                >
                  <span className={cn('inline-flex h-7 min-w-7 items-center justify-center rounded-small px-1.5', on ? 'bg-sign text-brand' : 'bg-brand text-white')}>
                    {p.rooms}
                  </span>
                  from {price(p.from)}
                </button>
              )}
            </Marker>
          );
        })}
      </Map>

      <label className="absolute top-4 left-4 flex min-h-11 cursor-pointer items-center gap-2 rounded-button bg-surface px-3.5 text-sm font-medium shadow-pop">
        <Checkbox
          checked={moveSearch}
          onChange={(e) => {
            onMoveSearchChange(e.target.checked);
            if (e.target.checked && pendingBbox) {
              onSearchArea(pendingBbox);
              setPendingBbox(null);
            }
          }}
        />
        Search as I move the map
      </label>

      {!moveSearch && pendingBbox && (
        <div className="absolute top-[72px] left-1/2 -translate-x-1/2">
          <Button
            shape="pill"
            size="sm"
            className="shadow-float"
            onClick={() => {
              onSearchArea(pendingBbox);
              setPendingBbox(null);
            }}
          >
            Search this area
          </Button>
        </div>
      )}

      <div className="absolute top-4 right-4 flex flex-col overflow-hidden rounded-button bg-surface shadow-pop">
        <button
          type="button"
          aria-label="Zoom in"
          onClick={() => mapRef.current?.zoomIn()}
          className="size-11 cursor-pointer border-0 border-b border-line bg-surface text-xl text-ink hover:bg-canvas"
        >
          +
        </button>
        <button
          type="button"
          aria-label="Zoom out"
          onClick={() => mapRef.current?.zoomOut()}
          className="size-11 cursor-pointer border-0 bg-surface text-xl text-ink hover:bg-canvas"
        >
          −
        </button>
      </div>

      {selected && (
        <Link
          href={listingHref(selected.id)}
          className="absolute right-4 bottom-8 left-4 flex items-center justify-between gap-3 rounded-card bg-surface px-4 py-3 text-ink no-underline shadow-float hover:text-ink"
        >
          <span className="min-w-0">
            <span className="block truncate font-semibold">{selected.title}</span>
            <span className="block truncate text-sm text-muted">{selected.area}</span>
          </span>
          <span className="shrink-0 font-semibold">{pin(selected).full}</span>
        </Link>
      )}
    </div>
  );
}

function boundsOf(listings: ListingSummaryDto[]): [[number, number], [number, number]] | null {
  if (listings.length === 0) return null;
  let w = Infinity;
  let s = Infinity;
  let e = -Infinity;
  let n = -Infinity;
  for (const l of listings) {
    w = Math.min(w, l.location.lng);
    e = Math.max(e, l.location.lng);
    s = Math.min(s, l.location.lat);
    n = Math.max(n, l.location.lat);
  }
  const pad = 0.004;
  return [
    [w - pad, s - pad],
    [e + pad, n + pad],
  ];
}
