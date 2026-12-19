import { useEffect, useRef, useState } from "react";
import { messages } from "../messages";
import type { Location, LocationTarget } from "../api/locations";

const text = messages.en;

type LocatingByTarget = Record<LocationTarget, boolean>;
type LocationErrorsByTarget = Record<LocationTarget, string>;

export function useDeviceLocation(
  onLocated: (target: LocationTarget, location: Location) => void,
) {
  const [locating, setLocating] = useState<LocatingByTarget>({
    origin: false,
    destination: false,
  });
  const [locationErrors, setLocationErrors] = useState<LocationErrorsByTarget>({
    origin: "",
    destination: "",
  });
  const requestSequence = useRef<Record<LocationTarget, number>>({
    origin: 0,
    destination: 0,
  });
  const onLocatedRef = useRef(onLocated);
  onLocatedRef.current = onLocated;

  useEffect(
    () => () => {
      requestSequence.current.origin += 1;
      requestSequence.current.destination += 1;
    },
    [],
  );

  function invalidateLocation(target: LocationTarget): void {
    requestSequence.current[target] += 1;
    setLocating((current) => ({ ...current, [target]: false }));
    setLocationErrors((current) => ({ ...current, [target]: "" }));
  }

  function locateDevice(target: LocationTarget): void {
    invalidateLocation(target);
    if (!navigator.geolocation) {
      setLocationErrors((current) => ({
        ...current,
        [target]: text.locationUnsupported,
      }));
      return;
    }

    const requestId = requestSequence.current[target];
    setLocating((current) => ({ ...current, [target]: true }));
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (requestId !== requestSequence.current[target]) return;
        setLocating((current) => ({ ...current, [target]: false }));
        onLocatedRef.current(target, {
          latitude: coords.latitude,
          longitude: coords.longitude,
          label: text.currentLocationSelected,
        });
      },
      (error) => {
        if (requestId !== requestSequence.current[target]) return;
        setLocating((current) => ({ ...current, [target]: false }));
        const message =
          error.code === 1
            ? text.locationDenied
            : error.code === 3
              ? text.locationTimedOut
              : text.locationUnavailable;
        setLocationErrors((current) => ({ ...current, [target]: message }));
      },
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 60000 },
    );
  }

  return { locateDevice, invalidateLocation, locating, locationErrors };
}
