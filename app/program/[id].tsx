import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Alert, Pressable, StyleSheet, View } from "react-native";
import { Text } from "../../src/shared/components/Text";
import { useStartGuard } from "../../src/features/session/useStartGuard";
import { getActiveWorkout } from "../../src/features/session/repository";
import { prescriptionsFromTemplate } from "../../src/features/programs/templatePrescriptions";
import { startPrescribedWorkout } from "../../src/features/programs/startUserSession";
import { findProgram, ProgramExercise } from "../../src/features/programs/catalog";
import { ActionButton, Body, Card, Heading, Label, PageHeading, Screen, SectionTitle, tapFeedback } from "../../src/shared/components/ui";
import { useTranslation } from "react-i18next";
import { useTheme } from "../../src/shared/theme/ThemeProvider";
import { useScaledStyles } from "../../src/shared/theme/useScaledStyles";
import { Chevron, Unfold } from "../../src/shared/components/Unfold";

export default function ProgramRoute() {
  const styles = useScaledStyles(baseStyles);
  const { id } = useLocalSearchParams<{ id: string }>();
  const program = findProgram(id);
  const { palette } = useTheme();
  const [startingSession, setStartingSession] = useState<string | null>(null);
  const { block, sheet } = useStartGuard();
  // Every workout starts folded each time the program is entered.
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set());
  const toggle = (sessionId: string) => setOpened((current) => { const next = new Set(current); if (!next.delete(sessionId)) next.add(sessionId); return next; });
  const { t, i18n } = useTranslation();
  const language = i18n.language.startsWith("it") ? "it" : "en";

  if (!program) {
    return <Screen><PageHeading title={t("templateProgram.notFound")} subtitle={t("templateProgram.notFoundBody")} /><ActionButton label={t("templateProgram.all")} onPress={() => router.replace("/programs")} /></Screen>;
  }

  const startSession = async (sessionId: string, sessionName: string, exercises: ProgramExercise[]) => {
    if (startingSession) return;
    setStartingSession(sessionId);
    try {
      const open = await getActiveWorkout();
      if (open) { block({ id: open.id, name: open.name }, () => void startSession(sessionId, sessionName, exercises)); return; }
      // Shared with self-made programs: a failure part-way deletes the half-built workout.
      const workoutId = await startPrescribedWorkout(sessionName, prescriptionsFromTemplate(sessionId, exercises));
      router.replace({ pathname: "/workout/[id]", params: { id: workoutId } });
    } catch (error) {
      Alert.alert(
        t("templateProgram.startError"),
        error instanceof Error ? error.message : t("common.tryAgain"),
      );
    } finally {
      setStartingSession(null);
    }
  };

  return (
    <Screen>
      {sheet}
      <PageHeading title={program.name[language]} subtitle={program.frequency[language]} />
      <Card style={[styles.intro, { backgroundColor: palette.surfaceMuted, borderColor: palette.surfaceMuted }]}>
        <Label style={{ color: palette.accentStrong }}>{t("templateProgram.overview")}</Label>
        <Body style={{ color: palette.text }}>{program.details[language]}</Body>
      </Card>
      <SectionTitle title={t("templateProgram.week")} />
      {program.sessions.map((session) => (
        <Card key={session.id} style={styles.session}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: opened.has(session.id) }}
            accessibilityLabel={t(opened.has(session.id) ? "userProgram.collapseDay" : "userProgram.expandDay", { name: session.name[language] })}
            onPress={() => { tapFeedback("selection"); toggle(session.id); }}
            style={({ pressed }) => [styles.sessionHead, pressed && { opacity: 0.7 }]}
          >
            <View style={styles.sessionTitle}><Label>{session.day[language]}</Label><Heading>{session.name[language]}</Heading></View>
            <Label>{t("templateProgram.exercises", { count: session.exercises.length })}</Label>
            <Chevron open={opened.has(session.id)} size={20} color={palette.textMuted} />
          </Pressable>
          {opened.has(session.id) ? <Unfold style={styles.unfold}>{session.exercises.map((prescription) => {
            const exercise = catalogExerciseName(prescription.exerciseId, language);
            const target = prescription.target.reps !== undefined
              ? `${prescription.sets} × ${prescription.target.reps}`
              : `${prescription.sets} × ${prescription.target.seconds}s`;
            return <View key={prescription.exerciseId} style={[styles.exerciseRow, { borderColor: palette.border }]}><Text style={[styles.exerciseName, { color: palette.text }]}>{exercise}</Text><Text style={[styles.target, { color: palette.textMuted }]}>{target}</Text></View>;
          })}</Unfold> : (
            <Text numberOfLines={2} style={[styles.target, { color: palette.textMuted, textAlign: "left" }]}>
              {session.exercises.map((prescription) => catalogExerciseName(prescription.exerciseId, language)).join(" · ")}
            </Text>
          )}
          <ActionButton
            icon="play"
            label={startingSession === session.id
              ? t("templateProgram.preparing")
              : t("templateProgram.start")}
            disabled={startingSession !== null}
            onPress={() => void startSession(session.id, session.name[language], session.exercises)}
          />
        </Card>
      ))}
      <Body style={styles.footnote}>{t("templateProgram.footnote")}</Body>
    </Screen>
  );
}

