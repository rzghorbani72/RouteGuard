import { StatusBar } from "expo-status-bar";
import { useState } from "react";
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
import { planTrip, type TripPlan } from "./src/api/plan";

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

function RouteCard({ route, index, recommended }: { route: TripPlan["routes"][number]; index: number; recommended: boolean }) {
  const minutes = Math.round(route.duration_seconds / 60);
  const hours = Math.floor(minutes / 60);
  const severe = route.miles_by_risk.severe ?? 0;
  const high = route.miles_by_risk.high ?? 0;
  const noTravel = route.miles_by_risk.no_travel ?? 0;
  return <View style={styles.routeCard}>
    <View style={styles.routeTop}><Text style={styles.routeName}>Route {index + 1}</Text>{recommended && <Text style={styles.recommended}>RECOMMENDED</Text>}</View>
    <Text style={styles.routeStats}>{Math.round(route.distance_miles)} mi  ·  {hours}h {minutes % 60}m</Text>
    <View style={styles.riskRow}><Text style={styles.riskText}>Severe {severe.toFixed(0)} mi</Text><Text style={styles.riskText}>High {high.toFixed(0)} mi</Text><Text style={[styles.riskText, noTravel > 0 && styles.danger]}>No travel {noTravel.toFixed(0)} mi</Text></View>
    <Text style={styles.checkpoints}>{route.checkpoints.length} weather checkpoints · {route.eligible ? "Eligible" : "Not eligible"}</Text>
  </View>;
}

export default function App() {
  const [origin, setOrigin] = useState<PointInput>(initialPoint);
  const [destination, setDestination] = useState<PointInput>(initialPoint);
  const [departure, setDeparture] = useState(new Date(Date.now() + 60 * 60_000).toISOString().slice(0, 16));
  const [weight, setWeight] = useState("35000");
  const [interval, setInterval] = useState("25");
  const [plan, setPlan] = useState<TripPlan | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit() {
    setError(""); setPlan(null);
    const numbers = [origin.latitude, origin.longitude, destination.latitude, destination.longitude, weight, interval].map(Number);
    if (numbers.some((value) => !Number.isFinite(value)) || !origin.latitude || !origin.longitude || !destination.latitude || !destination.longitude) {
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
      setPlan(result);
    } catch (reason: unknown) { setError(reason instanceof Error ? reason.message : "Unable to plan this trip."); }
    finally { setLoading(false); }
  }

  return <SafeAreaView style={styles.safe}><StatusBar style="dark" /><KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.brandRow}><View style={styles.brandMark}><Text style={styles.brandMarkText}>R</Text></View><View><Text style={styles.brand}>RouteGuard</Text><Text style={styles.tagline}>Weather-aware truck routing</Text></View></View>
      <Text style={styles.title}>Plan a safer trip</Text><Text style={styles.intro}>Compare route weather, cargo risk, and travel time before departure.</Text>
      <View style={styles.panel}><Text style={styles.section}>Origin coordinates</Text><View style={styles.inline}><Field label="Latitude" value={origin.latitude} onChangeText={(latitude) => setOrigin({ ...origin, latitude })} placeholder="41.8781" numeric /><Field label="Longitude" value={origin.longitude} onChangeText={(longitude) => setOrigin({ ...origin, longitude })} placeholder="-87.6298" numeric /></View>
        <Text style={styles.section}>Destination coordinates</Text><View style={styles.inline}><Field label="Latitude" value={destination.latitude} onChangeText={(latitude) => setDestination({ ...destination, latitude })} placeholder="42.3314" numeric /><Field label="Longitude" value={destination.longitude} onChangeText={(longitude) => setDestination({ ...destination, longitude })} placeholder="-83.0458" numeric /></View>
        <Field label="Departure (local time)" value={departure} onChangeText={setDeparture} placeholder="YYYY-MM-DDTHH:mm" />
        <View style={styles.inline}><Field label="Cargo weight (lb)" value={weight} onChangeText={setWeight} placeholder="35000" numeric /><Field label="Checkpoint interval (mi)" value={interval} onChangeText={setInterval} placeholder="25" numeric /></View>
        <Text style={styles.helper}>Use 10, 25, or 50 miles. Coordinates are used for this first mobile version.</Text>
        <Pressable accessibilityRole="button" onPress={submit} disabled={loading} style={({ pressed }) => [styles.button, pressed && styles.buttonPressed, loading && styles.buttonDisabled]}>{loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Compare routes  ↗</Text>}</Pressable>
        {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      </View>
      {!!plan && <View style={styles.results}><Text style={styles.resultsTitle}>{plan.routes.length} route{plan.routes.length === 1 ? "" : "s"} found</Text>{plan.routes.map((route, index) => <RouteCard key={route.id} route={route} index={index} recommended={route.id === plan.recommended_route_id} />)}{plan.recommended_route_id === null && <Text style={styles.notice}>No route can be recommended with the available weather data and conditions.</Text>}{plan.limitations.map((item) => <Text key={item} style={styles.notice}>• {item}</Text>)}</View>}
      <Text style={styles.footer}>Routes use standard driving profiles. Verify truck restrictions before departure.</Text>
    </ScrollView>
  </KeyboardAvoidingView></SafeAreaView>;
}

