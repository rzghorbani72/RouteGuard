import { useEffect, useRef, useState, type FormEvent } from "react";
import { planTrip, type TripPlan } from "../api/plan";
import { messages } from "../messages";

const text = messages.en;

export function useTripPlanner() {
  const [plan, setPlan] = useState<TripPlan | null>(null);
  const [error, setError] = useState("");
  const [isPlanning, setIsPlanning] = useState(false);
  const [tripLabels, setTripLabels] = useState({ origin: "", destination: "" });
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [forecastHour, setForecastHour] = useState<number | null>(null);
  const activeRequest = useRef<AbortController | null>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);

  useEffect(() => () => activeRequest.current?.abort(), []);
  useEffect(() => {
    if (isPlanning) cancelButton.current?.focus();
    else if (previousFocus.current) {
      previousFocus.current.focus();
      previousFocus.current = null;
    }
  }, [isPlanning]);

  function clearPlan(): void {
    setPlan(null);
    setSelectedRouteId(null);
    setForecastHour(null);
  }

  function cancelPlanning(): void {
    activeRequest.current?.abort();
    activeRequest.current = null;
    setIsPlanning(false);
  }

  async function submitTrip(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (activeRequest.current) return;
    const formData = new FormData(event.currentTarget);
    const coordinateFields = [
      "originLatitude",
      "originLongitude",
      "destinationLatitude",
      "destinationLongitude",
    ];
    if (coordinateFields.some((name) => !formData.get(name))) {
      setError(text.selectBoth);
      return;
    }

    const readNumber = (name: string): number => Number(formData.get(name));
    const controller = new AbortController();
    activeRequest.current = controller;
    setError("");
    clearPlan();
    setTripLabels({
      origin: String(formData.get("originLabel") ?? ""),
      destination: String(formData.get("destinationLabel") ?? ""),
    });
    previousFocus.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setIsPlanning(true);

    try {
      const departure = new Date(String(formData.get("departure")));
      const newPlan = await planTrip(
        {
          origin: {
            latitude: readNumber("originLatitude"),
            longitude: readNumber("originLongitude"),
          },
          destination: {
            latitude: readNumber("destinationLatitude"),
            longitude: readNumber("destinationLongitude"),
          },
          departure_at: departure.toISOString(),
          load_weight_lb: readNumber("weight"),
          sample_interval_miles: readNumber("interval"),
        },
        controller.signal,
      );
      if (!controller.signal.aborted) {
        setSelectedRouteId(
          newPlan.recommended_route_id ?? newPlan.routes[0]?.id ?? null,
        );
        setPlan(newPlan);
      }
    } catch (reason: unknown) {
      if (!controller.signal.aborted) {
        setError(reason instanceof Error ? reason.message : text.unavailable);
      }
    } finally {
      if (activeRequest.current === controller) {
        activeRequest.current = null;
        setIsPlanning(false);
      }
    }
  }

  return {
    plan,
    clearPlan,
    error,
    isPlanning,
    tripLabels,
    selectedRouteId,
    setSelectedRouteId,
    forecastHour,
    setForecastHour,
    cancelButton,
    cancelPlanning,
    submitTrip,
  };
}
