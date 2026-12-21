import { useEffect, useState } from "react";
import { BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import type { TripPlan } from "../api/plan";
import { riskLabel, riskColors } from "../checkpointWeather";
import { CheckpointDetails } from "../components/CheckpointDetails";
import { ForecastControl } from "../components/ForecastControl";
import { RouteCard } from "../components/RouteCard";
import { RouteMap } from "../components/RouteMap";
import type { TripInput } from "../hooks/useTripPlanner";
import { messages } from "../messages";
import { colors, shared } from "../theme";

type Props = { trip: TripInput; plan: TripPlan; onEdit: () => void };

export function RouteResults({ trip, plan, onEdit }: Props) {
  const [selectedId, setSelectedId] = useState(plan.recommended_route_id ?? plan.routes[0]?.id);
  const [forecastHour, setForecastHour] = useState<number | null>(null);
  const [checkpointIndex, setCheckpointIndex] = useState(0);
  const selected = plan.routes.find((route) => route.id === selectedId) ?? plan.routes[0];

  useEffect(() => {
    const listener = BackHandler.addEventListener("hardwareBackPress", () => {
      onEdit();
      return true;
    });
    return () => listener.remove();
  }, [onEdit]);

  function selectRoute(id: string) {
    if (id === selectedId) return;
    setSelectedId(id);
    setCheckpointIndex(0);
  }

  return (
    <ScrollView contentContainerStyle={shared.content}>
      <Pressable accessibilityRole="button" onPress={onEdit} style={styles.back}>
        <Text style={styles.backText}>‹  Edit trip</Text>
      </Pressable>
      <View style={styles.group}>
        <Text accessibilityRole="header" style={shared.title}>Route comparison</Text>
        <Text style={shared.body}>{trip.origin.label} to {trip.destination.label}</Text>
        <Text style={shared.hint}>{trip.departure.toLocaleString()} · {trip.weight.toLocaleString()} lb · Every {trip.interval} mi</Text>
      </View>
      {selected ? (
        <>
          <Text style={shared.heading}>{plan.routes.length} route{plan.routes.length === 1 ? "" : "s"} found</Text>
          {plan.recommended_route_id === null && <Text accessibilityRole="alert" style={shared.error}>{messages.en.noRecommendation}</Text>}
          <Text style={shared.hint}>Risk summary at estimated arrival</Text>
          {plan.routes.map((route, index) => (
            <RouteCard
              key={route.id}
              route={route}
              index={index}
              selected={route.id === selected.id}
              recommended={route.id === plan.recommended_route_id}
              onSelect={() => selectRoute(route.id)}
            />
          ))}
          <ForecastControl hour={forecastHour} start={plan.forecast_start} onChange={setForecastHour} />
          <RouteMap
            routes={plan.routes}
            selected={selected}
            forecastHour={forecastHour}
            onSelectRoute={selectRoute}
            onSelectCheckpoint={setCheckpointIndex}
          />
          <Text style={shared.hint}>Tap a checkpoint on the map or browse checkpoints below.</Text>
          <View style={styles.legend}>
            {Object.entries(riskColors).map(([risk, color]) => (
              <View key={risk} style={styles.legendItem}>
                <View style={[styles.dot, { backgroundColor: color }]} />
                <Text style={shared.hint}>{risk === "low" ? "Low" : riskLabel(risk)}</Text>
              </View>
            ))}
          </View>
          <CheckpointDetails
            checkpoints={selected.checkpoints}
            index={checkpointIndex}
            forecastHour={forecastHour}
            onSelect={setCheckpointIndex}
          />
          <Text style={shared.hint}>{messages.en.riskScope}</Text>
          {plan.weather_source && (
            <Text style={shared.hint}>{{
              open_meteo: messages.en.openMeteoForecastAttribution,
              tomorrow_io: messages.en.tomorrowForecastAttribution,
              weatherapi: messages.en.weatherApiForecastAttribution,
            }[plan.weather_source]}</Text>
          )}
        </>
      ) : (
        <View style={shared.panel}>
          <Text style={shared.heading}>No routes found</Text>
          <Text style={shared.hint}>Edit your locations and try again.</Text>
        </View>
      )}
      {plan.limitations.map((limitation) => <Text key={limitation} style={shared.hint}>• {limitation}</Text>)}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  back: { alignSelf: "flex-start", justifyContent: "center", minHeight: 48 },
  backText: { color: colors.green, fontSize: 16, fontWeight: "700" },
  group: { gap: 8 },
  legend: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 10, height: 10, borderRadius: 5 },
});
