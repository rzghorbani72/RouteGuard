import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { searchPlaces, type Place } from "../api/config";
import { colors, shared } from "../theme";

type Props = {
  label: string;
  selected: Place | null;
  onSelect: (place: Place | null) => void;
};

export function PlaceField({ label, selected, onSelect }: Props) {
  const [query, setQuery] = useState(selected?.label ?? "");
  const [results, setResults] = useState<Place[]>([]);
  const [status, setStatus] = useState<"idle" | "searching" | "complete" | "error">("idle");
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState("");
  const coordinatePlace = parseCoordinates(query);
  const revision = useRef(0);

  useEffect(() => {
    const name = query.trim();
    if (selected || name.length < 2 || parseCoordinates(name)) return;

    const controller = new AbortController();
    const requestRevision = revision.current;
    const isCurrent = () => !controller.signal.aborted && requestRevision === revision.current;
    const timer = setTimeout(async () => {
      if (!isCurrent()) return;
      setStatus("searching");
      try {
        const places = await searchPlaces(name, controller.signal);
        if (isCurrent()) {
          setResults(places);
          setStatus("complete");
        }
      } catch (reason) {
        if (isCurrent()) {
          setError(reason instanceof Error ? reason.message : "Place search is unavailable.");
          setStatus("error");
        }
      }
    }, 350);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, selected, retry]);

  function changeQuery(value: string) {
    revision.current++;
    setResults([]);
    setStatus("idle");
    setQuery(value);
    onSelect(null);
  }

  function selectPlace(place: Place) {
    revision.current++;
    setQuery(place.label);
    setResults([]);
    setStatus("idle");
    onSelect(place);
  }

  return (
    <View style={styles.field}>
      <Text style={shared.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        value={selected?.label ?? query}
        onChangeText={changeQuery}
        placeholder="City, place, or lat, lon"
        placeholderTextColor={colors.muted}
        autoCorrect={false}
        returnKeyType="search"
        style={shared.input}
      />
      {selected && (
        <Text style={styles.selected}>Selected · {selected.latitude.toFixed(3)}, {selected.longitude.toFixed(3)}</Text>
      )}
      {!selected && coordinatePlace && (
        <Pressable
          accessibilityRole="button"
          onPress={() => selectPlace(coordinatePlace)}
          style={[styles.suggestion, styles.suggestions]}
        >
          <Text style={shared.body}>Use coordinates {coordinatePlace.label}</Text>
        </Pressable>
      )}
      {!selected && status === "searching" && (
        <View style={styles.searching}>
          <ActivityIndicator size="small" color={colors.green} />
          <Text style={shared.hint}>Searching places…</Text>
        </View>
      )}
      {!selected && status === "complete" && results.length === 0 && (
        <Text accessibilityLiveRegion="polite" style={shared.hint}>No matching places found.</Text>
      )}
      {!selected && status === "error" && (
        <View style={styles.field}>
          <Text accessibilityRole="alert" style={shared.error}>{error}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => setRetry((value) => value + 1)}
            style={styles.suggestion}
          >
            <Text style={styles.selected}>Try again</Text>
          </Pressable>
        </View>
      )}
      {!selected && results.length > 0 && (
        <View style={styles.suggestions}>
          {results.map((place) => (
            <Pressable
              key={`${place.label}-${place.latitude}-${place.longitude}`}
              accessibilityRole="button"
              onPress={() => selectPlace(place)}
              style={({ pressed }) => [styles.suggestion, pressed && shared.pressed]}
            >
              <Text style={shared.body}>{place.label}</Text>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

function parseCoordinates(query: string): Place | null {
  const parts = query.split(",").map((part) => part.trim());
  if (parts.length !== 2 || parts.some((part) => !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(part))) return null;
  const [latitude, longitude] = parts.map(Number);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { label: `${latitude}, ${longitude}`, latitude, longitude };
}

const styles = StyleSheet.create({
  field: { gap: 6 },
  selected: { color: colors.green, fontSize: 13, fontWeight: "600" },
  searching: { flexDirection: "row", alignItems: "center", gap: 8 },
  suggestions: { borderWidth: 1, borderColor: colors.line, borderRadius: 10 },
  suggestion: { minHeight: 48, padding: 12, justifyContent: "center" },
});
