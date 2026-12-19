import type { ReactElement } from "react";
import { LocationPicker } from "./components/LocationPicker";
import { PlanningOverlay } from "./components/PlanningOverlay";
import { RouteResults } from "./components/RouteResults";
import { TripDetailsFields } from "./components/TripDetailsFields";
import { useTripPlanner } from "./hooks/useTripPlanner";
import { messages } from "./messages";
import "./style.css";

const text = messages.en;

export function App(): ReactElement {
  const planner = useTripPlanner();

  return (
    <>
      <main
        className="app-shell"
        inert={planner.isPlanning}
        aria-busy={planner.isPlanning}
      >
        <header className="site-header">
          <a className="brand" href="/" aria-label={text.appName}>
            <span className="brand-mark" aria-hidden="true">
              <svg viewBox="0 0 32 32" fill="none">
                <path
                  d="M16 3 27 7v8c0 7-4.5 11.5-11 14C9.5 26.5 5 22 5 15V7l11-4Z"
                  stroke="currentColor"
                  strokeWidth="1.7"
                />
                <path
                  d="m10.5 19 3.5-7 3 5 2-3 3 5"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
            <span className="brand-copy">
              <strong>{text.appName}</strong>
              <small>{text.brandTagline}</small>
            </span>
          </a>
          <span className="header-note">
            <span aria-hidden="true">✳</span> {text.brandTagline}
          </span>
        </header>

        <aside className="planner-card" aria-labelledby="trip-heading">
          <div className="section-heading">
            <div>
              <h1 id="trip-heading">{text.directions}</h1>
            </div>
          </div>
          <div className="route-notice">
            <span aria-hidden="true">ⓘ</span>
            <p>{text.truckRouteNotice}</p>
          </div>
          <form onSubmit={planner.submitTrip}>
            <LocationPicker
              plan={planner.plan}
              selectedRouteId={planner.selectedRouteId}
              onSelectRoute={planner.setSelectedRouteId}
              forecastHour={planner.forecastHour}
              onLocationsChange={planner.clearPlan}
              actions={
                <>
                  <div className="form-footer">
                    <button
                      className="primary-button"
                      type="submit"
                      disabled={planner.isPlanning}
                    >
                      {planner.isPlanning ? text.loading : text.submit}{" "}
                      <span aria-hidden="true">↗</span>
                    </button>
                  </div>
                  {planner.error && (
                    <div role="alert" className="sidebar-alert">
                      <span className="sidebar-alert-icon" aria-hidden="true">
                        !
                      </span>
                      <p>{planner.error}</p>
                    </div>
                  )}
                </>
              }
            >
              <TripDetailsFields />
            </LocationPicker>
          </form>
        </aside>

        {planner.plan && (
          <RouteResults
            plan={planner.plan}
            selectedRouteId={planner.selectedRouteId}
            onSelectRoute={planner.setSelectedRouteId}
            forecastHour={planner.forecastHour}
            onForecastHour={planner.setForecastHour}
          />
        )}
      </main>

      {planner.isPlanning && (
        <PlanningOverlay
          origin={planner.tripLabels.origin}
          destination={planner.tripLabels.destination}
          cancelButton={planner.cancelButton}
          onCancel={planner.cancelPlanning}
        />
      )}
    </>
  );
}
