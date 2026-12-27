import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { getProgressSnapshot } from "../../src/features/analytics/repository";
import { estimateSessionSeconds, programsByRecentUse, sessionSetCount, type UserProgram, type UserProgramSession } from "../../src/domain/userProgram";
import { useStartGuard } from "../../src/features/session/useStartGuard";
import { StartFromProgramSheet } from "../../src/features/programs/StartFromProgramSheet";
import { startUserProgramSession } from "../../src/features/programs/startUserSession";
import { dueRetests, loadRetests, type Retest } from "../../src/features/retests/repository";
import { useRetestSheet } from "../../src/features/retests/RetestSheet";
import { RetestTasks } from "../../src/features/retests/RetestTasks";
import { RetestToast } from "../../src/features/retests/RetestToast";
import { startRetest } from "../../src/features/retests/startRetest";
import { listUserPrograms } from "../../src/features/programs/userPrograms";
import type { CycleState } from "../../src/domain/programCycle";
import { dueSession, dueState } from "../../src/features/programs/dueNow";
import { loadDueContext } from "../../src/features/programs/loadDue";
import { WeekStrip } from "../../src/features/programs/cycle/WeekStrip";
import { weekText } from "../../src/features/programs/cycle/weekText";
import { listExercises } from "../../src/features/exercises/repository";
import { personalBestName, type PersonalBest } from "../../src/features/analytics/summary";
import { getGoalSnapshot, GoalSnapshot } from "../../src/features/goals/repository";
import { getDailyGoalsSnapshot, getWeeklyGoalsSnapshot } from "../../src/features/dailyGoals/repository";
import { GoalsArea } from "../../src/features/dailyGoals/DailyGoalViews";
import type { DailyGoalProgress } from "../../src/domain/dailyGoals";
import { ActiveWorkout, getActiveWorkout, listRecentWorkoutNames, listRecentWorkouts, repeatWorkoutIfIdle, WorkoutHistoryItem } from "../../src/features/session/repository";
import { readDefaultRest } from "../../src/features/session/restDefaults";
import { ActionButton, Card, EmptyState, Icon, Label, ListGroup, ListRow, Screen, SectionTitle, SkeletonCard, SkeletonList, Text, Title, Toast } from "../../src/shared/components/ui";
import type { IconName } from "../../src/shared/components/Icon";
import { AnimatedDayBadge, AnimatedProgressFill, HeroLivePulse, SpringPress, StaggerReveal } from "../../src/shared/components/Motion";
import { poseDetectionAvailable } from "../../src/features/pose/detectPose";
import { useTheme } from "../../src/shared/theme/ThemeProvider";
import { fonts } from "../../src/shared/theme/typography";
import { MIN_TOUCH_TARGET, radii, spacing } from "../../src/shared/theme/tokens";
import { formatBestValue, formatMinutes } from "../../src/shared/utils/format";
import { useScaledStyles } from "../../src/shared/theme/useScaledStyles";
import { openExercisePage } from "../../src/features/exercises/openExercise";
import type { PhysicalStatusAnalysis } from "../../src/domain/physicalStatus";
import { getPerfTestConfig, getPhysicalStatusAnalysis, toDateKey, type PerfTestConfig } from "../../src/features/status/repository";
import { TodayStatusCard } from "../../src/features/status/TodayStatusCard";
import { StatusCheckInSheet } from "../../src/features/status/StatusCheckInSheet";
import { Unfold } from "../../src/shared/components/Unfold";

type Planned = { program: UserProgram; session: UserProgramSession; /** Exercises whose max this workout tests. */ tests: string[]; seconds: number; sets: number; /** Where the program is in its weekly progression. */ week: CycleState | null };

