import { StyleSheet, Text, View, Pressable } from "react-native";
import type { Checkpoint } from "../api/plan";
import { checkpointWeather, displayRisk, hasFog, hasFreezingAir, hasLowVisibility, riskLabel } from "../checkpointWeather";
import { messages } from "../messages";
import { shared, colors } from "../theme";
import { riskColors } from "../checkpointWeather";

type Props = {
  checkpoints: Checkpoint[];
  index: number;
  forecastHour: number | null;
  onSelect: (index: number) => void;
};

function measure(value: number | null, unit: string, digits = 0) {
  return value === null ? "Unavailable" : `${value.toFixed(digits)} ${unit}`;
}

export function CheckpointDetails({ checkpoints, index, forecastHour, onSelect }: Props) {
  const checkpoint = checkpoints[index];
  if (!checkpoint) return null;
  const conditions = checkpointWeather(checkpoint, forecastHour);
  const risk = displayRisk(conditions);
  const weather = conditions.weather;

  return (
    <View style={shared.panel}>
      <View style={styles.row}>
        <Text accessibilityRole="header" style={shared.heading}>Checkpoint {index + 1} of {checkpoints.length}</Text>
        <View style={styles.row}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Previous checkpoint"
            accessibilityState={{ disabled: index === 0 }}
            disabled={index === 0}
            onPress={() => onSelect(index - 1)}
            style={[styles.arrow, index === 0 && styles.disabled]}
          >
            <Text style={shared.label}>‹</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Next checkpoint"
            accessibilityState={{ disabled: index === checkpoints.length - 1 }}
            disabled={index === checkpoints.length - 1}
            onPress={() => onSelect(index + 1)}
            style={[styles.arrow, index === checkpoints.length - 1 && styles.disabled]}
          >
            <Text style={shared.label}>›</Text>
          </Pressable>
        </View>
      </View>
      <Text style={shared.hint}>Mile {checkpoint.distance_miles.toFixed(1)} · ETA {new Date(checkpoint.eta).toLocaleString()}</Text>
      <Text style={[shared.heading, { color: riskColors[risk] }]}>{riskLabel(risk)}</Text>
      {conditions.missing_weather.length > 0 && (
        <Text style={shared.error}>{messages.en.incompleteRisk}</Text>
      )}
      <View style={styles.weather}>
        <Measurement label="Wind" value={measure(weather.wind_mph, "mph")} />
        <Measurement label="Rain" value={measure(weather.rain_in_per_hour, "in/hr", 2)} />
        <Measurement label="Snow" value={measure(weather.snow_in_per_hour, "in/hr", 2)} />
        <Measurement label="Visibility" value={measure(weather.visibility_m === null ? null : weather.visibility_m / 1609.344, "mi", 1)} />
        <Measurement label="Air temperature" value={measure(weather.temperature_c, "°C", 1)} />
      </View>
      {hasFreezingAir(weather) && <Text style={shared.hint}>{messages.en.freezingAirWarning}</Text>}
      {hasFog(weather) && <Text style={shared.hint}>{messages.en.fogForecast}</Text>}
      {hasLowVisibility(weather) && <Text style={shared.hint}>{messages.en.lowVisibilityForecast}</Text>}
    </View>
  );
}

function Measurement({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.measurement}>
      <Text style={shared.hint}>{label}</Text>
      <Text style={shared.label}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 },
  arrow: { minWidth: 48, minHeight: 48, borderRadius: 10, backgroundColor: colors.background, alignItems: "center", justifyContent: "center" },
  disabled: { opacity: 0.35 },
  weather: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  measurement: { flexBasis: "46%", flexGrow: 1, backgroundColor: colors.background, padding: 10, borderRadius: 8, gap: 4 },
});
