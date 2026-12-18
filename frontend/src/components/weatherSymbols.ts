export const weatherSymbols = {
  visibility: ["M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z", "M12 9v4", "M12 15.5h.01"],
  fog: ["M4 9h16", "M2 13h20", "M5 17h14"],
  rain: ["M6 14a4 4 0 0 1 .8-7.9A5.5 5.5 0 0 1 17.4 8a3.5 3.5 0 1 1 .1 7H6", "M8 17l-1 2", "M13 17l-1 2", "M18 17l-1 2"],
  snow: ["M12 3v18", "M4.2 7.5l15.6 9", "M4.2 16.5l15.6-9", "M9.5 5.5 12 8l2.5-2.5", "M9.5 18.5 12 16l2.5 2.5"],
  wind: ["M3 8h12a3 3 0 1 0-3-3", "M2 12h17a2.5 2.5 0 1 1-2.5 2.5", "M4 16h7a2.5 2.5 0 1 1-2.5 2.5"],
  cold: ["M10 14.5V5a2 2 0 1 1 4 0v9.5a4 4 0 1 1-4 0Z", "M12 9v8", "M12 19h.01"],
  none: ["M5 12h14"],
  unknown: ["M9 8a3 3 0 1 1 5 2.2c-1.1.9-2 1.4-2 3", "M12 17.5h.01"],
} as const;

export type WeatherSymbol = keyof typeof weatherSymbols;
