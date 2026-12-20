import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  Pressable,
  View,
} from "react-native";
import MapView, { Marker, Polyline } from "react-native-maps";
import { planTrip, type Checkpoint, type TripPlan } from "./src/api/plan";
import { searchPlaces, type Place } from "./src/api/config";

type PointInput = { latitude: string; longitude: string };
const initialPoint: PointInput = { latitude: "", longitude: "" };
const colors = { ink: "#122b2a", muted: "#627572", green: "#137c67", bg: "#f4f7f4", line: "#dce6e0" };

function Field({ label, value, onChangeText, placeholder, numeric = false }: {
  label: string; value: string; onChangeText: (value: string) => void; placeholder: string; numeric?: boolean;
}) {
  return <View style={styles.field}><Text style={styles.label}>{label}</Text><TextInput
    accessibilityLabel={label} value={value} onChangeText={onChangeText} placeholder={placeholder}
    keyboardType={numeric ? "decimal-pad" : "default"} style={styles.input} placeholderTextColor="#91a09c"
  /></View>;
}

function PlaceField({ label, value, onChangeText, onSelect }: {
  label: string; value: string; onChangeText: (value: string) => void; onSelect: (place: Place) => void;
}) {
  const [results, setResults] = useState<Place[]>([]);
  const [searching, setSearching] = useState(false);
  useEffect(() => {
    const query = value.trim();
    if (query.length < 2) { setResults([]); return; }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setSearching(true);
      void searchPlaces(query, controller.signal).then(setResults).catch(() => setResults([])).finally(() => setSearching(false));
    }, 350);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [value]);
  return <View style={styles.field}>
    <Text style={styles.label}>{label}</Text>
    <TextInput accessibilityLabel={label} value={value} onChangeText={onChangeText} placeholder="Search a city or place" style={styles.input} placeholderTextColor="#91a09c" />
    {searching && <Text style={styles.searchHint}>Searching places…</Text>}
    {results.length > 0 && <View style={styles.suggestions}>{results.map((place) => <Pressable key={`${place.label}-${place.latitude}`} onPress={() => { onSelect(place); setResults([]); }} style={styles.suggestion}><Text style={styles.suggestionText}>{place.label}</Text></Pressable>)}</View>}
  </View>;
}

function RouteCard({ route, index, recommended, selected, onSelect }: { route: TripPlan["routes"][number]; index: number; recommended: boolean; selected: boolean; onSelect: () => void }) {
  const minutes = Math.round(route.duration_seconds / 60);
  const hours = Math.floor(minutes / 60);
  const severe = route.miles_by_risk.severe ?? 0;
  const high = route.miles_by_risk.high ?? 0;
  const noTravel = route.miles_by_risk.no_travel ?? 0;
  return <Pressable accessibilityRole="button" accessibilityLabel={`Select route ${index + 1}`} onPress={onSelect} style={[styles.routeCard, selected && styles.routeSelected]}>
    <View style={styles.routeTop}><Text style={styles.routeName}>Route {index + 1}</Text>{recommended && <Text style={styles.recommended}>RECOMMENDED</Text>}</View>
    <Text style={styles.routeStats}>{Math.round(route.distance_miles)} mi  ·  {hours}h {minutes % 60}m</Text>
    <View style={styles.riskRow}><Text style={styles.riskText}>Severe {severe.toFixed(0)} mi</Text><Text style={styles.riskText}>High {high.toFixed(0)} mi</Text><Text style={[styles.riskText, noTravel > 0 && styles.danger]}>No travel {noTravel.toFixed(0)} mi</Text></View>
    <Text style={styles.checkpoints}>{route.checkpoints.length} weather checkpoints · {route.eligible ? "Eligible" : "Not eligible"}</Text>
  </Pressable>;
}