type HomeData = {
  active: ActiveWorkout | null;
  goals: GoalSnapshot | null;
  /** The newest personal best, only when it was set this week. */
  weekBest: PersonalBest | null;
  last: WorkoutHistoryItem | null;
  /** Next workout of each program, the one trained most recently first. */
  planned: Planned[];
  /** Today's daily goals, empty when none are set. */
  daily: DailyGoalProgress[];
  /** This week's goals, empty when none are set. */
  weekly: DailyGoalProgress[];
  /** Max tests whose day has come. */
  retests: Retest[];
  status: PhysicalStatusAnalysis;
  perfConfig: PerfTestConfig;
};

/** Midnight of this week's Monday. */
function startOfWeek(now: Date): Date {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  return start;
}

async function loadHome(): Promise<HomeData> {
  const [active, goals, progress, recent, programs, names, exercises, daily, weekly, status, perfConfig, retests] = await Promise.all([
    getActiveWorkout(), getGoalSnapshot(), getProgressSnapshot(), listRecentWorkouts(1), listUserPrograms(), listRecentWorkoutNames(), listExercises(), getDailyGoalsSnapshot(), getWeeklyGoalsSnapshot(), getPhysicalStatusAnalysis(), getPerfTestConfig(), loadRetests(),
  ]);
  const metricById = new Map(exercises.map((exercise) => [exercise.id, exercise.metric]));
  const rest = readDefaultRest("working");
  const due = await loadDueContext(programs, exercises);
  const weekStart = startOfWeek(new Date()).getTime();
  const newest = [...progress.personalBests].sort((a, b) => b.achievedAt.getTime() - a.achievedAt.getTime())[0];
  return {
    active,
    goals,
    weekBest: newest && newest.achievedAt.getTime() >= weekStart ? newest : null,
    last: recent[0] ?? null,
    daily: daily.progress,
    weekly: weekly.progress,
    planned: programsByRecentUse(programs, names).map((item) => {
      const now = dueSession(item.program, item.session, due);
      return { ...item, tests: now.exercises.flatMap((exercise) => ("test" in exercise && exercise.test ? [exercise.exerciseId] : [])), seconds: estimateSessionSeconds(now, metricById, rest), sets: sessionSetCount(now), week: dueState(item.program, due) };
    }),
    retests: dueRetests(retests),
    status,
    perfConfig,
  };
}