const styles = StyleSheet.create({ safe: { flex: 1, backgroundColor: colors.bg }, flex: { flex: 1 }, content: { padding: 20, paddingBottom: 36, maxWidth: 680, width: "100%", alignSelf: "center" }, brandRow: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 28 }, brandMark: { width: 42, height: 42, borderRadius: 14, backgroundColor: colors.green, alignItems: "center", justifyContent: "center" }, brandMarkText: { color: "white", fontSize: 22, fontWeight: "800" }, brand: { color: colors.ink, fontSize: 18, fontWeight: "800" }, tagline: { color: colors.muted, fontSize: 12, marginTop: 2 }, title: { color: colors.ink, fontSize: 30, fontWeight: "800", letterSpacing: -0.5 }, intro: { color: colors.muted, fontSize: 15, lineHeight: 22, marginTop: 7, marginBottom: 20 }, panel: { padding: 18, borderRadius: 20, backgroundColor: "#fff", borderWidth: 1, borderColor: colors.line }, section: { color: colors.ink, fontSize: 14, fontWeight: "700", marginTop: 6, marginBottom: 9 }, inline: { flexDirection: "row", gap: 10 }, field: { flex: 1, marginBottom: 13 }, label: { color: colors.muted, fontSize: 12, fontWeight: "600", marginBottom: 6 }, input: { height: 46, borderRadius: 11, borderWidth: 1, borderColor: colors.line, paddingHorizontal: 12, color: colors.ink, backgroundColor: "#fbfcfb", fontSize: 15 }, helper: { color: colors.muted, fontSize: 12, lineHeight: 17, marginTop: -1, marginBottom: 15 }, button: { minHeight: 50, borderRadius: 12, backgroundColor: colors.green, alignItems: "center", justifyContent: "center" }, buttonPressed: { opacity: 0.88 }, buttonDisabled: { opacity: 0.65 }, buttonText: { color: "#fff", fontSize: 15, fontWeight: "700" }, error: { marginTop: 12, color: "#a52828", fontSize: 13, lineHeight: 19 }, results: { marginTop: 23 }, resultsTitle: { color: colors.ink, fontWeight: "800", fontSize: 20, marginBottom: 10 }, routeCard: { padding: 16, borderRadius: 16, backgroundColor: "#fff", borderWidth: 1, borderColor: colors.line, marginBottom: 10 }, routeTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" }, routeName: { color: colors.ink, fontSize: 16, fontWeight: "800" }, recommended: { color: colors.green, fontSize: 10, letterSpacing: 0.5, fontWeight: "800" }, routeStats: { color: colors.ink, fontSize: 16, fontWeight: "600", marginTop: 8 }, riskRow: { flexDirection: "row", flexWrap: "wrap", gap: 12, marginTop: 12 }, riskText: { color: colors.muted, fontSize: 12, fontWeight: "600" }, danger: { color: "#ab3834" }, checkpoints: { color: colors.muted, fontSize: 12, marginTop: 10 }, notice: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 9 }, footer: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 22, textAlign: "center" } });
