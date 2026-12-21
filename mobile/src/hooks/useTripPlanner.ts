import { useEffect, useRef, useState } from "react";
import type { Place } from "../api/config";
import { planTrip, type TripPlan } from "../api/plan";

export type TripInput = {
  origin: Place;
  destination: Place;
  departure: Date;
  weight: number;
  interval: number;
};

export function useTripPlanner() {
  const [result, setResult] = useState<{ trip: TripInput; plan: TripPlan } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const activeRequest = useRef<AbortController | null>(null);

  useEffect(() => () => activeRequest.current?.abort(), []);

  function cancel() {
    activeRequest.current?.abort();
    activeRequest.current = null;
    setLoading(false);
  }

  async function submit(trip: TripInput) {
    if (activeRequest.current) return;
    const controller = new AbortController();
    activeRequest.current = controller;
    setError("");
    setLoading(true);
    try {
      const plan = await planTrip({
        origin: { latitude: trip.origin.latitude, longitude: trip.origin.longitude },
        destination: { latitude: trip.destination.latitude, longitude: trip.destination.longitude },
        departure_at: trip.departure.toISOString(),
        load_weight_lb: trip.weight,
        sample_interval_miles: trip.interval,
      }, controller.signal);
      if (!controller.signal.aborted) setResult({ trip, plan });
    } catch (reason) {
      if (!controller.signal.aborted) {
        setError(reason instanceof Error ? reason.message : "Unable to plan this trip.");
      }
    } finally {
      if (activeRequest.current === controller) {
        activeRequest.current = null;
        setLoading(false);
      }
    }
  }

  function edit() {
    setResult(null);
    setError("");
  }

  return { result, loading, error, submit, cancel, edit };
}