export default function TodayScreen() {
  const styles = useScaledStyles(baseStyles);
  const { t, i18n } = useTranslation();
  const { palette, largeText } = useTheme();
  const [data, setData] = useState<HomeData | null>(null);
  const [failed, setFailed] = useState(false);
  const [starting, setStarting] = useState<string | null>(null);
  const [repeating, setRepeating] = useState(false);
  const [chooserOpen, setChooserOpen] = useState(false);
  const [moreToolsOpen, setMoreToolsOpen] = useState(false);
  const [statusSheetOpen, setStatusSheetOpen] = useState(false);
  const [statusSheetNonce, setStatusSheetNonce] = useState(0);
  const { block, sheet: inProgressSheet } = useStartGuard();
  const [notice, setNotice] = useState<{ message: string; programId?: string } | null>(null);

  // Refocusing keeps the previous data on screen while the new one loads, so nothing flashes.
  useFocusEffect(useCallback(() => {
    let mounted = true;
    loadHome().then(
      (next) => { if (mounted) { setData(next); setFailed(false); } },
      () => { if (mounted) setFailed(true); },
    );
    return () => { mounted = false; };
  }, []));
  const reload = useCallback(() => { loadHome().then((next) => { setData(next); setFailed(false); }, () => setFailed(true)); }, []);
  // A tap on the notification of a max test opens Today on its task.
  const { retest, tap } = useLocalSearchParams<{ retest?: string; tap?: string }>();
  const retests = useRetestSheet(reload);
  const hideNotice = useCallback(() => setNotice(null), []);
  const retry = () => loadHome().then((next) => { setData(next); setFailed(false); }, () => setFailed(true));

  const now = new Date();
  const hour = now.getHours();
  const greeting = t(hour < 12 ? "home.morning" : hour < 18 ? "home.afternoon" : "home.evening");
  const dateText = now.toLocaleDateString(i18n.language, { weekday: "long", day: "numeric", month: "long" });
  const dateLabel = dateText.charAt(0).toUpperCase() + dateText.slice(1);

  const startPlanned = async (planned: Planned) => {
    const { program, session } = planned;
    if (starting) return;
    setStarting(session.id);
    try {
      // The hero shows Resume while a workout is open, but the data may be stale: ask the database.
      const open = await getActiveWorkout();
      if (open) { block({ id: open.id, name: open.name }, () => void startPlanned(planned)); return; }
      const workoutId = await startUserProgramSession(program, session);
      router.push({ pathname: "/workout/[id]", params: { id: workoutId } });
    } catch (reason) {
      // Nothing was left half-started; the program page is one tap away to check its movements.
      setNotice({ message: `${t("programBuilder.startError")} (${reason instanceof Error ? reason.message : String(reason)})`, programId: program.id });
    } finally {
      setStarting(null);
    }
  };
  const repeatLast = async (sourceId: string) => {
    if (repeating) return;
    setRepeating(true);
    try {
      const result = await repeatWorkoutIfIdle(sourceId);
      if ("active" in result) { block(result.active, () => void repeatLast(sourceId)); return; }
      router.push({ pathname: "/workout/[id]", params: { id: result.workoutId } });
    } catch {
      setNotice({ message: t("history.repeatError") });
    } finally {
      setRepeating(false);
    }
  };
  const testNow = async (item: Retest) => {
    if (starting) return;
    setStarting(item.rule.exerciseId);
    try {
      const open = await getActiveWorkout();
      if (open) { block({ id: open.id, name: open.name }, () => void testNow(item)); return; }
      const workoutId = await startRetest(item, t("retests.workoutName", { name: item.name }));
      router.push({ pathname: "/workout/[id]", params: { id: workoutId } });
    } catch (reason) {
      setNotice({ message: `${t("programBuilder.startError")} (${reason instanceof Error ? reason.message : String(reason)})` });
    } finally {
      setStarting(null);
    }
  };
  const startEmpty = () => router.push({ pathname: "/workout/[id]", params: { id: data?.active?.id ?? "new" } });

  const header = (
    <>
      <View style={styles.topline}>
        <Label style={styles.date}>{dateLabel}</Label>
        {data?.goals && data.goals.currentStreak > 0 ? (
          <View accessible accessibilityLabel={t("home.streakLabel", { count: data.goals.currentStreak })} style={[styles.streakPill, { backgroundColor: palette.recordSoft }]}>
            <Icon name="flame" size={15} color={palette.record} />
            <Text style={[styles.streakText, { color: palette.record }]}>{data.goals.currentStreak}</Text>
          </View>
        ) : null}
      </View>
      <Title style={styles.greeting}>{greeting}</Title>
    </>
  );

  if (failed && !data) {
    return (
      <Screen>
        {header}
        <EmptyState icon="alert-circle-outline" title={t("home.loadError")} body={t("home.loadErrorBody")} action={<ActionButton icon="refresh" label={t("home.retry")} onPress={() => void retry()} />} />
      </Screen>
    );
  }
  if (!data) {
    return (
      <Screen>
        {header}
        <SkeletonCard lines={3} />
        <SkeletonList rows={3} />
      </Screen>
    );
  }

  const { active, goals, planned, last, weekBest } = data;
  const [featured, ...others] = active ? [] : planned;
  const activeMinutes = active ? Math.max(0, Math.round((now.getTime() - active.startedAt.getTime()) / 60000)) : 0;
  const weeklyTarget = goals?.weeklyTarget ?? 3;
  const weeklySessions = goals?.thisWeekSessions ?? 0;
  const goalReached = weeklySessions >= weeklyTarget;
  const week = goals?.activeDays.slice(-7) ?? [];
  const todayIndex = (now.getDay() + 6) % 7;

  const quickTools: { key: string; icon: IconName; title: string; subtitle: string; onPress: () => void }[] = [
    { key: "inol", icon: "stats-chart-outline", title: t("inol.hubTitle"), subtitle: t("inol.hubSubtitle"), onPress: () => router.push("/inol" as never) },
    { key: "micro", icon: "flash-outline", title: t("home.micro"), subtitle: t("home.microBody"), onPress: () => router.push("/micro-session") },
    ...(data && data.daily.length === 0 && data.weekly.length === 0
      ? [{ key: "goals", icon: "flag-outline" as IconName, title: t("dailyGoals.areaTitle"), subtitle: t("dailyGoals.homeBody"), onPress: () => router.push("/daily-goals") }]
      : []),
    { key: "bodyweight", icon: "scale-outline", title: t("home.bodyweight"), subtitle: t("home.bodyweightBody"), onPress: () => router.push("/bodyweight") },
    { key: "mobility", icon: "body-outline", title: t("home.mobility"), subtitle: t("home.mobilityBody"), onPress: () => router.push("/mobility") },
    { key: "estimator", icon: "calculator-outline", title: t("home.estimator"), subtitle: t("home.estimatorBody"), onPress: () => router.push("/estimator") },
    { key: "vbt", icon: "speedometer-outline", title: t("vbt.homeTitle"), subtitle: t("vbt.homeBody"), onPress: () => router.push("/vbt" as never) },
    ...(poseDetectionAvailable
      ? [{ key: "pose", icon: "scan-outline" as IconName, title: t("home.pose"), subtitle: t("home.poseBody"), onPress: () => router.push({ pathname: "/pose/new", params: { positionId: "free" } }) }]
      : []),
  ];
  const primaryToolKeys = new Set(["vbt", "inol", "mobility", "micro"]);
  const primaryTools = quickTools.filter((tool) => primaryToolKeys.has(tool.key));
  const secondaryTools = quickTools.filter((tool) => !primaryToolKeys.has(tool.key));

  return (
    <Screen
      overlay={(
        <>
        <RetestToast retests={retests} onChange={reload} />
        <Toast
          message={notice?.message ?? null}
          actionLabel={notice?.programId ? t("home.openProgram") : undefined}
          onAction={notice?.programId ? () => router.push({ pathname: "/program/user/[id]", params: { id: notice.programId! } }) : undefined}
          onHide={hideNotice}
        />
        </>
      )}
    >
      {header}

      {/* One primary action: resume, the next planned workout, or a new one. */}
      <StaggerReveal delay={0}>
        <View style={[styles.hero, { backgroundColor: palette.hero }]}>
          <View style={styles.heroCopy}>
            {active ? (
              <>
                <View style={[styles.heroPill, { backgroundColor: palette.heroOverlay }]}>
                  <HeroLivePulse color={palette.heroText} />
                  <Text style={[styles.heroPillText, { color: palette.heroText }]}>{t("home.inProgress")}</Text>
                </View>
                <Text style={[styles.heroTitle, { color: palette.heroText }]}>{active.name}</Text>
                <Text style={[styles.heroBody, { color: palette.heroText }]}>{t("home.startedAgo", { minutes: activeMinutes, count: active.exercises.length })}</Text>
              </>
            ) : featured ? (
              <>
                <View style={[styles.heroPill, { backgroundColor: palette.heroOverlay }]}>
                  <Text style={[styles.heroPillText, { color: palette.heroText }]}>{t("home.upNext", { program: featured.program.name })}</Text>
                </View>
                <Text style={[styles.heroTitle, { color: palette.heroText }]}>{featured.session.name}</Text>
                <Text style={[styles.heroBody, { color: palette.heroText }]}>
                  {t("home.sessionMeta", { count: featured.session.exercises.length, sets: featured.sets, minutes: formatMinutes(featured.seconds) })}
                </Text>
                {featured.program.cycle && featured.week ? (
                  <View style={styles.heroWeek}>
                    <WeekStrip onHero weeks={featured.program.cycle.weeks} current={featured.week.week} />
                    <Text style={[styles.heroBody, { color: palette.heroText }]}>{`${t("cycle.weekOf", { week: featured.week.week + 1, total: featured.program.cycle.weeks.length })} · ${weekText(featured.program.cycle, featured.week.week, t)}`}</Text>
                  </View>
                ) : null}
              </>
            ) : (
              <>
                <Text style={[styles.heroTitle, { color: palette.heroText }]}>{t("home.startTitle")}</Text>
                <Text style={[styles.heroBody, { color: palette.heroText }]}>{t("home.startBody")}</Text>
              </>
            )}
          </View>
          {active ? (
            <ActionButton variant="inverse" icon="play" label={t("home.resume")} onPress={startEmpty} />
          ) : featured ? (
            <ActionButton
              variant="inverse"
              icon="play"
              label={starting === featured.session.id ? t("programBuilder.starting") : t("userProgram.start")}
              disabled={starting !== null}
              onPress={() => void startPlanned(featured)}
            />
          ) : (
            <ActionButton variant="inverse" icon="add" label={t("home.startEmpty")} onPress={startEmpty} />
          )}
          {active ? null : (
            <View style={styles.heroSecondaryRow}>
              <SpringPress
                onPress={() => setChooserOpen(true)}
                accessibilityLabel={t("startFrom.choose")}
                style={[styles.heroSecondaryPill, { backgroundColor: palette.heroOverlay }]}
              >
                <View style={styles.heroSecondaryInner}>
                  <Icon name="list" size={17} color={palette.heroText} />
                  <Text style={[styles.heroLink, { color: palette.heroText }]} numberOfLines={1}>{t("startFrom.choose")}</Text>
                </View>
              </SpringPress>
              {featured ? (
                <SpringPress
                  onPress={startEmpty}
                  accessibilityLabel={t("home.emptyWorkout")}
                  style={[styles.heroSecondaryPill, { backgroundColor: palette.heroOverlay }]}
                >
                  <View style={styles.heroSecondaryInner}>
                    <Icon name="add" size={17} color={palette.heroText} />
                    <Text style={[styles.heroLink, { color: palette.heroText }]} numberOfLines={1}>{t("home.emptyWorkout")}</Text>
                  </View>
                </SpringPress>
              ) : null}
            </View>
          )}
        </View>
      </StaggerReveal>

      <RetestTasks
        tasks={data.retests.map((item) => {
          const next = planned.find(({ tests }) => tests.includes(item.rule.exerciseId));
          return { ...item, inWorkout: next ? { name: next.session.name, start: () => void startPlanned(next) } : null };
        })}
        focus={retest ? { exerciseId: retest, tap: tap ?? retest } : null}
        busy={starting !== null}
        retests={retests}
        onTest={(item) => void testNow(item)}
        onChange={reload}
      />
      {retests.sheet}

      <StaggerReveal delay={40}>
        <TodayStatusCard
          analysis={data.status}
          onCheckIn={() => { setStatusSheetNonce((n) => n + 1); setStatusSheetOpen(true); }}
          onDetails={() => router.push("/status" as never)}
        />
      </StaggerReveal>

      {data ? <GoalsArea daily={data.daily} weekly={data.weekly} /> : null}

      {statusSheetOpen ? (
        <StatusCheckInSheet
          key={`today-status-${statusSheetNonce}`}
          visible
          dateKey={toDateKey(now)}
          initialEntry={data.status.todayEntry}
          perfConfig={data.perfConfig}
          onSaved={async () => {
            const next = await loadHome();
            setData(next);
          }}
          onClose={() => setStatusSheetOpen(false)}
        />
      ) : null}

      {inProgressSheet}
      <StartFromProgramSheet
        visible={chooserOpen}
        onClose={() => setChooserOpen(false)}
        onStarted={(workoutId) => { setChooserOpen(false); router.push({ pathname: "/workout/[id]", params: { id: workoutId } }); }}
        onBlocked={(open, retry) => { setChooserOpen(false); block(open, retry); }}
        onError={(message) => { setChooserOpen(false); setNotice({ message }); }}
      />

      {others.length > 0 ? (
        <ListGroup>
          {others.map((item) => (
            <ListRow
              key={item.program.id}
              icon="barbell-outline"
              title={t("userProgram.nextShort", { name: item.session.name })}
              subtitle={item.program.name}
              onPress={() => router.push({ pathname: "/program/user/[id]", params: { id: item.program.id } })}
            />
          ))}
        </ListGroup>
      ) : null}

      <StaggerReveal delay={80}>
        <Card style={styles.weekCard}>
          <View style={styles.weekHeader}>
            <Label style={styles.weekTitle}>{t("home.weekTitle")}</Label>
            <View style={styles.weekCount}>
              {goalReached ? <Icon name="checkmark-circle" size={18} color={palette.success} /> : null}
              <Text style={[styles.weekCountText, { color: goalReached ? palette.success : palette.text }]}>{t("home.weekCount", { count: weeklySessions, target: weeklyTarget })}</Text>
            </View>
          </View>
          <AnimatedProgressFill
            progress={weeklyTarget > 0 ? weeklySessions / weeklyTarget : 0}
            color={goalReached ? palette.success : palette.accent}
            trackColor={palette.surfaceMuted}
            height={6}
            delay={140}
          />
          <View style={styles.days}>
            {week.map((day, index) => {
              const trained = day.count > 0;
              const isToday = index === todayIndex;
              const date = new Date(`${day.date}T12:00:00`);
              return (
                <View
                  key={day.date}
                  accessible
                  accessibilityLabel={`${date.toLocaleDateString(i18n.language, { weekday: "long" })}: ${trained ? t("home.dayTrained") : t("home.dayRest")}`}
                  style={styles.day}
                >
                  <AnimatedDayBadge
                    index={index}
                    trained={trained}
                    isToday={isToday}
                    backgroundColor={trained ? palette.accent : palette.surfaceMuted}
                    borderColor={isToday ? palette.accentStrong : "transparent"}
                  >
                    {trained ? <Icon name="checkmark" size={16} color={palette.accentText} /> : null}
                  </AnimatedDayBadge>
                  <Text style={[styles.dayLabel, { color: isToday ? palette.text : palette.textMuted }]}>{date.toLocaleDateString(i18n.language, { weekday: "narrow" })}</Text>
                </View>
              );
            })}
          </View>
        </Card>
      </StaggerReveal>

      {weekBest ? (
        <ListGroup>
          <ListRow
            icon="trophy"
            tint={palette.record}
            title={personalBestName(weekBest, t)}
            subtitle={t("home.weekBest")}
            onLongPress={() => openExercisePage(weekBest.exerciseId)}
            longPressLabel={t("logger.openExercise")}
            trailing={<Text style={[styles.bestValue, { color: palette.text }]}>{formatBestValue(weekBest)}</Text>}
          />
        </ListGroup>
      ) : null}

      <StaggerReveal delay={160} style={styles.quickSection}>
        <SectionTitle title={t("home.quick")} />
        {last && !active ? (
          <ListGroup>
            <ListRow
              icon="repeat"
              title={t("home.repeatLast")}
              subtitle={repeating ? t("programBuilder.starting") : t("home.repeatLastBody", { name: last.name, date: last.startedAt.toLocaleDateString(i18n.language, { weekday: "short", day: "numeric", month: "short" }) })}
              onPress={() => void repeatLast(last.id)}
            />
          </ListGroup>
        ) : null}
        <View style={styles.quickGrid}>
          {primaryTools.map((tool) => (
            <SpringPress
              key={tool.key}
              onPress={tool.onPress}
              accessibilityLabel={`${tool.title}, ${tool.subtitle}`}
              style={[
                styles.quickTile,
                largeText && styles.quickTileLarge,
                { backgroundColor: palette.surface, borderColor: palette.border },
              ]}
            >
              <View style={styles.quickTileInner}>
                <View style={[styles.quickIconBox, { backgroundColor: palette.accentSoft }]}>
                  <Icon name={tool.icon} size={18} color={palette.accentStrong} />
                </View>
                <Text numberOfLines={2} style={[styles.quickTitle, { color: palette.text }]}>{tool.title}</Text>
                <Text numberOfLines={2} style={[styles.quickSubtitle, { color: palette.textMuted }]}>{tool.subtitle}</Text>
              </View>
            </SpringPress>
          ))}
        </View>
        {secondaryTools.length > 0 ? (
          <>
            {moreToolsOpen ? (
              <Unfold><ListGroup>
                {secondaryTools.map((tool) => (
                  <ListRow
                    key={tool.key}
                    icon={tool.icon}
                    title={tool.title}
                    subtitle={tool.subtitle}
                    onPress={tool.onPress}
                  />
                ))}
              </ListGroup></Unfold>
            ) : null}
            <ActionButton
              variant="ghost"
              compact
              icon={moreToolsOpen ? "chevron-up" : "chevron-down"}
              label={t(moreToolsOpen ? "home.lessTools" : "home.moreTools", { count: secondaryTools.length })}
              onPress={() => setMoreToolsOpen((open) => !open)}
            />
          </>
        ) : null}
      </StaggerReveal>
    </Screen>
  );
}

