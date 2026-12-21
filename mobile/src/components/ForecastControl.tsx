import Slider from "@react-native-community/slider";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { FORECAST_HORIZON_HOURS } from "../api/plan";
import { colors, shared } from "../theme";

type Props = {
  hour: number | null;
  start: string | null;
  onChange: (hour: number | null) => void;
};

export function ForecastControl({ hour, start, onChange }: Props) {
  const snapshot = hour === null || start === null ? null : new Date(Date.parse(start) + hour * 3_600_000);
  return (
    <View style={shared.panel}>
      <Text accessibilityRole="header" style={shared.heading}>Checkpoint weather</Text>
      <View style={styles.modes}>
        {([null, 0] as const).map((mode) => {
          const active = mode === null ? hour === null : hour !== null;
          return (
            <Pressable
              key={mode === null ? "arrival" : "snapshot"}
              accessibilityRole="button"
              accessibilityState={{ selected: active, disabled: mode === 0 && start === null }}
              disabled={mode === 0 && start === null}
              onPress={() => onChange(mode)}
              style={[styles.mode, active && styles.active]}
            >
              <Text style={[shared.label, active && styles.activeText]}>{mode === null ? "At arrival" : "Forecast hour"}</Text>
            </Pressable>
          );
        })}
      </View>
      {hour === null ? (
        <Text style={shared.hint}>Weather expected at each checkpoint’s estimated arrival time.</Text>
      ) : (
        <>
          <Text accessibilityLiveRegion="polite" style={shared.label}>+{hour}h · {snapshot?.toLocaleString()}</Text>
          <Slider
            accessibilityLabel="Forecast hour after departure"
            minimumValue={0}
            maximumValue={FORECAST_HORIZON_HOURS}
            step={1}
            value={hour}
            onValueChange={onChange}
            minimumTrackTintColor={colors.green}
            maximumTrackTintColor={colors.line}
            thumbTintColor={colors.green}
            style={styles.slider}
          />
          <View style={styles.range}><Text style={shared.hint}>Departure</Text><Text style={shared.hint}>+48h</Text></View>
          <Text style={shared.hint}>Weather at the selected hour across all checkpoints. Arrival times stay unchanged.</Text>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  modes: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  mode: { flexGrow: 1, minHeight: 48, alignItems: "center", justifyContent: "center", padding: 8, borderRadius: 10, borderWidth: 1, borderColor: colors.line },
  active: { backgroundColor: colors.green, borderColor: colors.green },
  activeText: { color: "#fff" },
  slider: { width: "100%", height: 48 },
  range: { flexDirection: "row", justifyContent: "space-between" },
});
