import type { DrugSearchItem } from '../types/hms';

const CACHE_KEY = 'medcare_drug_cache_v1';
const MAX_CACHED_DRUGS = 100;

interface CachedDrugEntry {
  item: DrugSearchItem;
  useCount: number;
  lastUsedTs: number;
}

function readCache(): Record<string, CachedDrugEntry> {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, CachedDrugEntry>;
  } catch {
    return {};
  }
}

function writeCache(map: Record<string, CachedDrugEntry>): void {
  try {
    const entries = Object.entries(map)
      .sort((a, b) => b[1].lastUsedTs - a[1].lastUsedTs)
      .slice(0, MAX_CACHED_DRUGS);
    localStorage.setItem(CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // ignore storage quota failures
  }
}

export function recordLocalDrugUse(item: DrugSearchItem): void {
  const map = readCache();
  const key = item.drug_name.trim().toLowerCase();
  const prev = map[key];
  map[key] = {
    item: {
      ...item,
      select_count: Math.max((prev?.useCount ?? 0) + 1, item.select_count || 0),
      last_used_at: new Date().toISOString(),
    },
    useCount: (prev?.useCount ?? 0) + 1,
    lastUsedTs: Date.now(),
  };
  writeCache(map);
}

export function queryLocalDrugCache(query: string, limit = 10): DrugSearchItem[] {
  const map = readCache();
  const q = query.trim().toLowerCase();
  const now = Date.now();

  const candidates = Object.values(map)
    .filter(({ item }) => {
      if (!q) return true;
      const d = item.drug_name.toLowerCase();
      const g = (item.generic_name || '').toLowerCase();
      const b = (item.brand_names || []).some((bn) => bn.toLowerCase().includes(q));
      return d.includes(q) || g.includes(q) || b;
    })
    .map(({ item, useCount, lastUsedTs }) => {
      const hoursAgo = Math.max(0, (now - lastUsedTs) / 3_600_000);
      const recencyScore = 60 * Math.exp(-hoursAgo / 48);
      const freqScore = Math.min(80, Math.log1p(useCount * 3) * 20);
      const badge: DrugSearchItem['cache_badge'] =
        useCount >= 2 ? 'frequent' : 'recent';
      return {
        ...item,
        select_count: Math.max(item.select_count || 0, useCount),
        cache_badge: badge,
        cache_score: Number((recencyScore + freqScore).toFixed(2)),
      };
    })
    .sort((a, b) => b.cache_score - a.cache_score);

  return candidates.slice(0, limit);
}

export function mergeWithLocalCache(
  query: string,
  serverItems: DrugSearchItem[],
  limit = 20
): DrugSearchItem[] {
  const localMap = readCache();
  const now = Date.now();
  const merged = new Map<string, DrugSearchItem>();

  for (const s of serverItems) {
    const key = s.drug_name.trim().toLowerCase();
    const local = localMap[key];
    if (local) {
      const hoursAgo = Math.max(0, (now - local.lastUsedTs) / 3_600_000);
      const localBoost = 35 * Math.exp(-hoursAgo / 48) + Math.min(40, local.useCount * 6);
      const totalSelect = Math.max(s.select_count, local.useCount);
      merged.set(key, {
        ...s,
        select_count: totalSelect,
        cache_badge: totalSelect >= 2 ? 'frequent' : s.cache_badge || 'recent',
        cache_score: Number((s.cache_score + localBoost).toFixed(2)),
      });
    } else {
      merged.set(key, s);
    }
  }

  for (const localItem of queryLocalDrugCache(query, 8)) {
    const key = localItem.drug_name.trim().toLowerCase();
    if (!merged.has(key)) {
      merged.set(key, localItem);
    }
  }

  return Array.from(merged.values())
    .sort((a, b) => b.cache_score - a.cache_score)
    .slice(0, limit);
}
