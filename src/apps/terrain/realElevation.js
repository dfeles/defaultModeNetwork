// Real-world elevation for the "Real place" generator.
//
// Elevation comes from the open Terrain Tiles dataset (AWS Open Data,
// originally Mapzen): Web Mercator PNG tiles in the "terrarium" encoding,
// where height in metres = R * 256 + G + B / 256 - 32768. Place search uses
// OpenStreetMap's Nominatim geocoder (one request per search, no autocomplete,
// as its usage policy asks).

const TILE_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
const TILE = 256;
const MAX_ZOOM = 15;
const EARTH_MPP = 156543.03392; // metres per pixel at zoom 0 on the equator

export const ELEVATION_CREDIT = 'Elevation: Terrain Tiles (AWS Open Data, Mapzen). Search: OpenStreetMap Nominatim.';

export const EXAMPLE_PLACES = [
  { name: 'Matterhorn', lat: 45.9763, lon: 7.6586, size: 8 },
  { name: 'Grand Canyon', lat: 36.1, lon: -112.1, size: 25 },
  { name: 'Mount Fuji', lat: 35.3606, lon: 138.7274, size: 30 },
  { name: 'Yosemite Valley', lat: 37.7456, lon: -119.5936, size: 12 },
  { name: 'Mount Everest', lat: 27.9881, lon: 86.925, size: 25 },
  { name: 'Mount St. Helens', lat: 46.1914, lon: -122.1956, size: 12 },
  { name: 'Table Mountain', lat: -33.9628, lon: 18.4098, size: 10 },
  { name: 'Lake Bled', lat: 46.3625, lon: 14.0936, size: 6 },
];

export async function searchPlaces(query) {
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&q=${encodeURIComponent(query)}`;
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`search failed (${res.status})`);
  const list = await res.json();
  return list.map((p) => ({
    name: p.display_name,
    short: p.name || p.display_name.split(',')[0],
    lat: parseFloat(p.lat),
    lon: parseFloat(p.lon),
  }));
}

const tileCache = new Map();

function loadTile(z, x, y) {
  const n = 2 ** z;
  const wx = ((x % n) + n) % n;
  const key = `${z}/${wx}/${y}`;
  if (!tileCache.has(key)) {
    const p = new Promise((resolve, reject) => {
      if (y < 0 || y >= n) {
        resolve(null);
        return;
      }
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`could not load elevation tile ${key}`));
      img.src = `${TILE_URL}/${key}.png`;
    });
    p.catch(() => tileCache.delete(key));
    tileCache.set(key, p);
  }
  return tileCache.get(key);
}

// Fetch a square area `sizeKm` across, centred on (lat, lon), and return it as
// a heightmap the pipeline can sample: { width, height, data } with data in
// [0, 1], plus the real minimum and maximum height in metres.
export async function fetchElevation({ lat, lon, sizeKm, target = 384 }) {
  const latC = Math.max(-84, Math.min(84, lat));
  const cosLat = Math.cos((latC * Math.PI) / 180);
  const sizeM = Math.max(0.1, sizeKm) * 1000;
  // Pick the zoom that gives roughly `target` pixels across the area.
  const z = Math.max(1, Math.min(MAX_ZOOM, Math.round(Math.log2((EARTH_MPP * cosLat * target) / sizeM))));
  const mpp = (EARTH_MPP * cosLat) / 2 ** z;
  const world = TILE * 2 ** z;
  const cx = ((lon + 180) / 360) * world;
  const s = Math.sin((latC * Math.PI) / 180);
  const cy = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * world;
  const half = sizeM / 2 / mpp;
  const x0 = cx - half;
  const y0 = cy - half;
  const span = 2 * half;

  const tx0 = Math.floor(x0 / TILE);
  const ty0 = Math.floor(y0 / TILE);
  const tx1 = Math.floor((x0 + span) / TILE);
  const ty1 = Math.floor((y0 + span) / TILE);
  if ((tx1 - tx0 + 1) * (ty1 - ty0 + 1) > 36) throw new Error('area too large');

  const jobs = [];
  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) jobs.push(loadTile(z, tx, ty).then((img) => ({ tx, ty, img })));
  }
  const tiles = await Promise.all(jobs);

  // Stitch the tiles, then decode metres.
  const cw = (tx1 - tx0 + 1) * TILE;
  const ch = (ty1 - ty0 + 1) * TILE;
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  for (const { tx, ty, img } of tiles) {
    if (img) ctx.drawImage(img, (tx - tx0) * TILE, (ty - ty0) * TILE);
  }
  const px = ctx.getImageData(0, 0, cw, ch).data;
  const metres = (i, j) => {
    const k = 4 * (j * cw + i);
    return px[k] * 256 + px[k + 1] + px[k + 2] / 256 - 32768;
  };

  // Resample the square area onto an n×n grid (bilinear).
  const n = Math.max(32, Math.min(512, Math.round(span)));
  const data = new Float32Array(n * n);
  const ox = x0 - tx0 * TILE;
  const oy = y0 - ty0 * TILE;
  let min = Infinity;
  let max = -Infinity;
  for (let j = 0; j < n; j++) {
    const fy = Math.min(ch - 1.001, Math.max(0, oy + (j / (n - 1)) * span));
    const j0 = Math.floor(fy);
    const v = fy - j0;
    for (let i = 0; i < n; i++) {
      const fx = Math.min(cw - 1.001, Math.max(0, ox + (i / (n - 1)) * span));
      const i0 = Math.floor(fx);
      const u = fx - i0;
      const a = metres(i0, j0) * (1 - u) + metres(i0 + 1, j0) * u;
      const b = metres(i0, j0 + 1) * (1 - u) + metres(i0 + 1, j0 + 1) * u;
      const h = a * (1 - v) + b * v;
      data[j * n + i] = h;
      if (h < min) min = h;
      if (h > max) max = h;
    }
  }
  const range = Math.max(1e-6, max - min);
  for (let k = 0; k < data.length; k++) data[k] = (data[k] - min) / range;

  return { width: n, height: n, data, minM: min, maxM: max, sizeKm, zoom: z, metresPerPixel: mpp };
}

// Terrain height setting that shows the area at its true proportions: the
// terrain spans 2 units across, so relief / size × 2.
export function trueScaleHeight(info) {
  if (!info) return 0.3;
  return ((info.maxM - info.minM) / (info.sizeKm * 1000)) * 2;
}
