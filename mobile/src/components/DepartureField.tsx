import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { colors, shared } from "../theme";

type Props = { value: Date; onChange: (date: Date) => void };

export function DepartureField({ value, onChange }: Props) {
  function showPicker(mode: "date" | "time") {
    DateTimePickerAndroid.open({
      value,
      mode,
      minimumDate: mode === "date" ? new Date() : undefined,
      onChange: (event, date) => {
        if (event.type !== "set" || !date) return;
        const next = new Date(value);
        if (mode === "date") next.setFullYear(date.getFullYear(), date.getMonth(), date.getDate());
        else next.setHours(date.getHours(), date.getMinutes(), 0, 0);
        onChange(next);
      },
    });
  }

  return (
    <View style={styles.field}>
      <Text style={shared.label}>Departure (local time)</Text>
      {Platform.OS === "android" ? (
        <View style={styles.row}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Choose departure date"
            onPress={() => showPicker("date")}
            style={[shared.input, styles.control]}
          >
            <Text style={shared.body}>{value.toLocaleDateString()}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Choose departure time"
            onPress={() => showPicker("time")}
            style={[shared.input, styles.control]}
          >
            <Text style={shared.body}>{value.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</Text>
          </Pressable>
        </View>
      ) : (
        <DateTimePicker
          value={value}
          mode="datetime"
          minimumDate={new Date()}
          onChange={(_, date) => { if (date) onChange(date); }}
          accentColor={colors.green}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 6 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  control: { flexGrow: 1, justifyContent: "center" },
});