export default function App() {
  const [origin, setOrigin] = useState<PointInput>(initialPoint);
  const [destination, setDestination] = useState<PointInput>(initialPoint);
  const [originLabel, setOriginLabel] = useState("");
  const [destinationLabel, setDestinationLabel] = useState("");
  const [departure, setDeparture] = useState(new Date(Date.now() + 60 * 60_000).toISOString().slice(0, 16));
  const [weight, setWeight] = useState("35000");
  const [interval, setInterval] = useState("25");
  const [plan, setPlan] = useState<TripPlan | null>(null);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [forecastHour, setForecastHour] = useState(0);
  const [selectedCheckpoint, setSelectedCheckpoint] = useState<Checkpoint | null>(null);

  async function submit() {
    setError(""); setPlan(null);
    const numbers = [origin.latitude, origin.longitude, destination.latitude, destination.longitude, weight, interval].map(Number);
    if (numbers.some((value) => !Number.isFinite(value)) || origin.latitude.trim() === "" || origin.longitude.trim() === "" || destination.latitude.trim() === "" || destination.longitude.trim() === "") {
      setError("Enter valid latitude and longitude for both locations, plus numeric trip details."); return;
    }
    if (Math.abs(numbers[0]) > 90 || Math.abs(numbers[2]) > 90 || Math.abs(numbers[1]) > 180 || Math.abs(numbers[3]) > 180) { setError("Latitude must be between −90 and 90; longitude must be between −180 and 180."); return; }
    if (![10, 25, 50].includes(numbers[5])) { setError("Checkpoint interval must be 10, 25, or 50 miles."); return; }
    if (numbers[4] < 0) { setError("Cargo weight cannot be negative."); return; }
    if (numbers[0] === numbers[2] && numbers[1] === numbers[3]) { setError("Origin and destination must be different."); return; }
    const departureDate = new Date(departure);
    if (!Number.isFinite(departureDate.getTime()) || departureDate.getTime() <= Date.now()) { setError("Choose a departure time in the future."); return; }
    const controller = new AbortController(); setLoading(true);
    try {
      const result = await planTrip({ origin: { latitude: numbers[0], longitude: numbers[1] }, destination: { latitude: numbers[2], longitude: numbers[3] }, departure_at: departureDate.toISOString(), load_weight_lb: numbers[4], sample_interval_miles: numbers[5] }, controller.signal);
      setPlan(result); setSelectedRouteId(result.recommended_route_id ?? result.routes[0]?.id ?? null); setForecastHour(0); setSelectedCheckpoint(null);
    } catch (reason: unknown) { setError(reason instanceof Error ? reason.message : "Unable to plan this trip."); }
    finally { setLoading(false); }
  }

  return <SafeAreaView style={styles.safe}><StatusBar style="dark" /><KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.brandRow}><View style={styles.brandMark}><Text style={styles.brandMarkText}>R</Text></View><View><Text style={styles.brand}>RouteGuard</Text><Text style={styles.tagline}>Weather-aware truck routing</Text></View></View>
      <Text style={styles.title}>Plan a safer trip</Text><Text style={styles.intro}>Compare route weather, cargo risk, and travel time before departure.</Text>
      <View style={styles.panel}><Text style={styles.section}>Trip locations</Text>
        <PlaceField label="Origin" value={originLabel} onChangeText={(label) => { setOriginLabel(label); setOrigin(initialPoint); }} onSelect={(place) => { setOrigin({ latitude: String(place.latitude), longitude: String(place.longitude) }); setOriginLabel(place.label); }} />
        <PlaceField label="Destination" value={destinationLabel} onChangeText={(label) => { setDestinationLabel(label); setDestination(initialPoint); }} onSelect={(place) => { setDestination({ latitude: String(place.latitude), longitude: String(place.longitude) }); setDestinationLabel(place.label); }} />
        <Field label="Departure (local time)" value={departure} onChangeText={setDeparture} placeholder="YYYY-MM-DDTHH:mm" />
        <View style={styles.inline}><Field label="Cargo weight (lb)" value={weight} onChangeText={setWeight} placeholder="35000" numeric /><Field label="Checkpoint interval (mi)" value={interval} onChangeText={setInterval} placeholder="25" numeric /></View>
        <Text style={styles.helper}>Use 10, 25, or 50 miles. Coordinates are used for this first mobile version.</Text>
        <Pressable accessibilityRole="button" onPress={submit} disabled={loading} style={({ pressed }) => [styles.button, pressed && styles.buttonPressed, loading && styles.buttonDisabled]}>{loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Compare routes  ↗</Text>}</Pressable>
        {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      </View>
      {!!plan && <View style={styles.results}><Text style={styles.resultsTitle}>{plan.routes.length} route{plan.routes.length === 1 ? "" : "s"} found</Text>
        <MapView style={styles.map} initialRegion={{ latitude: (Number(origin.latitude) + Number(destination.latitude)) / 2, longitude: (Number(origin.longitude) + Number(destination.longitude)) / 2, latitudeDelta: Math.max(2, Math.abs(Number(destination.latitude) - Number(origin.latitude)) * 1.8), longitudeDelta: Math.max(2, Math.abs(Number(destination.longitude) - Number(origin.longitude)) * 1.8) }}>
          {plan.routes.map((route, index) => <Polyline key={route.id} coordinates={route.geometry.coordinates.map(([longitude, latitude]) => ({ latitude, longitude }))} onPress={() => { setSelectedRouteId(route.id); setSelectedCheckpoint(null); }} strokeColor={route.id === selectedRouteId ? "#137c67" : ["#6578b8", "#c3813a"][index % 2]} strokeWidth={route.id === selectedRouteId ? 5 : 3} />)}
          <Marker coordinate={{ latitude: Number(origin.latitude), longitude: Number(origin.longitude) }} title={`Origin · ${originLabel}`} pinColor="#137c67" />
          <Marker coordinate={{ latitude: Number(destination.latitude), longitude: Number(destination.longitude) }} title={`Destination · ${destinationLabel}`} pinColor="#be5148" />
          {(plan.routes.find((route) => route.id === selectedRouteId)?.checkpoints ?? []).map((checkpoint, index) => <Marker key={`${checkpoint.distance_miles}-${index}`} coordinate={{ latitude: checkpoint.latitude, longitude: checkpoint.longitude }} title={`Mile ${checkpoint.distance_miles.toFixed(0)} · ${checkpoint.risk ?? "Unassessed"}`} onPress={() => setSelectedCheckpoint(checkpoint)} pinColor={riskColor(checkpoint.risk)} />)}
        </MapView>
        <View style={styles.forecastBar}><Text style={styles.forecastTitle}>Forecast snapshot</Text><View style={styles.forecastControls}><Pressable accessibilityLabel="Previous forecast hour" onPress={() => setForecastHour((hour) => Math.max(0, hour - 1))} style={styles.hourButton}><Text style={styles.hourButtonText}>−</Text></Pressable><Text style={styles.hourLabel}>{forecastHour} hours after departure</Text><Pressable accessibilityLabel="Next forecast hour" onPress={() => setForecastHour((hour) => Math.min(48, hour + 1))} style={styles.hourButton}><Text style={styles.hourButtonText}>+</Text></Pressable></View></View>
        {selectedCheckpoint && <CheckpointCard checkpoint={selectedCheckpoint} forecastHour={forecastHour} />}
        {plan.routes.map((route, index) => <RouteCard key={route.id} route={route} index={index} recommended={route.id === plan.recommended_route_id} selected={route.id === selectedRouteId} onSelect={() => { setSelectedRouteId(route.id); setSelectedCheckpoint(null); }} />)}{plan.recommended_route_id === null && <Text style={styles.notice}>No route can be recommended with the available weather data and conditions.</Text>}{plan.limitations.map((item) => <Text key={item} style={styles.notice}>• {item}</Text>)}</View>}
      <Text style={styles.footer}>Routes use standard driving profiles. Verify truck restrictions before departure.</Text>
    </ScrollView>
  </KeyboardAvoidingView></SafeAreaView>;
}

