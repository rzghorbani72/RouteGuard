import type { ConfigContext, ExpoConfig } from "expo/config";

export default ({ config }: ConfigContext): Partial<ExpoConfig> => {
  const googleMapsKey = process.env.GOOGLE_MAPS_ANDROID_API_KEY;
  if (!googleMapsKey) return config;

  return {
    ...config,
    android: {
      ...config.android,
      config: {
        ...config.android?.config,
        googleMaps: { apiKey: googleMapsKey },
      },
    },
  };
};
