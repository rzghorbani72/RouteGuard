import { StatusBar } from "expo-status-bar";
import { useState } from "react";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { useTripPlanner, type TripInput } from "./src/hooks/useTripPlanner";
import { TripForm } from "./src/screens/TripForm";
import { RouteResults } from "./src/screens/RouteResults";
import { shared } from "./src/theme";

export default function App() {
  const planner = useTripPlanner();
  const [lastTrip, setLastTrip] = useState<TripInput | null>(null);

  function submit(trip: TripInput) {
    setLastTrip(trip);
    void planner.submit(trip);
  }

  return (
    <SafeAreaProvider>
      <SafeAreaView style={shared.screen}>
        <StatusBar style="dark" />
        {planner.result ? (
          <RouteResults {...planner.result} onEdit={planner.edit} />
        ) : (
          <TripForm
            initialTrip={lastTrip}
            loading={planner.loading}
            error={planner.error}
            onSubmit={submit}
            onCancel={planner.cancel}
          />
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
