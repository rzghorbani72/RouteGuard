import type { RefObject, ReactNode } from "react";
import type { TripPlan } from "../api/plan";
import { messages } from "../messages";
import { LocationField } from "./LocationField";
import type { Location, LocationTarget } from "../api/locations";

const text = messages.en;
const mapRisks = [
  { label: text.riskLabels.low, color: "#16835d", symbol: "●" },
  { label: text.riskLabels.moderate, color: "#b07800", symbol: "◆" },
  { label: text.riskLabels.high, color: "#d85c00", symbol: "▲" },
  { label: text.riskLabels.severe, color: "#cf3030", symbol: "!" },
  { label: text.riskLabels.no_travel, color: "#641c35", symbol: "✕" },
  { label: text.missingWeather, color: "#66757c", symbol: "?" },
];

type Props = {
  origin: Location | null;
  destination: Location | null;
  target: LocationTarget;
  plan: TripPlan | null;
  mapError: boolean;
  container: RefObject<HTMLDivElement | null>;
  children: ReactNode;
  actions: ReactNode;
  locating: Record<LocationTarget, boolean>;
  locationErrors: Record<LocationTarget, string>;
  onLocate: (target: LocationTarget) => void;
  onClear: (target: LocationTarget) => void;
  onSelect: (target: LocationTarget, location: Location) => void;
  onTargetChange: (target: LocationTarget) => void;
};

export function LocationPickerView({
  origin,
  destination,
  target,
  plan,
  mapError,
  container,
  children,
  actions,
  locating,
  locationErrors,
  onLocate,
  onClear,
  onSelect,
  onTargetChange,
}: Props) {
  return (
    <>
      <div className="trip-input-grid">
        <div className="trip-input-panel route-input-panel">
          <p className="form-kicker panel-kicker">{text.routeSection}</p>
          <div className="coordinate-grid">
            <LocationField
              target="origin"
              value={origin}
              locating={locating.origin}
              locationError={locationErrors.origin}
              onLocate={() => onLocate("origin")}
              onClear={() => onClear("origin")}
              onSelect={(location) => onSelect("origin", location)}
            />
            <LocationField
              target="destination"
              value={destination}
              locating={locating.destination}
              locationError={locationErrors.destination}
              onLocate={() => onLocate("destination")}
              onClear={() => onClear("destination")}
              onSelect={(location) => onSelect("destination", location)}
            />
          </div>
        </div>
        <div className="trip-input-panel details-input-panel">{children}</div>
      </div>
      <input
        type="hidden"
        name="originLatitude"
        value={origin?.latitude ?? ""}
      />
      <input type="hidden" name="originLabel" value={origin?.label ?? ""} />
      <input
        type="hidden"
        name="originLongitude"
        value={origin?.longitude ?? ""}
      />
      <input
        type="hidden"
        name="destinationLatitude"
        value={destination?.latitude ?? ""}
      />
      <input
        type="hidden"
        name="destinationLabel"
        value={destination?.label ?? ""}
      />
      <input
        type="hidden"
        name="destinationLongitude"
        value={destination?.longitude ?? ""}
      />
      {actions}
      <div className="map-heading">
        <div>
          <p className="form-kicker">{text.mapSection}</p>
          <p>{text.mapHint}</p>
        </div>
        <div className="map-target">
          <button
            type="button"
            aria-pressed={target === "origin"}
            onClick={() => onTargetChange("origin")}
          >
            {text.pickOrigin}
          </button>
          <button
            type="button"
            aria-pressed={target === "destination"}
            onClick={() => onTargetChange("destination")}
          >
            {text.pickDestination}
          </button>
        </div>
      </div>
      {mapError && (
        <div className="sidebar-alert map-error" role="alert">
          <span className="sidebar-alert-icon" aria-hidden="true">
            !
          </span>
          <p>{text.pickerMapError}</p>
        </div>
      )}
      <div
        className="route-map"
        ref={container}
        aria-label={text.pickerMapLabel}
      />
      {plan && (
        <div className="map-risk-legend" aria-label={text.mapRiskLegend}>
          <strong>{text.mapRiskLegend}</strong>
          {mapRisks.map(({ label, color, symbol }) => (
            <span key={label}>
              <i style={{ color }} aria-hidden="true">
                {symbol}
              </i>
              {label}
            </span>
          ))}
        </div>
      )}
      <div className="map-caption">
        <span>{plan ? text.mapHelp : text.pickHelp}</span>
        <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">
          {text.geocodingAttribution} ↗
        </a>
      </div>
    </>
  );
}
