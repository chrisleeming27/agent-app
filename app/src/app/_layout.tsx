// Import single weights so only these four font files ship in the bundle.
import { Fraunces_600SemiBold } from "@expo-google-fonts/fraunces/600SemiBold";
import { PublicSans_400Regular } from "@expo-google-fonts/public-sans/400Regular";
import { PublicSans_500Medium } from "@expo-google-fonts/public-sans/500Medium";
import { PublicSans_600SemiBold } from "@expo-google-fonts/public-sans/600SemiBold";
import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";

import { AuthProvider, useAuth } from "@/lib/auth";
import { color } from "@/theme/tokens";

SplashScreen.preventAutoHideAsync();

function Routes() {
  const { loading, session, agent } = useAuth();

  useEffect(() => {
    if (!loading) SplashScreen.hideAsync();
  }, [loading]);

  if (loading) return null;

  const signedIn = !!session;
  const hasProfile = !!agent;

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: color.light.surface },
      }}
    >
      {/* Signed out: welcome → mobile number → texted code */}
      <Stack.Protected guard={!signedIn} redirectTo={hasProfile ? "/" : "/setup"}>
        <Stack.Screen name="(auth)" />
      </Stack.Protected>

      {/* Signed in for the first time: name, licence number, agency */}
      <Stack.Protected guard={signedIn && !hasProfile} redirectTo={signedIn ? "/" : "/welcome"}>
        <Stack.Screen name="setup" />
      </Stack.Protected>

      {/* Signed in with a profile: the agent's app */}
      <Stack.Protected guard={signedIn && hasProfile} redirectTo={signedIn ? "/setup" : "/welcome"}>
        <Stack.Screen name="(app)" />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    Fraunces_600SemiBold,
    PublicSans_400Regular,
    PublicSans_500Medium,
    PublicSans_600SemiBold,
  });

  if (!fontsLoaded) return null;

  return (
    <AuthProvider>
      <StatusBar style="dark" />
      <Routes />
    </AuthProvider>
  );
}
