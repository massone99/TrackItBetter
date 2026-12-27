import { useCallback, useState } from "react";
import { useFocusEffect } from "expo-router";
import { useTranslation } from "react-i18next";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import {
  getReminderPermission,
  loadReminderSettings,
  ReminderPermission,
  ReminderSettings,
  requestReminderPermission,
  saveReminderSettings,
} from "../src/features/reminders/notifications";
import { ActionButton, Body, Card, Heading, Label, PageHeading, Screen, SkeletonCard, tapFeedback } from "../src/shared/components/ui";
import { HelpTopicButton } from "../src/shared/components/Help";
import { RetestList } from "../src/features/retests/RetestList";
import { useRetestSheet } from "../src/features/retests/RetestSheet";
import { RetestToast } from "../src/features/retests/RetestToast";
import { TimeField } from "../src/shared/components/DateTimePickers";
import { useTheme } from "../src/shared/theme/ThemeProvider";
import { useScaledStyles } from "../src/shared/theme/useScaledStyles";
import { radii } from '../src/shared/theme/tokens';

const weekdays = [
  { value: 1, key: "sun" },
  { value: 2, key: "mon" },
  { value: 3, key: "tue" },
  { value: 4, key: "wed" },
  { value: 5, key: "thu" },
  { value: 6, key: "fri" },
  { value: 7, key: "sat" },
] as const;

export default function RemindersScreen() {
  const styles = useScaledStyles(baseStyles);
  const { t, i18n } = useTranslation();
  const { palette } = useTheme();
  const [settings, setSettings] = useState<ReminderSettings>({ enabled: false, hour: 18, minute: 0, weekdays: [2, 4, 6] });
  const [permission, setPermission] = useState<ReminderPermission>("undetermined");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [version, setVersion] = useState(0);
  const reloadRetests = useCallback(() => setVersion((value) => value + 1), []);
  const retests = useRetestSheet(reloadRetests);

  const refresh = useCallback(async () => {
    if (Platform.OS === "web") {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [nextSettings, nextPermission] = await Promise.all([loadReminderSettings(), getReminderPermission()]);
      setSettings(nextSettings);
      setPermission(nextPermission);
      setError("");
    } catch {
      setError(t("reminders.errorLoad"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));

  const persist = async (enabled: boolean) => {
    if (saving) return;
    setSaving(true);
    setSaved(false);
    setError("");
    try {
      let nextPermission = permission;
      if (enabled) {
        nextPermission = await requestReminderPermission();
        setPermission(nextPermission);
        if (nextPermission !== "granted") {
          setError(t(nextPermission === "denied" ? "reminders.permissionDenied" : "reminders.permissionNeeded"));
          return;
        }
        if (settings.weekdays.length === 0) {
          setError(t("reminders.selectDay"));
          return;
        }
      }
      const nextSettings = { ...settings, enabled };
      await saveReminderSettings(nextSettings, t("reminders.notificationTitle"), t("reminders.notificationBody"));
      setSettings(nextSettings);
      setSaved(true);
    } catch {
      setError(t("reminders.errorSave"));
    } finally {
      setSaving(false);
    }
  };

  const toggleDay = (weekday: number) => {
    setSaved(false);
    setSettings((current) => ({
      ...current,
      weekdays: current.weekdays.includes(weekday)
        ? current.weekdays.filter((day) => day !== weekday)
        : [...current.weekdays, weekday].sort(),
    }));
  };

  if (Platform.OS === "web") {
    return <Screen overlay={<RetestToast retests={retests} onChange={reloadRetests} />}><PageHeading title={t("reminders.title")} subtitle={t("reminders.subtitle")} /><Card><Body>{t("reminders.platformUnavailable")}</Body></Card><RetestList version={version} retests={retests} /></Screen>;
  }

  return (
    <Screen overlay={<RetestToast retests={retests} onChange={reloadRetests} />}>
      <PageHeading title={t("reminders.title")} subtitle={t("reminders.subtitle")} action={<HelpTopicButton title={t("reminders.title")} sections={[{ body: t("reminders.scheduleHint") }]} />} />
      <Card>
        <View style={styles.statusRow}>
          <View style={styles.statusText}>
            <Heading>{t(settings.enabled ? "reminders.enabled" : "reminders.disabled")}</Heading>
            <Body>{t(permission === "granted" ? "reminders.permissionGranted" : "reminders.permissionNotGranted")}</Body>
          </View>
          <View style={[styles.statusDot, { backgroundColor: settings.enabled ? palette.accentStrong : palette.border }]} />
        </View>
        {loading ? <SkeletonCard lines={2} /> : null}
      </Card>

      <Card>
        <TimeField label={t("reminders.time")} hour={settings.hour} minute={settings.minute} locale={i18n.language} defaultOpen onChange={(hour, minute) => { setSaved(false); setSettings((current) => ({ ...current, hour, minute })); }} />
      </Card>

      <Card>
        <Label>{t("reminders.days")}</Label>
        <View style={styles.dayRow}>
          {weekdays.map(({ value, key }) => {
            const selected = settings.weekdays.includes(value);
            return (
              <Pressable
                key={value}
                accessibilityRole="button"
                accessibilityLabel={t(`reminders.weekdays.${key}`)}
                accessibilityState={{ selected }}
                onPress={() => { tapFeedback("selection"); toggleDay(value); }}
                style={({ pressed }) => [styles.day, { backgroundColor: selected ? palette.accent : palette.surfaceMuted, borderColor: selected ? palette.accentStrong : palette.border }, pressed && { opacity: 0.75 }]}
              >
                <Label style={{ color: selected ? palette.accentText : palette.textMuted, letterSpacing: 0 }}>{t(`reminders.weekdaysShort.${key}`)}</Label>
              </Pressable>
            );
          })}
        </View>
      </Card>

      {error ? <Body accessibilityRole="alert" style={{ color: palette.warning }}>{error}</Body> : null}
      {saved ? <Body style={{ color: palette.accentStrong }}>{t("reminders.saved")}</Body> : null}
      {!loading ? <ActionButton label={t(saving ? "reminders.saving" : settings.enabled ? "reminders.save" : "reminders.enable")} disabled={saving} onPress={() => void persist(true)} /> : null}
      {!loading && settings.enabled ? <ActionButton label={t("reminders.disable")} secondary disabled={saving} onPress={() => void persist(false)} /> : null}

      <RetestList version={version} retests={retests} />
    </Screen>
  );
}

const baseStyles = StyleSheet.create({
  statusRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  statusText: { flex: 1, gap: 5 },
  statusDot: { width: 13, height: 13, borderRadius: radii.control, marginLeft: 12 },
  // Seven days do not fit one row at 48 dp each on a phone: four on the first row, three on the second.
  dayRow: { flexDirection: "row", flexWrap: "wrap", gap: 5 },
  day: { flexBasis: "22%", flexGrow: 1, minHeight: 48, alignItems: "center", justifyContent: "center", borderRadius: radii.control, borderWidth: 1 },
});
