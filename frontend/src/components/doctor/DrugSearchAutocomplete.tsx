import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  Flame,
  Globe,
  Loader2,
  Pill,
  Search,
  Sparkles,
} from 'lucide-react';
import { apiFetch } from '../../api/client';
import type { DrugSearchItem } from '../../types/hms';
import {
  mergeWithLocalCache,
  queryLocalDrugCache,
  recordLocalDrugUse,
} from '../../utils/drugCache';

interface DrugSearchAutocompleteProps {
  value: string;
  disabled?: boolean;
  onChange: (val: string) => void;
  onSelectDrug: (item: DrugSearchItem) => void;
}

export function DrugSearchAutocomplete({
  value,
  disabled = false,
  onChange,
  onSelectDrug,
}: DrugSearchAutocompleteProps) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [suggestions, setSuggestions] = useState<DrugSearchItem[]>([]);
  const [highlightIdx, setHighlightIdx] = useState(-1);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const debounceRef = useRef<number | null>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const runSearch = (query: string) => {
    const trimmed = query.trim();
    // Instant local browser cache results (0ms)
    const localFirst = queryLocalDrugCache(trimmed, 8);
    if (localFirst.length > 0) {
      setSuggestions(localFirst);
    }

    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(async () => {
      setLoading(true);
      try {
        const res = await apiFetch<{ suggestions: DrugSearchItem[] }>(
          `/api/doctor/drugs/search?q=${encodeURIComponent(trimmed)}&limit=20&remote=true`
        );
        const merged = mergeWithLocalCache(trimmed, res.suggestions || [], 20);
        setSuggestions(merged);
        setHighlightIdx(-1);
      } catch {
        // Keep local cache suggestions if transient network error
      } finally {
        setLoading(false);
      }
    }, trimmed ? 180 : 0);
  };

  const choose = (item: DrugSearchItem) => {
    recordLocalDrugUse(item);
    onChange(item.drug_name);
    setOpen(false);
    setHighlightIdx(-1);
    onSelectDrug(item);

    apiFetch('/api/doctor/drugs/select', {
      method: 'POST',
      body: JSON.stringify({ drug_name: item.drug_name }),
    }).catch(() => {
      // telemetry best-effort
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      setOpen(true);
      return;
    }
    if (!open || suggestions.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIdx((prev) => (prev + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIdx((prev) =>
        prev <= 0 ? suggestions.length - 1 : prev - 1
      );
    } else if (e.key === 'Enter' && highlightIdx >= 0) {
      e.preventDefault();
      choose(suggestions[highlightIdx]);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  const renderBadge = (item: DrugSearchItem) => {
    if (item.cache_badge === 'frequent') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 text-amber-800 px-2 py-0.5 text-[10px] font-bold">
          <Flame className="h-2.5 w-2.5" /> Frequent
          {item.select_count > 1 ? ` (${item.select_count}×)` : ''}
        </span>
      );
    }
    if (item.cache_badge === 'recent') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 text-sky-800 px-2 py-0.5 text-[10px] font-bold">
          <Clock className="h-2.5 w-2.5" /> Recent
        </span>
      );
    }
    if (item.source === 'openfda' || item.source === 'rxterms') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 text-indigo-800 px-2 py-0.5 text-[10px] font-bold">
          <Globe className="h-2.5 w-2.5" /> {item.source.toUpperCase()}
        </span>
      );
    }
    if (item.is_common) {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 text-emerald-800 px-2 py-0.5 text-[10px] font-bold">
          <Sparkles className="h-2.5 w-2.5" /> Common
        </span>
      );
    }
    return null;
  };

  return (
    <div ref={containerRef} className="relative">
      <label
        htmlFor="drug-search-input"
        className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5"
      >
        <span>Search Drug Library (650+ Curated + OpenFDA Live)</span>
        <span className="text-[11px] font-medium normal-case text-slate-400">
          Cache-aware: recent &amp; frequent on top
        </span>
      </label>

      <div className="relative">
        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
        <input
          id="drug-search-input"
          type="text"
          autoComplete="off"
          disabled={disabled}
          value={value}
          onFocus={() => {
            if (!disabled) {
              setOpen(true);
              runSearch(value);
            }
          }}
          onChange={(e) => {
            const next = e.target.value;
            onChange(next);
            if (!disabled) {
              setOpen(true);
              runSearch(next);
            }
          }}
          onKeyDown={handleKeyDown}
          placeholder="Type generic, brand, or class (e.g., Pantoprazole, Dolo 650, Rifaximin, Amoxicillin)…"
          className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2.5 pl-10 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-sky-500/10 disabled:opacity-50 disabled:cursor-not-allowed transition"
        />
        {loading && (
          <Loader2 className="absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 animate-spin text-sky-600" />
        )}
      </div>

      {open && !disabled && (
        <div className="absolute left-0 right-0 top-full z-50 mt-1.5 max-h-80 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-2xl divide-y divide-slate-100">
          <div className="flex items-center justify-between bg-slate-50 px-3.5 py-2 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            <span>
              {value.trim()
                ? `Matches for "${value.trim()}"`
                : 'Recently & Frequently Prescribed + Common Drugs'}
            </span>
            <span>{suggestions.length} shown</span>
          </div>

          {suggestions.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-slate-500">
              {loading
                ? 'Searching local formulary & OpenFDA…'
                : 'No exact catalog match — you can still type a custom medication name and enter its dosage below.'}
            </div>
          ) : (
            suggestions.map((item, idx) => (
              <button
                key={item.drug_name}
                type="button"
                onClick={() => choose(item)}
                className={`w-full text-left px-3.5 py-2.5 transition flex items-start justify-between gap-3 cursor-pointer ${
                  idx === highlightIdx
                    ? 'bg-sky-50'
                    : 'hover:bg-slate-50'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Pill className="h-3.5 w-3.5 text-sky-600 shrink-0" />
                    <span className="text-sm font-bold text-slate-900">
                      {item.drug_name}
                    </span>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-600">
                      {item.form}
                    </span>
                    {item.has_warnings && (
                      <span
                        title="OpenFDA safety warning available"
                        className="inline-flex items-center gap-0.5 text-[10px] font-bold text-amber-700"
                      >
                        <AlertTriangle className="h-3 w-3" /> FDA Label
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500 truncate">
                    {[
                      item.generic_name && item.generic_name !== item.drug_name
                        ? item.generic_name
                        : null,
                      item.brand_names?.length
                        ? `Brands: ${item.brand_names.slice(0, 3).join(', ')}`
                        : null,
                      item.drug_class,
                    ]
                      .filter(Boolean)
                      .join(' • ') || item.route || 'ORAL'}
                  </div>
                </div>
                <div className="shrink-0 pt-0.5">{renderBadge(item)}</div>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
