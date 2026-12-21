import { useEffect, useState } from "react";
import {
  ActivityIndicator, BackHandler, Keyboard, KeyboardAvoidingView, Platform, Pressable,
  ScrollView, StyleSheet, Text, TextInput, View,
} from "react-native";
import type { Place } from "../api/config";
import { DepartureField } from "../components/DepartureField";
import { PlaceField } from "../components/PlaceField";
import type { TripInput } from "../hooks/useTripPlanner";
import { colors, shared } from "../theme";

type Props = {
  initialTrip: TripInput | null;
  loading: boolean;
  error: string;
  onSubmit: (trip: TripInput) => void;
  onCancel: () => void;
};

const intervals = [10, 25, 50] as const;

export function TripForm({ initialTrip, loading, error, onSubmit, onCancel }: Props) {
  const [origin, setOrigin] = useState<Place | null>(initialTrip?.origin ?? null);
  const [destination, setDestination] = useState<Place | null>(initialTrip?.destination ?? null);
  const [departure, setDeparture] = useState(() => {
    if (initialTrip) return initialTrip.departure;
    const date = new Date(Date.now() + 60 * 60_000);
    date.setSeconds(0, 0);
    return date;
  });
  const [weight, setWeight] = useState(String(initialTrip?.weight ?? 35000));
  const [interval, setInterval] = useState(initialTrip?.interval ?? 25);
  const [validationError, setValidationError] = useState("");

  useEffect(() => {
    if (!loading) return;
    const listener = BackHandler.addEventListener("hardwareBackPress", () => {
      onCancel();
      return true;
    });
    return () => listener.remove();
  }, [loading, onCancel]);

  function submit() {
    const cargoWeight = Number(weight);
    if (!origin || !destination) {
      setValidationError("Select both an origin and a destination.");
      return;
    }
    if (origin.latitude === destination.latitude && origin.longitude === destination.longitude) {
      setValidationError("Origin and destination must be different.");
      return;
    }
    if (!Number.isFinite(departure.getTime()) || departure.getTime() <= Date.now()) {
      setValidationError("Choose a departure time in the future.");
      return;
    }
    if (!weight.trim() || !Number.isFinite(cargoWeight) || cargoWeight < 0) {
      setValidationError("Enter a non-negative cargo weight.");
      return;
    }
    setValidationError("");
    Keyboard.dismiss();
    onSubmit({ origin, destination, departure, weight: cargoWeight, interval });
  }

  return (
    <KeyboardAvoidingView style={shared.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={shared.content} keyboardShouldPersistTaps="handled">
        <View style={styles.brand}>
          <View style={styles.brandMark}><Text style={styles.brandLetter}>R</Text></View>
          <Text style={shared.heading}>RouteGuard</Text>
        </View>
        <View style={styles.group}>
          <Text accessibilityRole="header" style={shared.title}>Plan a trip</Text>
          <Text style={shared.hint}>Compare forecast weather and travel time along your route.</Text>
        </View>
        <View style={shared.panel} pointerEvents={loading ? "none" : "auto"} accessibilityElementsHidden={loading} importantForAccessibility={loading ? "no-hide-descendants" : "auto"}>
          <Text accessibilityRole="header" style={shared.heading}>Your route</Text>
          <PlaceField label="Origin" selected={origin} onSelect={setOrigin} />
          <PlaceField label="Destination" selected={destination} onSelect={setDestination} />
          <Text style={shared.hint}>Place search by Open-Meteo</Text>
        </View>
        <View style={shared.panel} pointerEvents={loading ? "none" : "auto"} accessibilityElementsHidden={loading} importantForAccessibility={loading ? "no-hide-descendants" : "auto"}>
          <Text accessibilityRole="header" style={shared.heading}>Trip details</Text>
          <DepartureField value={departure} onChange={setDeparture} />
          <View style={styles.group}>
            <Text style={shared.label}>Cargo weight (lb)</Text>
            <TextInput accessibilityLabel="Cargo weight in pounds" value={weight} onChangeText={setWeight} keyboardType="decimal-pad" style={shared.input} />
          </View>
          <View style={styles.group}>
            <Text style={shared.label}>Checkpoint interval</Text>
            <View style={styles.options}>
              {intervals.map((miles) => (
                <Pressable
                  key={miles}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: interval === miles }}
                  onPress={() => setInterval(miles)}
                  style={[styles.option, interval === miles && styles.activeOption]}
                >
                  <Text style={[shared.label, interval === miles && styles.activeText]}>{miles} mi</Text>
                </Pressable>
              ))}
            </View>
          </View>
        </View>
        {!!(validationError || error) && <Text accessibilityRole="alert" style={shared.error}>{validationError || error}</Text>}
        {loading ? (
          <View style={shared.panel} accessibilityLiveRegion="polite">
            <ActivityIndicator color={colors.green} />
            <Text style={shared.body}>Finding routes and checking checkpoint weather…</Text>
            <Pressable accessibilityRole="button" onPress={onCancel} style={styles.cancel}>
              <Text style={shared.label}>Cancel planning</Text>
            </Pressable>
          </View>
        ) : (
          <Pressable accessibilityRole="button" onPress={submit} style={({ pressed }) => [shared.button, pressed && shared.pressed]}>
            <Text style={shared.buttonText}>Compare routes</Text>
          </Pressable>
        )}
        <Text style={shared.hint}>Routes use standard driving profiles. Verify truck restrictions before departure.</Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  brand: { flexDirection: "row", alignItems: "center", gap: 10 },
  brandMark: { width: 40, height: 40, borderRadius: 12, backgroundColor: colors.green, alignItems: "center", justifyContent: "center" },
  brandLetter: { color: "#fff", fontSize: 22, fontWeight: "800" },
  group: { gap: 6 },
  options: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  option: { flexGrow: 1, minHeight: 48, borderWidth: 1, borderColor: colors.line, borderRadius: 10, alignItems: "center", justifyContent: "center", padding: 8 },
  activeOption: { backgroundColor: colors.green, borderColor: colors.green },
  activeText: { color: "#fff" },
  cancel: { minHeight: 48, justifyContent: "center", alignItems: "center", borderWidth: 1, borderColor: colors.line, borderRadius: 10 },
});
