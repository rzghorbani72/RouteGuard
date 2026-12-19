import {
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type ChangeEvent,
  type KeyboardEvent,
} from "react";
import {
  searchLocations,
  type Location,
  type LocationTarget,
} from "../api/locations";
import { messages } from "../messages";

const text = messages.en;

export function LocationField({
  target,
  value,
  onSelect,
  onClear,
  onLocate,
  locating,
  locationError,
}: {
  target: LocationTarget;
  value: Location | null;
  onSelect: (location: Location) => void;
  onClear: () => void;
  onLocate: () => void;
  locating: boolean;
  locationError: string;
}): ReactElement {
  const [searchText, setSearchText] = useState("");
  const [searchResults, setSearchResults] = useState<Location[]>([]);
  const [searchError, setSearchError] = useState("");
  const [isSearching, setSearching] = useState(false);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const resultList = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (suggestionsOpen && highlightedIndex >= 0)
      resultList.current
        ?.querySelector<HTMLElement>(
          `[data-option-index="${highlightedIndex}"]`,
        )
        ?.scrollIntoView({ block: "nearest" });
  }, [highlightedIndex, suggestionsOpen]);
  useEffect(() => {
    if (value) {
      setSearchResults([]);
      setSearchError("");
      setSearching(false);
    }
  }, [value]);
  useEffect(() => {
    const name = searchText.trim();
    if (value || !name) return;
    if (name.length < 2) {
      setSearchError(text.searchShort);
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      setSearching(true);
      setSearchError("");
      void searchLocations(name)
        .then((locations) => {
          if (active) {
            setSearchResults(locations);
            setHighlightedIndex(-1);
            setSearchError(
              locations.length
                ? ""
                : name.length < 3
                  ? text.searchHint
                  : text.searchEmpty,
            );
          }
        })
        .catch((reason: unknown) => {
          if (active)
            setSearchError(
              reason instanceof Error &&
                reason.message === text.searchRateLimited
                ? reason.message
                : text.searchError,
            );
        })
        .finally(() => {
          if (active) setSearching(false);
        });
    }, 400);
    return () => {
      clearTimeout(timer);
      active = false;
    };
  }, [searchText, value]);

  function resetSearchResults(): void {
    setSearchResults([]);
    setHighlightedIndex(-1);
    setSearchError("");
    setSearching(false);
  }

  function selectLocation(location: Location): void {
    setSearchText(location.label);
    resetSearchResults();
    setSuggestionsOpen(false);
    onSelect(location);
  }

  function handleSearchChange(event: ChangeEvent<HTMLInputElement>): void {
    resetSearchResults();
    setSuggestionsOpen(true);
    setSearchText(event.target.value);
    if (value || locating || locationError) onClear();
  }

  function handleSearchKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (
      (event.key === "ArrowDown" || event.key === "ArrowUp") &&
      !value &&
      searchResults.length
    ) {
      event.preventDefault();
      setSuggestionsOpen(true);
      setHighlightedIndex((current) =>
        event.key === "ArrowDown"
          ? (current + 1) % searchResults.length
          : current <= 0
            ? searchResults.length - 1
            : current - 1,
      );
    }
    if (
      event.key === "Enter" &&
      suggestionsOpen &&
      searchResults.length &&
      !value
    ) {
      event.preventDefault();
      selectLocation(
        searchResults[highlightedIndex >= 0 ? highlightedIndex : 0],
      );
    }
    if (event.key === "Escape" && suggestionsOpen) {
      event.preventDefault();
      setSuggestionsOpen(false);
      setHighlightedIndex(-1);
    }
  }

  function clearSelectedLocation(): void {
    setSearchText("");
    resetSearchResults();
    setSuggestionsOpen(false);
    onClear();
    document.getElementById(`${target}-search`)?.focus();
  }

  return (
    <fieldset
      className={`location-field location-${target}`}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget))
          setSuggestionsOpen(false);
      }}
    >
      <legend>
        <span className="location-symbol" aria-hidden="true">
          {target === "origin" ? text.originMarker : text.destinationMarker}
        </span>
        {target === "origin" ? text.origin : text.destination}
      </legend>
      <label className="sr-only" htmlFor={`${target}-search`}>
        {target === "origin" ? text.origin : text.destination}:{" "}
        {text.searchLabel}
      </label>
      <div className="search-container">
        <div className="search-row">
          <input
            id={`${target}-search`}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={
              suggestionsOpen && searchResults.length > 0 && !value
            }
            aria-activedescendant={
              suggestionsOpen &&
              !value &&
              highlightedIndex >= 0 &&
              highlightedIndex < searchResults.length
                ? `${target}-option-${highlightedIndex}`
                : undefined
            }
            value={value?.label ?? searchText}
            onFocus={() => {
              if (!value) setSuggestionsOpen(true);
            }}
            onChange={handleSearchChange}
            onKeyDown={handleSearchKeyDown}
            placeholder={text.searchLabel}
            maxLength={100}
            aria-describedby={`${target}-search-status`}
            aria-controls={
              suggestionsOpen && searchResults.length && !value
                ? `${target}-search-results`
                : undefined
            }
            autoComplete="off"
          />
          {value && (
            <button
              className="clear-location"
              type="button"
              aria-label={`${text.clearLocation}: ${target === "origin" ? text.origin : text.destination}`}
              onClick={clearSelectedLocation}
            >
              <span aria-hidden="true">×</span>
            </button>
          )}
        </div>
        <div
          id={`${target}-search-status`}
          role="status"
          className={`search-status${searchError && !isSearching ? " is-error" : ""}`}
        >
          {suggestionsOpen && !value
            ? isSearching
              ? text.searching
              : searchError
            : ""}
        </div>
        {suggestionsOpen && searchResults.length > 0 && !value && (
          <ul
            ref={resultList}
            id={`${target}-search-results`}
            role="listbox"
            className="location-results"
            aria-label={text.searchResults}
          >
            {searchResults.map((location, index) => (
              <li
                id={`${target}-option-${index}`}
                role="option"
                aria-selected={index === highlightedIndex}
                data-option-index={index}
                key={`${location.latitude}-${location.longitude}-${index}`}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setHighlightedIndex(index)}
                onClick={() => selectLocation(location)}
              >
                {location.label}
              </li>
            ))}
          </ul>
        )}
      </div>
      <button
        className="current-location"
        type="button"
        onClick={onLocate}
        disabled={locating}
        aria-label={`${target === "origin" ? text.origin : text.destination}: ${text.currentLocation}`}
      >
        <span aria-hidden="true">⌖</span>{" "}
        {locating ? text.locating : text.currentLocation}
      </button>
      {locationError && (
        <div className="sidebar-alert location-error" role="alert">
          <span className="sidebar-alert-icon" aria-hidden="true">
            !
          </span>
          <p>{locationError}</p>
        </div>
      )}
      <p className="sr-only" aria-live="polite">
        {value ? `${text.selectedLocation}: ${value.label}` : text.noLocation}
      </p>
    </fieldset>
  );
}
