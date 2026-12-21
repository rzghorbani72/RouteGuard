import { Pressable, StyleSheet, Text, View } from "react-native";
import type { Route } from "../api/plan";
import { riskLabel, riskLevels } from "../checkpointWeather";
import { colors, shared } from "../theme";
import { riskColors } from "../checkpointWeather";

type Props = {
  route: Route;
  index: number;
  selected: boolean;
  recommended: boolean;
  onSelect: () => void;
};

export function RouteCard({ route, index, selected, recommended, onSelect }: Props) {
  const minutes = Math.round(route.duration_seconds / 60);
  const assessedMiles = Object.values(route.miles_by_risk).reduce((sum, miles) => sum + miles, 0);
  const checkpointMiles = route.checkpoints.at(-1)?.distance_miles ?? route.distance_miles;
  const unassessedMiles = Math.max(0, checkpointMiles - assessedMiles);
  const riskMiles = [...riskLevels, "unknown"].map((risk) => ({
    risk,
    miles: risk === "unknown" ? unassessedMiles : route.miles_by_risk[risk] ?? 0,
  }));

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onSelect}
      style={({ pressed }) => [shared.panel, styles.card, selected && styles.selected, pressed && shared.pressed]}
    >
      <View style={styles.row}>
        <Text style={shared.heading}>Route {index + 1}</Text>
        {recommended && <Text style={styles.recommended}>Recommended</Text>}
      </View>
      <Text style={shared.body}>{Math.round(route.distance_miles)} mi · {Math.floor(minutes / 60)}h {minutes % 60}m</Text>
      <Text style={shared.hint}>{route.checkpoints.length} checkpoints · {route.eligible ? "Eligible for recommendation" : "Ineligible for recommendation"}</Text>
      <View style={styles.bar} accessible={false}>
        {riskMiles.filter(({ miles }) => miles > 0).map(({ risk, miles }) => (
          <View key={risk} style={{ flex: miles, backgroundColor: riskColors[risk] }} />
        ))}
      </View>
      <View style={styles.risks}>
        {riskMiles.map(({ risk, miles }) => (
          <Text key={risk} style={[shared.hint, { color: riskColors[risk] }]}>
            {risk === "low" ? "Low" : riskLabel(risk)} {miles.toFixed(1)} mi
          </Text>
        ))}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { gap: 8, borderWidth: 2 },
  selected: { borderColor: colors.green },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 },
  recommended: { color: colors.green, fontWeight: "700" },
  bar: { height: 8, borderRadius: 4, overflow: "hidden", flexDirection: "row", backgroundColor: colors.line },
  risks: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
});
