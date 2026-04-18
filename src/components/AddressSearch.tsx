import { useEffect, useRef, useState } from "react";
import { Search, X, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

export interface AddressSuggestion {
  display_name: string;
  lat: string;
  lon: string;
  place_id: number;
  address?: {
    state?: string;
    region?: string;
    country_code?: string;
  };
}

interface AddressSearchProps {
  onSelect: (lat: number, lng: number, label: string) => void;
  className?: string;
}

export function AddressSearch({ onSelect, className }: AddressSearchProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<AddressSuggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [activeIdx, setActiveIdx] = useState(-1);
  const wrapRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Debounced search
  useEffect(() => {
    const q = query.trim();
    if (q.length < 3) {
      setResults([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const handle = setTimeout(async () => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      try {
        // Soft bias to BC (no `bounded=1` so partial matches still work),
        // then filter to BC client-side. countrycodes=ca keeps it Canada-only.
        const url =
          `https://nominatim.openstreetmap.org/search` +
          `?format=jsonv2&addressdetails=1&limit=10&countrycodes=ca` +
          `&viewbox=-139.06,60.00,-114.03,48.30` +
          `&q=${encodeURIComponent(q)}`;
        const res = await fetch(url, {
          headers: { Accept: "application/json" },
          signal: ctrl.signal,
        });
        if (!res.ok) throw new Error("search failed");
        const data: AddressSuggestion[] = await res.json();
        const bcOnly = data.filter((r) => {
          const s = r.address?.state ?? r.address?.region ?? "";
          return /british columbia/i.test(s);
        });
        setResults(bcOnly.slice(0, 6));
        setOpen(true);
        setActiveIdx(-1);
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          setResults([]);
          setOpen(true);
        }
      } finally {
        setLoading(false);
      }
    }, 450);
    return () => clearTimeout(handle);
  }, [query]);

  // Close on outside click
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  const choose = (s: AddressSuggestion) => {
    const lat = parseFloat(s.lat);
    const lng = parseFloat(s.lon);
    if (Number.isNaN(lat) || Number.isNaN(lng)) return;
    setQuery(s.display_name);
    setOpen(false);
    onSelect(lat, lng, s.display_name);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open || results.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIdx((i) => Math.min(i + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIdx((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const pick = results[activeIdx >= 0 ? activeIdx : 0];
      if (pick) choose(pick);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  return (
    <div ref={wrapRef} className={cn("relative", className)}>
      <div className="flex items-center h-11 bg-card/95 backdrop-blur rounded-md border border-border shadow-lg pl-3 pr-2 gap-2">
        {loading ? (
          <Loader2 className="h-4 w-4 text-muted-foreground animate-spin shrink-0" />
        ) : (
          <Search className="h-4 w-4 text-muted-foreground shrink-0" />
        )}
        <input
          type="text"
          inputMode="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => results.length > 0 && setOpen(true)}
          onKeyDown={onKeyDown}
          placeholder="Search address…"
          className="flex-1 bg-transparent outline-none text-sm placeholder:text-muted-foreground"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setResults([]);
              setOpen(false);
            }}
            className="h-7 w-7 rounded-md flex items-center justify-center hover:bg-accent text-muted-foreground"
            aria-label="Clear"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {open && (
        <div className="absolute top-full left-0 right-0 mt-1 bg-popover border border-border rounded-md shadow-lg overflow-hidden max-h-80 overflow-y-auto">
          {results.length > 0 ? (
            results.map((r, i) => (
              <button
                key={r.place_id}
                type="button"
                onMouseEnter={() => setActiveIdx(i)}
                onClick={() => choose(r)}
                className={cn(
                  "w-full text-left px-3 py-2 text-sm border-b border-border last:border-b-0 transition-colors",
                  i === activeIdx ? "bg-accent" : "hover:bg-accent/60",
                )}
              >
                <div className="line-clamp-2">{r.display_name}</div>
              </button>
            ))
          ) : !loading && query.trim().length >= 3 ? (
            <div className="px-3 py-3 text-sm text-muted-foreground">
              No BC addresses found. Try adding city or postal code.
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
