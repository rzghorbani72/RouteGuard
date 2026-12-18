import { useEffect, useRef, useState } from "react";
import { messages } from "../messages";
import type { Location, Target } from "../components/LocationField";

const text = messages.en;

type StatusByTarget = Record<Target, boolean>;
type ErrorByTarget = Record<Target, string>;

export function useDeviceLocation(onLocated: (target: Target, location: Location) => void) {
  const [locating, setLocating] = useState<StatusByTarget>({ origin: false, destination: false });
  const [locationErrors, setLocationErrors] = useState<ErrorByTarget>({ origin: "", destination: "" });
  const sequence = useRef<Record<Target, number>>({ origin: 0, destination: 0 });
  const onLocatedRef = useRef(onLocated);
  onLocatedRef.current = onLocated;

  useEffect(() => () => {
    sequence.current.origin += 1;
    sequence.current.destination += 1;
  }, []);

  function invalidateLocation(target: Target): void {
    sequence.current[target] += 1;
    setLocating((current) => ({ ...current, [target]: false }));
    setLocationErrors((current) => ({ ...current, [target]: "" }));
  }

  function locate(target: Target): void {
    invalidateLocation(target);
    if (!navigator.geolocation) {
      setLocationErrors((current) => ({ ...current, [target]: text.locationUnsupported }));
      return;
    }

    const requestId = sequence.current[target];
    setLocating((current) => ({ ...current, [target]: true }));
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (requestId !== sequence.current[target]) return;
        setLocating((current) => ({ ...current, [target]: false }));
        onLocatedRef.current(target, {
          latitude: coords.latitude,
          longitude: coords.longitude,
          label: text.currentLocationSelected,
        });
      },
      (error) => {
        if (requestId !== sequence.current[target]) return;
        setLocating((current) => ({ ...current, [target]: false }));
        const message = error.code === 1
          ? text.locationDenied
          : error.code === 3
            ? text.locationTimedOut
            : text.locationUnavailable;
        setLocationErrors((current) => ({ ...current, [target]: message }));
      },
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 60000 },
    );
  }

  return { locate, invalidateLocation, locating, locationErrors };
}
