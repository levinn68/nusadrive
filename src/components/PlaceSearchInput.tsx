"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, MapPin, Search, X } from "lucide-react";
import type { PlaceResult } from "@/lib/geospatial/types";

interface PlaceSearchInputProps {
  id: string;
  label: string;
  placeholder: string;
  value: string;
  dotColor: "origin" | "destination";
  onValueChange: (val: string) => void;
  onSelectPlace: (place: PlaceResult) => void;
}

export function PlaceSearchInput({
  id,
  label,
  placeholder,
  value,
  dotColor,
  onValueChange,
  onSelectPlace,
}: PlaceSearchInputProps) {
  const [results, setResults] = useState<PlaceResult[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const skipNextFetchRef = useRef(false);

  const listboxId = `${id}-listbox`;

  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
        setActiveIndex(-1);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  useEffect(() => {
    if (skipNextFetchRef.current) {
      skipNextFetchRef.current = false;
      return;
    }

    const trimmed = value.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setError(null);
      setLoading(false);
      setActiveIndex(-1);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/places/search?q=${encodeURIComponent(trimmed)}&limit=6`, {
          signal: controller.signal,
        });
        const data = (await res.json()) as { results?: PlaceResult[]; error?: string };
        if (!res.ok) {
          setError(data.error || "Place search failed.");
          setResults([]);
          setActiveIndex(-1);
        } else {
          const next = data.results ?? [];
          setResults(next);
          setActiveIndex(next.length > 0 ? 0 : -1);
        }
        setOpen(true);
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          setError("Unable to search places right now.");
          setResults([]);
          setActiveIndex(-1);
          setOpen(true);
        }
      } finally {
        setLoading(false);
      }
    }, 320);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [value]);

  const handleSelect = (place: PlaceResult) => {
    skipNextFetchRef.current = true;
    onValueChange(place.name);
    onSelectPlace(place);
    setOpen(false);
    setResults([]);
    setError(null);
    setActiveIndex(-1);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open || results.length === 0) {
      if (e.key === "Escape") {
        setOpen(false);
        setActiveIndex(-1);
      }
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % results.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? results.length - 1 : prev - 1));
    } else if (e.key === "Enter" && activeIndex >= 0 && activeIndex < results.length) {
      e.preventDefault();
      handleSelect(results[activeIndex]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      setActiveIndex(-1);
    }
  };

  const activeOptionId =
    open && activeIndex >= 0 && activeIndex < results.length
      ? `${id}-option-${activeIndex}`
      : undefined;

  return (
    <div className="nd-search-wrap" ref={containerRef}>
      <label
        htmlFor={id}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 7,
          fontSize: 11,
          fontWeight: 600,
          letterSpacing: "0.06em",
          textTransform: "uppercase",
          color: "var(--text-muted)",
          marginBottom: 6,
        }}
      >
        <span
          aria-hidden="true"
          style={{
            width: 8,
            height: 8,
            borderRadius: "50%",
            background: dotColor === "origin" ? "var(--success)" : "var(--danger)",
          }}
        />
        {label}
      </label>

      <div style={{ position: "relative" }}>
        <input
          id={id}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={open ? listboxId : undefined}
          aria-activedescendant={activeOptionId}
          className="nd-input"
          value={value}
          placeholder={placeholder}
          autoComplete="off"
          onFocus={() => {
            if (results.length > 0 || error) setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          onChange={(e) => onValueChange(e.target.value)}
          style={{ paddingRight: 40 }}
        />

        <div
          style={{
            position: "absolute",
            right: 10,
            top: "50%",
            transform: "translateY(-50%)",
            display: "flex",
            alignItems: "center",
            color: "var(--text-muted)",
          }}
        >
          {loading ? (
            <Loader2 size={16} aria-label="Searching" style={{ animation: "spin 1s linear infinite" }} />
          ) : value ? (
            <button
              type="button"
              onClick={() => {
                onValueChange("");
                setResults([]);
                setOpen(false);
                setActiveIndex(-1);
              }}
              aria-label={`Clear ${label}`}
              style={{
                border: 0,
                background: "transparent",
                padding: 4,
                display: "grid",
                placeItems: "center",
                color: "var(--text-muted)",
              }}
            >
              <X size={15} />
            </button>
          ) : (
            <Search size={15} aria-hidden="true" />
          )}
        </div>
      </div>

      {open && (
        <div
          id={listboxId}
          className="nd-search-dropdown"
          role="listbox"
          aria-label={`${label} suggestions`}
        >
          {error ? (
            <div style={{ padding: 12, fontSize: 12, color: "#fecaca" }}>{error}</div>
          ) : results.length === 0 ? (
            <div style={{ padding: 12, fontSize: 12, color: "var(--text-muted)" }}>
              No real places matched &ldquo;{value.trim()}&rdquo;.
            </div>
          ) : (
            results.map((place, index) => {
              const isActive = index === activeIndex;
              return (
                <button
                  key={place.id}
                  id={`${id}-option-${index}`}
                  type="button"
                  role="option"
                  aria-selected={isActive}
                  className={`nd-search-option ${isActive ? "active" : ""}`}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => handleSelect(place)}
                >
                  <span
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 6,
                      fontSize: 13,
                      fontWeight: 600,
                      color: "var(--text-primary)",
                    }}
                  >
                    <MapPin size={13} color="var(--accent-bright)" aria-hidden="true" />
                    {place.name}
                  </span>
                  <span
                    style={{
                      fontSize: 11,
                      color: "var(--text-muted)",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      maxWidth: "100%",
                    }}
                  >
                    {place.formattedAddress}
                  </span>
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
