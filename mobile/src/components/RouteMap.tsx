import { useMemo, useRef } from "react";
import { StyleSheet, View } from "react-native";
import MapView, { Marker, Polyline } from "react-native-maps";
import type { Route } from "../api/plan";
import { checkpointWeather, displayRisk, riskLabel, riskColors } from "../checkpointWeather";
import { colors } from "../theme";


type Props = {
  routes: Route[];
  selected: Route;
  forecastHour: number | null;
  onSelectRoute: (id: string) => void;
  onSelectCheckpoint: (index: number) => void;
};

export function RouteMap({ routes, selected, forecastHour, onSelectRoute, onSelectCheckpoint }: Props) {
  const map = useRef<MapView>(null);
  const ready = useRef(false);
  const laidOut = useRef(false);
  const fitted = useRef(false);
  const paths = useMemo(() => routes.map((route) => ({
    id: route.id,
    coordinates: route.geometry.coordinates.map(([longitude, latitude]) => ({ latitude, longitude })),
  })), [routes]);

  function fitRoutes() {
    if (!ready.current || !laidOut.current || fitted.current || !map.current) return;
    fitted.current = true;
    map.current.fitToCoordinates(paths.flatMap((path) => path.coordinates), {
      edgePadding: { top: 40, right: 40, bottom: 40, left: 40 },
      animated: false,
    });
  }

  return (
    <View style={styles.container}>
      <MapView
        ref={map}
        style={StyleSheet.absoluteFill}
        initialRegion={{ ...paths[0].coordinates[0], latitudeDelta: 0.6, longitudeDelta: 0.6 }}
        onMapReady={() => { ready.current = true; fitRoutes(); }}
        onLayout={() => { laidOut.current = true; fitRoutes(); }}
        accessibilityLabel="Map of routes and weather checkpoints"
      >
        {[...paths].sort((a, b) => Number(a.id === selected.id) - Number(b.id === selected.id)).map((path) => (
          <Polyline
            key={path.id}
            coordinates={path.coordinates}
            tappable
            onPress={() => onSelectRoute(path.id)}
            strokeColor={path.id === selected.id ? colors.green : "#8392a5"}
            strokeWidth={path.id === selected.id ? 6 : 3}
            zIndex={path.id === selected.id ? 2 : 1}
          />
        ))}
        {selected.checkpoints.map((checkpoint, index) => {
          const conditions = checkpointWeather(checkpoint, forecastHour);
          const risk = displayRisk(conditions);
          return (
            <Marker
              key={`${selected.id}-${index}`}
              coordinate={{ latitude: checkpoint.latitude, longitude: checkpoint.longitude }}
              title={`Mile ${checkpoint.distance_miles.toFixed(0)} · ${riskLabel(risk)}`}
              description={conditions.missing_weather.length ? "Incomplete weather" : undefined}
              pinColor={riskColors[risk]}
              onPress={() => onSelectCheckpoint(index)}
            />
          );
        })}
      </MapView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { height: 320, borderRadius: 16, overflow: "hidden", backgroundColor: colors.line },
});