function riskColor(risk: string | null): string { return ({ low: "#1c9a72", moderate: "#d2a72f", high: "#e17d37", severe: "#c94b42", no_travel: "#772f37" } as Record<string, string>)[risk ?? ""] ?? "#72817d"; }

function CheckpointCard({ checkpoint, forecastHour }: { checkpoint: Checkpoint; forecastHour: number }) {
  const snapshot = checkpoint.forecast[Math.min(forecastHour, checkpoint.forecast.length - 1)] ?? checkpoint;
  return <View style={styles.checkpointCard}><View style={styles.checkpointTop}><Text style={styles.checkpointTitle}>Mile {checkpoint.distance_miles.toFixed(0)}</Text><Text style={[styles.checkpointRisk, { color: riskColor(snapshot.risk) }]}>{(snapshot.risk ?? "Unassessed").replaceAll("_", " ")}</Text></View>
    <Text style={styles.checkpointMeta}>ETA {new Date(checkpoint.eta).toLocaleString()}</Text>
    <Text style={styles.checkpointWeather}>Wind {snapshot.weather.wind_mph === null ? "—" : `${snapshot.weather.wind_mph.toFixed(0)} mph`}  ·  Rain {snapshot.weather.rain_in_per_hour === null ? "—" : `${snapshot.weather.rain_in_per_hour.toFixed(2)} in/hr`}</Text>
    <Text style={styles.checkpointWeather}>Snow {snapshot.weather.snow_in_per_hour === null ? "—" : `${snapshot.weather.snow_in_per_hour.toFixed(2)} in/hr`}  ·  Visibility {snapshot.weather.visibility_m === null ? "—" : `${(snapshot.weather.visibility_m / 1609).toFixed(1)} mi`}</Text>
  </View>;
}

