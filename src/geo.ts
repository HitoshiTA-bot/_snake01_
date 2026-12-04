// 新北市村里反查：以緯度、經度找出所在的區與村里，並提供到指定區／里邊界的距離，
// 用來吸收官方界線與 Google 地圖之間公尺級的差異。

import data from './nt_villages.json';

/** 點不在任何多邊形內時，距離最近的里在此距離（公尺）內就歸入該里。 */
export const GAP_SNAP_M = 30;
/** 里界容差（公尺）：座標距 AD/AE 所指區里的邊界在此距離內，視為相符。 */
export const BORDER_TOL_M = 20;

/** [區, 里, 多邊形[環[經,緯,經,緯,...]]] */
type RawVillage = [string, string, number[][][]];

interface Village {
  town: string;
  vill: string;
  polys: number[][][];
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export const GEO_SOURCE: string = (data as { source: string }).source;

const VILLAGES: Village[] = (data as unknown as { villages: RawVillage[] }).villages.map(([town, vill, polys]) => {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const poly of polys)
    for (const ring of poly)
      for (let i = 0; i < ring.length; i += 2) {
        if (ring[i] < minX) minX = ring[i];
        if (ring[i] > maxX) maxX = ring[i];
        if (ring[i + 1] < minY) minY = ring[i + 1];
        if (ring[i + 1] > maxY) maxY = ring[i + 1];
      }
  return { town, vill, polys, minX, minY, maxX, maxY };
});

export const TOWNS: ReadonlySet<string> = new Set(VILLAGES.map((v) => v.town));

// 罕用字里名的常見寫法 → NLSC 名稱
const VILL_ALIASES: Record<string, string> = {
  石嘈里: '石曹里',
  石碆里: '石曹里',
  瓦窯里: '瓦磘里',
  灰窯里: '灰磘里',
  羌寮里: '獇寮里',
};

/** 區名正規化：去掉「新北市」、「公所」，補上「區」。 */
export function normTown(raw: string): string {
  let s = raw.replace(/\s/g, '').replace(/^新北市/, '').replace(/公所$/, '');
  if (s && !s.endsWith('區')) s += '區';
  return s;
}

/** 里名正規化：去掉括號、補上「里」、套用別名。 */
export function normVill(raw: string): string {
  let s = raw.replace(/[\s[\]［］]/g, '');
  if (s && !/[里村]$/.test(s)) s += '里';
  return VILL_ALIASES[s] ?? s;
}

const M_PER_DEG_LAT = 110574;

function inRing(x: number, y: number, ring: number[]): boolean {
  let inside = false;
  const n = ring.length;
  for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
    const xi = ring[i], yi = ring[i + 1], xj = ring[j], yj = ring[j + 1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function inVillage(lon: number, lat: number, v: Village): boolean {
  if (lon < v.minX || lon > v.maxX || lat < v.minY || lat > v.maxY) return false;
  // 外環與內環（洞）一起用奇偶規則判斷
  return v.polys.some((poly) => poly.reduce((acc, ring) => (inRing(lon, lat, ring) ? !acc : acc), false));
}

/** 點到村里邊界的最短距離（公尺）；點在里內時回傳 0。 */
export function distToVillage(lon: number, lat: number, v: Village): number {
  if (inVillage(lon, lat, v)) return 0;
  const kx = M_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180);
  const ky = M_PER_DEG_LAT;
  // 外框距離先篩掉遠的里
  const bx = Math.max(v.minX - lon, 0, lon - v.maxX) * kx;
  const by = Math.max(v.minY - lat, 0, lat - v.maxY) * ky;
  let best = Math.hypot(bx, by);
  if (best > 1000) return best;
  best = Infinity;
  for (const poly of v.polys)
    for (const ring of poly)
      for (let i = 0; i + 3 < ring.length; i += 2) {
        const ax = (ring[i] - lon) * kx, ay = (ring[i + 1] - lat) * ky;
        const cx = (ring[i + 2] - lon) * kx, cy = (ring[i + 3] - lat) * ky;
        const dx = cx - ax, dy = cy - ay;
        const len2 = dx * dx + dy * dy;
        const t = len2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
        const d = Math.hypot(ax + t * dx, ay + t * dy);
        if (d < best) best = d;
      }
  return best;
}

export interface Located {
  town: string;
  vill: string;
  /** 0 = 在多邊形內；>0 = 落在縫隙、就近歸入的距離（公尺） */
  snappedM: number;
}

/** 以座標找出所在的區與里；不在新北市（30m 內也找不到里）時回傳 null。 */
export function locate(lat: number, lon: number): Located | null {
  for (const v of VILLAGES) if (inVillage(lon, lat, v)) return { town: v.town, vill: v.vill, snappedM: 0 };
  let best: Village | null = null;
  let bestD = GAP_SNAP_M;
  for (const v of VILLAGES) {
    const d = distToVillage(lon, lat, v);
    if (d <= bestD) {
      bestD = d;
      best = v;
    }
  }
  return best ? { town: best.town, vill: best.vill, snappedM: bestD } : null;
}

/** 點到某區（該區所有里）邊界的最短距離（公尺）；區不存在回傳 Infinity。 */
export function distToTown(lat: number, lon: number, town: string): number {
  let best = Infinity;
  for (const v of VILLAGES) if (v.town === town) best = Math.min(best, distToVillage(lon, lat, v));
  return best;
}

/** 點到某區某里邊界的最短距離（公尺）；里不存在回傳 Infinity。 */
export function distToTownVillage(lat: number, lon: number, town: string, vill: string): number {
  let best = Infinity;
  for (const v of VILLAGES) if (v.town === town && v.vill === vill) best = Math.min(best, distToVillage(lon, lat, v));
  return best;
}

export function villageExists(town: string, vill: string): boolean {
  return VILLAGES.some((v) => v.town === town && v.vill === vill);
}

export interface GeoCheck {
  located: Located | null;
  /** AD（區）錯誤原因，null 表示相符或未填 */
  townError: string | null;
  /** AE（里）錯誤原因，null 表示相符或未填 */
  villError: string | null;
  /** 座標不在新北市範圍 */
  outside: boolean;
}

/**
 * 核對座標與 AD（區公所）、AE（村里）是否相符。
 * 座標嚴格落在別的區里，但距 AD/AE 所指區里的邊界在 BORDER_TOL_M 內時，仍視為相符。
 */
export function checkLocation(lat: number, lon: number, adRaw: string, aeRaw: string): GeoCheck {
  const located = locate(lat, lon);
  if (!located) return { located, townError: null, villError: null, outside: true };
  const ad = normTown(adRaw);
  const ae = normVill(aeRaw);
  let townError: string | null = null;
  let villError: string | null = null;

  if (ad) {
    if (!TOWNS.has(ad)) townError = `「${adRaw}」不是新北市的區；座標位於${located.town}`;
    else if (ad !== located.town && distToTown(lat, lon, ad) > BORDER_TOL_M)
      townError = `座標位於${located.town}，不是${ad}`;
  }
  if (ae) {
    // AD 有效就用 AD 的區找里，否則用座標所在的區
    const town = ad && TOWNS.has(ad) ? ad : located.town;
    const strict = town === located.town && ae === located.vill;
    if (!strict) {
      if (!villageExists(town, ae)) villError = `${town}沒有「${aeRaw}」；座標位於${located.town}${located.vill}`;
      else if (distToTownVillage(lat, lon, town, ae) > BORDER_TOL_M)
        villError = `座標位於${located.town}${located.vill}，不是${town}${ae}`;
    }
  }
  return { located, townError, villError, outside: false };
}
