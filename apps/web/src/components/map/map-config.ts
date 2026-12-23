import type { MapInstance } from 'react-map-gl/maplibre';

/** MapLibre style (vector tiles). Free OpenFreeMap style by default; set NEXT_PUBLIC_MAP_STYLE_URL to swap. */
export const MAP_STYLE_URL = process.env.NEXT_PUBLIC_MAP_STYLE_URL || 'https://tiles.openfreemap.org/styles/positron';

export const BANGKOK_VIEW = { longitude: 100.5018, latitude: 13.7563, zoom: 11.5 } as const;

/** Reads a design token (e.g. '--color-brand') for MapLibre paint, which can't use CSS variables. */
export function tokenColor(name: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

const TINTS: [layer: RegExp, property: string, token: string, fallback: string][] = [
  [/^background$/, 'background-color', '--map-land', 'white'],
  [/^(landuse_residential|road_area_pier)$/, 'fill-color', '--map-land', 'white'],
  [/^water$/, 'fill-color', '--map-water', 'lightblue'],
  [/^waterway$/, 'line-color', '--map-water', 'lightblue'],
  [/^(park|landcover_wood)$/, 'fill-color', '--map-park', 'honeydew'],
  [/^building$/, 'fill-color', '--map-building', 'lavender'],
  [/^(highway|tunnel)_.*inner$/, 'line-color', '--map-road', 'white'],
  [/^(highway_(path|minor|.*(casing|subtle))|tunnel_.*casing|railway(_transit|_service)?)$/, 'line-color', '--map-road-edge', 'lightgray'],
  [/^(label|highway-name|water_name)/, 'text-color', '--map-label', 'gray'],
];

const tinted = new WeakSet<object>();

/** Paints the grey base map in the theme's blues, once per map. Pass as `onStyleData`; unknown layers are left alone. */
export function tintMap({ target: map }: { target: MapInstance }): void {
  if (tinted.has(map) || !map.getLayer('background')) return;
  tinted.add(map);
  for (const { id } of map.getStyle().layers) {
    for (const [layer, property, token, fallback] of TINTS) {
      if (layer.test(id)) map.setPaintProperty(id, property, tokenColor(token, fallback));
    }
  }
}

/** 'west,south,east,north' -> [[w,s],[e,n]] */
export function bboxToBounds(bbox: string): [[number, number], [number, number]] | null {
  const p = bbox.split(',').map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isFinite(n))) return null;
  const [w, s, e, n] = p as [number, number, number, number];
  return [
    [w, s],
    [e, n],
  ];
}

export const boundsToBbox = (b: { getWest(): number; getSouth(): number; getEast(): number; getNorth(): number }) =>
  [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map((n) => n.toFixed(4)).join(',');