const exerciseNames: Record<string, { en: string; it: string }> = {
  "incline-push-up": { en: "Incline push-up", it: "Piegamento inclinato" },
  "inverted-row": { en: "Inverted row", it: "Rematore inverso" },
  "bodyweight-squat": { en: "Bodyweight squat", it: "Squat a corpo libero" },
  plank: { en: "Plank", it: "Plank" },
  "push-up": { en: "Push-up", it: "Piegamento" },
  "band-assisted-pull-up": { en: "Band-assisted pull-up", it: "Trazione assistita con elastico" },
  "reverse-lunge": { en: "Reverse lunge", it: "Affondo indietro" },
  "glute-bridge": { en: "Glute bridge", it: "Ponte glutei" },
  "parallel-bar-dip": { en: "Parallel bar dip", it: "Dip alle parallele" },
  "pike-push-up": { en: "Pike push-up", it: "Piegamento a V" },
  "pull-up": { en: "Pull-up", it: "Trazione" },
  "dead-hang": { en: "Dead hang", it: "Sospensione alla sbarra" },
  "split-squat": { en: "Split squat", it: "Squat diviso" },
  "single-leg-glute-bridge": { en: "Single-leg glute bridge", it: "Ponte glutei a una gamba" },
  "decline-push-up": { en: "Decline push-up", it: "Piegamento declinato" },
  "ring-dip": { en: "Ring dip", it: "Dip agli anelli" },
  "elevated-pike-push-up": { en: "Elevated pike push-up", it: "Piegamento a V rialzato" },
  "chin-up": { en: "Chin-up", it: "Trazione supina" },
  "ring-row": { en: "Ring row", it: "Rematore agli anelli" },
  "hanging-knee-raise": { en: "Hanging knee raise", it: "Sollevamento ginocchia alla sbarra" },
  "assisted-pistol-squat": { en: "Assisted pistol squat", it: "Pistol squat assistito" },
  "hamstring-walkout": { en: "Hamstring walkout", it: "Camminata dei femorali" },
  "wall-facing-handstand-hold": { en: "Wall-facing handstand hold", it: "Verticale fronte al muro" },
  "pike-push-up-progression": { en: "Pike push-up progression", it: "Progressione piegamento a V" },
  "nordic-hamstring-curl": { en: "Nordic hamstring curl", it: "Nordic curl" },
  "calf-raise": { en: "Single-leg calf raise", it: "Calf raise a una gamba" },
  "hollow-body-hold": { en: "Hollow-body hold", it: "Tenuta hollow" },
  "tuck-front-lever": { en: "Tuck front lever", it: "Front lever raccolto" },
  "hanging-leg-raise": { en: "Hanging leg raise", it: "Sollevamento gambe alla sbarra" },
  "assisted-nordic-curl": { en: "Assisted Nordic curl", it: "Nordic curl assistito" },
  "side-plank": { en: "Side plank", it: "Plank laterale" },
};

function catalogExerciseName(id: string, language: "en" | "it"): string {
  return exerciseNames[id]?.[language] ?? id;
}

const baseStyles = StyleSheet.create({
  unfold: { gap: 14 },
  intro: { padding: 20 },
  session: { gap: 14 },
  // The exercise count and chevron wrap under the day and name when they do not fit beside them.
  sessionHead: { minHeight: 48, flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 },
  sessionTitle: { gap: 6, flexGrow: 1, flexShrink: 1, flexBasis: 160 },
  exerciseRow: { minHeight: 52, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth, flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10 },
  exerciseName: { fontSize: 15, lineHeight: 21, fontWeight: "600", flex: 1 },
  target: { flexShrink: 1, fontSize: 14, lineHeight: 20, fontWeight: "600", textAlign: "right" },
  footnote: { marginTop: -7 },
});