const baseStyles = StyleSheet.create({
  topline: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  date: { flex: 1, fontSize: 14 },
  streakPill: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 12, minHeight: 32, paddingVertical: 4, borderRadius: radii.pill },
  streakText: { fontFamily: fonts.display, fontSize: 17 },
  greeting: { marginTop: -6, fontSize: 28, lineHeight: 32 },
  hero: { borderRadius: radii.surface, padding: 16, gap: 12 },
  heroPlaceholder: { minHeight: 200 },
  heroWeek: { gap: 6, marginTop: 6 },
  heroCopy: { gap: 4 },
  heroPill: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", paddingHorizontal: 10, paddingVertical: 4, borderRadius: radii.pill },
  heroPillText: { fontFamily: fonts.monoSemibold, fontSize: 12, lineHeight: 16, textTransform: "uppercase" },
  heroTitle: { fontFamily: fonts.display, fontSize: 28, lineHeight: 32 },
  heroBody: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22, opacity: 0.88 },
  heroSecondaryRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  heroSecondaryPill: { flexGrow: 1, flexBasis: 130, minHeight: MIN_TOUCH_TARGET, borderRadius: radii.control },
  heroSecondaryInner: { flex: 1, flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 6, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs },
  heroLink: { flexShrink: 1, fontFamily: fonts.semibold, fontSize: 14, lineHeight: 20, textAlign: "center" },
  weekCard: { gap: 12 },
  weekHeader: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 8 },
  weekTitle: { fontSize: 14 },
  weekCount: { flexDirection: "row", alignItems: "center", gap: 4 },
  weekCountText: { fontFamily: fonts.semibold, fontSize: 15 },
  // Seven equal columns: at a large interface size the squares shrink to fit instead of running off the card.
  days: { flexDirection: "row", gap: 4 },
  day: { flex: 1, minWidth: 0, alignItems: "center", gap: 6 },
  dayLabel: { fontFamily: fonts.semibold, fontSize: 12, textTransform: "capitalize" },
  bestValue: { fontFamily: fonts.display, fontSize: 22 },
  quickSection: { gap: spacing.sm },
  quickGrid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  quickTile: { flexGrow: 1, flexBasis: "48%", borderWidth: 1, borderRadius: radii.surface, minHeight: MIN_TOUCH_TARGET },
  quickTileLarge: { flexBasis: "100%" },
  quickTileInner: { flex: 1, padding: spacing.md, gap: 6 },
  quickIconBox: { width: 36, height: 36, borderRadius: radii.control, alignItems: "center", justifyContent: "center" },
  quickTitle: { fontFamily: fonts.semibold, fontSize: 15, lineHeight: 20 },
  quickSubtitle: { fontFamily: fonts.body, fontSize: 13, lineHeight: 18 },
});
