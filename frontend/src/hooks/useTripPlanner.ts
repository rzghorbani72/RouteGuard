import { useEffect, useRef, useState, type FormEvent } from "react";
import { planTrip, type TripPlan } from "../api/plan";
import { messages } from "../messages";

const text = messages.en;

export function useTripPlanner() {
  const [result, setResult] = useState<TripPlan | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [tripLabels, setTripLabels] = useState({ origin: "", destination: "" });
  const [selectedRoute, setSelectedRoute] = useState<string | null>(null);
  const [forecastHour, setForecastHour] = useState<number | null>(null);
  const activeRequest = useRef<AbortController | null>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);

  useEffect(() => () => activeRequest.current?.abort(), []);
  useEffect(() => {
    if (loading) cancelButton.current?.focus();
    else if (previousFocus.current) {
      previousFocus.current.focus();
      previousFocus.current = null;
    }
  }, [loading]);

  function cancelPlanning(): void {
    activeRequest.current?.abort();
    activeRequest.current = null;
    setLoading(false);
  }

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (activeRequest.current) return;
    const data = new FormData(event.currentTarget);
    const coordinates = [
      "originLatitude",
      "originLongitude",
      "destinationLatitude",
      "destinationLongitude",
    ];
    if (coordinates.some((name) => data.get(name) === "")) {
      setError(text.selectBoth);
      return;
    }

    const value = (name: string): number => Number(data.get(name));
    const controller = new AbortController();
    activeRequest.current = controller;
    setError("");
    setResult(null);
    setSelectedRoute(null);
    setForecastHour(null);
    setTripLabels({
      origin: String(data.get("originLabel") ?? ""),
      destination: String(data.get("destinationLabel") ?? ""),
    });
    previousFocus.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setLoading(true);

    try {
      const departure = new Date(String(data.get("departure")));
      const plan = await planTrip(
        {
          origin: {
            latitude: value("originLatitude"),
            longitude: value("originLongitude"),
          },
          destination: {
            latitude: value("destinationLatitude"),
            longitude: value("destinationLongitude"),
          },
          departure_at: departure.toISOString(),
          load_weight_lb: value("weight"),
          sample_interval_miles: value("interval"),
        },
        controller.signal,
      );
      if (!controller.signal.aborted) {
        setSelectedRoute(plan.recommended_route_id ?? plan.routes[0]?.id ?? null);
        setResult(plan);
      }
    } catch (reason: unknown) {
      if (!controller.signal.aborted) {
        setError(reason instanceof Error ? reason.message : text.unavailable);
      }
    } finally {
      if (activeRequest.current === controller) {
        activeRequest.current = null;
        setLoading(false);
      }
    }
  }

  return {
    result,
    setResult,
    error,
    loading,
    tripLabels,
    selectedRoute,
    setSelectedRoute,
    forecastHour,
    setForecastHour,
    cancelButton,
    cancelPlanning,
    submit,
  };
}