const styles = StyleSheet.create({ safe: { flex: 1, backgroundColor: colors.bg }, flex: { flex: 1 }, content: { padding: 20, paddingBottom: 36, maxWidth: 680, width: "100%", alignSelf: "center" }, brandRow: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 28 }, brandMark: { width: 42, height: 42, borderRadius: 14, backgroundColor: colors.green, alignItems: "center", justifyContent: "center" }, brandMarkText: { color: "white", fontSize: 22, fontWeight: "800" }, brand: { color: colors.ink, fontSize: 18, fontWeight: "800" }, tagline: { color: colors.muted, fontSize: 12, marginTop: 2 }, title: { color: colors.ink, fontSize: 30, fontWeight: "800", letterSpacing: -0.5 }, intro: { color: colors.muted, fontSize: 15, lineHeight: 22, marginTop: 7, marginBottom: 20 }, panel: { padding: 18, borderRadius: 20, backgroundColor: "#fff", borderWidth: 1, borderColor: colors.line }, section: { color: colors.ink, fontSize: 14, fontWeight: "700", marginTop: 6, marginBottom: 9 }, inline: { flexDirection: "row", gap: 10 }, field: { flex: 1, marginBottom: 13 }, label: { color: colors.muted, fontSize: 12, fontWeight: "600", marginBottom: 6 }, input: { height: 46, borderRadius: 11, borderWidth: 1, borderColor: colors.line, paddingHorizontal: 12, color: colors.ink, backgroundColor: "#fbfcfb", fontSize: 15 }, searchHint: { color: colors.muted, fontSize: 12, padding: 8 }, suggestions: { borderWidth: 1, borderColor: colors.line, borderRadius: 10, overflow: "hidden", marginTop: 4 }, suggestion: { paddingHorizontal: 11, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.line }, suggestionText: { color: colors.ink, fontSize: 13 }, helper: { color: colors.muted, fontSize: 12, lineHeight: 17, marginTop: -1, marginBottom: 15 }, button: { minHeight: 50, borderRadius: 12, backgroundColor: colors.green, alignItems: "center", justifyContent: "center" }, buttonPressed: { opacity: 0.88 }, buttonDisabled: { opacity: 0.65 }, buttonText: { color: "#fff", fontSize: 15, fontWeight: "700" }, error: { marginTop: 12, color: "#a52828", fontSize: 13, lineHeight: 19 }, results: { marginTop: 23 }, resultsTitle: { color: colors.ink, fontWeight: "800", fontSize: 20, marginBottom: 10 }, map: { height: 280, borderRadius: 16, marginBottom: 12 }, forecastBar: { backgroundColor: "#fff", padding: 14, borderRadius: 14, borderWidth: 1, borderColor: colors.line, marginBottom: 10 }, forecastTitle: { fontWeight: "700", color: colors.ink, fontSize: 13 }, forecastControls: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 8 }, hourButton: { width: 36, height: 34, borderRadius: 9, backgroundColor: colors.bg, alignItems: "center", justifyContent: "center" }, hourButtonText: { color: colors.green, fontSize: 20, fontWeight: "700" }, hourLabel: { color: colors.ink, fontSize: 13, fontWeight: "600" }, checkpointCard: { backgroundColor: "#fff", borderColor: colors.line, borderWidth: 1, padding: 14, borderRadius: 14, marginBottom: 10 }, checkpointTop: { flexDirection: "row", justifyContent: "space-between" }, checkpointTitle: { color: colors.ink, fontSize: 14, fontWeight: "800" }, checkpointRisk: { fontSize: 12, fontWeight: "800", textTransform: "capitalize" }, checkpointMeta: { color: colors.muted, fontSize: 12, marginTop: 7 }, checkpointWeather: { color: colors.ink, fontSize: 12, marginTop: 7 }, routeCard: { padding: 16, borderRadius: 16, backgroundColor: "#fff", borderWidth: 1, borderColor: colors.line, marginBottom: 10 }, routeSelected: { borderColor: colors.green, borderWidth: 2 }, routeTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" }, routeName: { color: colors.ink, fontSize: 16, fontWeight: "800" }, recommended: { color: colors.green, fontSize: 10, letterSpacing: 0.5, fontWeight: "800" }, routeStats: { color: colors.ink, fontSize: 16, fontWeight: "600", marginTop: 8 }, riskRow: { flexDirection: "row", flexWrap: "wrap", gap: 12, marginTop: 12 }, riskText: { color: colors.muted, fontSize: 12, fontWeight: "600" }, danger: { color: "#ab3834" }, checkpoints: { color: colors.muted, fontSize: 12, marginTop: 10 }, notice: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 9 }, footer: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 22, textAlign: "center" } });
