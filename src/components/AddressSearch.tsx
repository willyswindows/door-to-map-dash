import { useEffect, useRef, useState } from "react";
import { Search, X, Loader2 } from "lucide-react";
import { APIProvider, useMapsLibrary } from "@vis.gl/react-google-maps";
import { cn } from "@/lib/utils";
import { loadGoogleMapsKey } from "@/lib/maps-key";
import { APIProvider } from "@vis.gl/react-google-maps";

interface AddressSearchProps {
  onSelect: (lat: number, lng: number, label: string) => void;
  className?: string;
}

/**
 * Wrapper that ensures the Google Maps JS API is loaded before mounting the
 * Places autocomplete widget. The APIProvider here is safe even if there is
 * already one higher in the tree — the loader is idempotent.
 */
export function AddressSearch(props: AddressSearchProps) {
  const [apiKey, setApiKey] = useState<string | null>(null);

  useEffect(() => {
    loadGoogleMapsKey()
      .then(setApiKey)
      .catch(() => setApiKey(null));
  }, []);

  if (!apiKey) {
    return (
      <div
        className={cn(
          "flex h-11 items-center gap-2 rounded-md border border-border bg-card/95 px-3 text-sm text-muted-foreground shadow-lg",
          props.className,
        )}
      >
        <Loader2 className="h-4 w-4 animate-spin" />
        <span>Loading search…</span>
      </div>
    );
  }

  return (
    <APIProvider apiKey={apiKey} libraries={["places"]}>
      <AddressSearchInner {...props} />
    </APIProvider>
  );
}

interface Suggestion {
  placeId: string;
  description: string;
}

function AddressSearchInner({ onSelect, className }: AddressSearchProps) {
  const placesLib = useMapsLibrary("places");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Suggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [activeIdx, setActiveIdx] = useState(-1);
  const wrapRef = useRef<HTMLDivElement>(null);
  const sessionRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const autoSvcRef = useRef<google.maps.places.AutocompleteService | null>(null);
  const placesSvcRef = useRef<google.maps.places.PlacesService | null>(null);

  useEffect(() => {
    if (!placesLib) return;
    autoSvcRef.current = new placesLib.AutocompleteService();
    sessionRef.current = new placesLib.AutocompleteSessionToken();
    // PlacesService needs a DOM node — a detached div is fine.
    placesSvcRef.current = new placesLib.PlacesService(document.createElement("div"));
  }, [placesLib]);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 3 || !autoSvcRef.current) {
      setResults([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const handle = setTimeout(() => {
      autoSvcRef.current?.getPlacePredictions(
        {
          input: q,
          sessionToken: sessionRef.current ?? undefined,
          componentRestrictions: { country: "ca" },
          types: ["address"],
        },
        (preds, status) => {
          setLoading(false);
          if (status !== google.maps.places.PlacesServiceStatus.OK || !preds) {
            setResults([]);
            setOpen(true);
            return;
          }
          setResults(preds.map((p) => ({ placeId: p.place_id, description: p.description })));
          setOpen(true);
          setActiveIdx(-1);
        },
      );
    }, 250);
    return () => clearTimeout(handle);
  }, [query]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  const choose = (s: Suggestion) => {
    if (!placesSvcRef.current || !placesLib) return;
    setQuery(s.description);
    setOpen(false);
    placesSvcRef.current.getDetails(
      {
        placeId: s.placeId,
        fields: ["geometry", "formatted_address"],
        sessionToken: sessionRef.current ?? undefined,
      },
      (place, status) => {
        // Start a new session for the next search (billing best-practice).
        sessionRef.current = new placesLib.AutocompleteSessionToken();
        if (status !== google.maps.places.PlacesServiceStatus.OK || !place?.geometry?.location) {
          return;
        }
        const loc = place.geometry.location;
        onSelect(loc.lat(), loc.lng(), place.formatted_address ?? s.description);
      },
    );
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
                key={r.placeId}
                type="button"
                onMouseEnter={() => setActiveIdx(i)}
                onClick={() => choose(r)}
                className={cn(
                  "w-full text-left px-3 py-2 text-sm border-b border-border last:border-b-0 transition-colors",
                  i === activeIdx ? "bg-accent" : "hover:bg-accent/60",
                )}
              >
                <div className="line-clamp-2">{r.description}</div>
              </button>
            ))
          ) : !loading && query.trim().length >= 3 ? (
            <div className="px-3 py-3 text-sm text-muted-foreground">No matches.</div>
          ) : null}
        </div>
      )}
    </div>
  );
}
