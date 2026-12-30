import { initializeRmTable } from "../src/shared/settings/preferences";
import "../src/shared/i18n";
import "../src/features/reminders/notifications";
import { Stack, usePathname } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useFonts } from "expo-font";
import * as SplashScreen from "expo-splash-screen";
import { useEffect, useMemo, useState } from "react";
import { AppState, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { initialWindowMetrics, SafeAreaProvider } from "react-native-safe-area-context";
import { KeyboardRoot } from "../src/shared/components/keyboard";
import { AppErrorBoundary } from "../src/shared/components/AppErrorBoundary";
import { ActionButton, Body, Card, Heading, Screen } from "../src/shared/components/ui";
import { initializeDatabase } from "../src/db/client";
import { sweepOrphanClipFiles } from "../src/features/media/formVideos";
import { sweepTemporaryFiles } from "../src/shared/media/tempFiles";
import { ThemeProvider, useTheme } from "../src/shared/theme/ThemeProvider";
import { fontsForSelection } from "../src/shared/theme/typography";
import { useTranslation } from "react-i18next";
import { AnimationProvider, useAnimationSettings } from "../src/shared/settings/AnimationProvider";
import { installUsageErrorTracking, setCurrentUsageScreen, trackAppStateChange } from "../src/features/usage/tracker";
import { RetestWatcher } from "../src/features/retests/RetestWatcher";
import { VbtProcessingBanner } from "../src/features/vbt/components/VbtProcessingBanner";
import { PhoneFrame, shouldHostPhoneFrame } from "../src/shared/web/PhoneFrame";

// eslint-disable-next-line @typescript-eslint/no-require-imports
if (__DEV__ && process.env.EXPO_OS === "web") require("../src/dev/webSeed");

initializeRmTable();
installUsageErrorTracking();
void SplashScreen.preventAutoHideAsync().catch(() => undefined);

/** Desktop browser: this page only shows the app inside a phone-sized frame (see PhoneFrame). */
const hostPhoneFrame = shouldHostPhoneFrame();
if (hostPhoneFrame) void SplashScreen.hideAsync().catch(() => undefined);

let clipSweepScheduled = false;

/**
 * Once per app start, after the first screen is up: deletes form-check clip files nothing refers to
 * and the temporary copies (picked media, exports, share cards) left in the cache.
 */
function scheduleClipSweep(): void {
  if (clipSweepScheduled || process.env.EXPO_OS === "web") return;
  clipSweepScheduled = true;
  setTimeout(() => {
    sweepOrphanClipFiles().catch((error: unknown) => console.warn("Clip sweep failed", error));
    try { sweepTemporaryFiles(); } catch (error) { console.warn("Cache sweep failed", error); }
  }, 3000);
}

function AppNavigator() {
  const { mode, palette, fontSelection } = useTheme();
  const { speed, reducedMotion } = useAnimationSettings();
  const { t } = useTranslation();
  const pathname = usePathname();
  useEffect(() => {
    if (pathname) setCurrentUsageScreen(pathname);
  }, [pathname]);
  useEffect(() => {
    trackAppStateChange(AppState.currentState);
    const sub = AppState.addEventListener("change", trackAppStateChange);
    return () => sub.remove();
  }, []);
  const activeFonts = useMemo(() => fontsForSelection(fontSelection), [fontSelection]);
  const [fontsLoaded, fontError] = useFonts(activeFonts);
  const [retry, setRetry] = useState(0);
  const [databaseResult, setDatabaseResult] = useState<{ attempt: number; status: "ready" | "error" } | null>(null);

  useEffect(() => {
    let isCurrentAttempt = true;
    void initializeDatabase().then(
      () => {
        if (isCurrentAttempt) setDatabaseResult({ attempt: retry, status: "ready" });
        scheduleClipSweep();
      },
      (error: unknown) => {
        console.error("Database initialization failed", error);
        if (isCurrentAttempt) setDatabaseResult({ attempt: retry, status: "error" });
      },
    );
    return () => { isCurrentAttempt = false; };
  }, [retry]);

  const databaseState = databaseResult?.attempt === retry ? databaseResult.status : "loading";
  const ready = (fontsLoaded || Boolean(fontError)) && databaseState !== "loading";

  useEffect(() => {
    if (ready) void SplashScreen.hideAsync().catch(() => undefined);
  }, [ready]);

  if (!fontsLoaded && !fontError) return <View style={{ flex: 1, backgroundColor: palette.background }} />;

  if (databaseState !== "ready") {
    return (
      <>
        <StatusBar style={mode === "dark" ? "light" : "dark"} />
        <Screen contentContainerStyle={{ flex: 1, justifyContent: "center" }}>
          <Card>
            <Heading>{databaseState === "loading" ? t("startup.loadingTitle") : t("startup.errorTitle")}</Heading>
            <Body>{databaseState === "loading" ? t("startup.loadingBody") : t("startup.errorBody")}</Body>
            {databaseState === "error" ? <ActionButton label={t("startup.retry")} onPress={() => setRetry((value) => value + 1)} /> : null}
          </Card>
        </Screen>
      </>
    );
  }

  return (
    <>
      <StatusBar style={mode === "dark" ? "light" : "dark"} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: palette.background }, animation: reducedMotion || speed === "off" ? "none" : speed === "fast" ? "fade" : "slide_from_right" }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="workout/[id]" options={{ gestureEnabled: false }} />
        <Stack.Screen name="micro-session" />
        <Stack.Screen name="daily-goals" />
        <Stack.Screen name="goals-history" />
        <Stack.Screen name="daily-goal/[id]" />
        <Stack.Screen name="weekly-goals" />
        <Stack.Screen name="weekly-goal/[id]" />
        <Stack.Screen name="form-check/[setId]" />
        <Stack.Screen name="workout/summary/[id]" options={{ gestureEnabled: false }} />
        <Stack.Screen name="workout/history/[id]" />
        <Stack.Screen name="workout/recap/[id]" />
        <Stack.Screen name="workout/entry/[entryId]" />
        <Stack.Screen name="workout/share/[id]" />
        <Stack.Screen name="workout/narrate/[id]" />
        <Stack.Screen name="exercise/[id]" options={({ route }) => ((route.params as { instant?: string } | undefined)?.instant ? { animation: 'none' } : {})} />
        <Stack.Screen name="exercise/new" />
        <Stack.Screen name="exercise/history/[id]" />
        <Stack.Screen name="skill/[chainId]" />
        <Stack.Screen name="progressions" />
        <Stack.Screen name="chain/[id]" />
        <Stack.Screen name="program/[id]" />
        <Stack.Screen name="program/user/[id]" />
        <Stack.Screen name="programs/strength" />
        <Stack.Screen name="programs/mobility" />
        <Stack.Screen name="program-builder" />
        <Stack.Screen name="program-workout" />
        <Stack.Screen name="bodyweight" />
        <Stack.Screen name="stats" />
        <Stack.Screen name="hard-sets" />
        <Stack.Screen name="inol/index" />
        <Stack.Screen name="performance-lab" />
        <Stack.Screen name="training-stats" />
        <Stack.Screen name="vbt/index" />
        <Stack.Screen name="vbt/live" options={{ gestureEnabled: false }} />
        <Stack.Screen name="vbt/analyze" />
        <Stack.Screen name="vbt/session/[id]" />
        <Stack.Screen name="vbt/exercise/[exerciseId]" />
        <Stack.Screen name="vbt/settings" />
        <Stack.Screen name="vbt/videos" />
        <Stack.Screen name="settings/appearance" />
        <Stack.Screen name="settings/font" />
        <Stack.Screen name="settings/sets" />
        <Stack.Screen name="settings/storage" />
        <Stack.Screen name="settings/training" />
        <Stack.Screen name="data" />
        <Stack.Screen name="import-json" />
        <Stack.Screen name="reset" options={{ gestureEnabled: false }} />
        <Stack.Screen name="reminders" />
        <Stack.Screen name="photos" />
        <Stack.Screen name="measurements" />
        <Stack.Screen name="mobility/index" />
        <Stack.Screen name="mobility/tests" />
        <Stack.Screen name="mobility/import" />
        <Stack.Screen name="mobility/routine/[id]" />
        <Stack.Screen name="mobility/play/[id]" options={{ gestureEnabled: false }} />
        <Stack.Screen name="pose/index" />
        <Stack.Screen name="pose/new" />
        <Stack.Screen name="pose/[positionId]" />
        <Stack.Screen name="goals" />
        <Stack.Screen name="estimator" />
        <Stack.Screen name="principles" />
        <Stack.Screen name="equipment" />
        <Stack.Screen name="band-set/[id]" />
        <Stack.Screen name="band-order" />
      </Stack>
      <VbtProcessingBanner />
      {process.env.EXPO_OS === "web" ? null : <RetestWatcher />}
    </>
  );
}

export default function RootLayout() {
  if (hostPhoneFrame) return <PhoneFrame />;
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <KeyboardRoot>
        {/* Known insets on the first frame, so headers never start under the status bar. */}
        <SafeAreaProvider initialMetrics={initialWindowMetrics}>
          <ThemeProvider>
            <AnimationProvider>
              <AppErrorBoundary>
                <AppNavigator />
              </AppErrorBoundary>
            </AnimationProvider>
          </ThemeProvider>
        </SafeAreaProvider>
      </KeyboardRoot>
    </GestureHandlerRootView>
  );
}
