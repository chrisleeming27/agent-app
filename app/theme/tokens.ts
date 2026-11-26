// Mirrors project/tokens.json in the Know My Home Design System artifact:
// https://claude.ai/artifact/AZ2iZRpcaUCfbKkJmPFmPv
//
// Keep this file in sync by hand for now. If it drifts from the design
// system artifact, the artifact is the source of truth.

export const color = {
  light: {
    ink: "#1c2420",
    inkMuted: "#4b5750",
    surface: "#edeee7",
    surfaceRaised: "#e3e4db",
    line: "#d3d3c8",
    brand: "#2f4a3c",
    brandPressed: "#1e332a",
    accent: "#ad8a4e",
    link: "#3f5768",
    signal: "#b5572e",
  },
  dark: {
    ink: "#edeee7",
    inkMuted: "#a9b6ae",
    surface: "#14201b",
    surfaceRaised: "#1b2922",
    line: "#28362f",
    brand: "#6fa084",
    brandPressed: "#8fc2a3",
    accent: "#d3ae74",
    link: "#8fb2c4",
    signal: "#e08a63",
  },
} as const;

export const font = {
  serif: "Fraunces_600SemiBold", // load via @expo-google-fonts/fraunces
  sans: "PublicSans_400Regular", // load via @expo-google-fonts/public-sans
} as const;

export const space = {
  1: 4,
  2: 8,
  3: 12,
  4: 16,
  5: 24,
  6: 32,
  7: 48,
  8: 64,
  9: 96,
} as const;

export const radius = {
  xs: 4,
  sm: 8,
  md: 12,
  full: 999,
} as const;
