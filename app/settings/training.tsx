import { bumpFinishedVersion } from "../../src/db/cache";
import { getRmTable } from "../../src/domain/rmTable";
import { useFocusEffect } from "expo-router";
import { useBooleanPreference } from "../../src/shared/settings/useBooleanPreference";
import { useCallback, useState } from "react";
import { StyleSheet, View } from "react-native";
import { spacing } from "../../src/shared/theme/tokens";
import { useScaledStyles } from "../../src/shared/theme/useScaledStyles";
import { useTranslation } from "react-i18next";
import { Card, ListGroup, PageHeading, Screen, SectionTitle, SegmentedControl, Stepper, SwitchRow } from "../../src/shared/components/ui";
import { HelpTopicButton } from "../../src/shared/components/Help";
import { DurationField } from "../../src/shared/components/DateTimePickers";
import {
  NarrationAudioEditor,
  NarrationSectionToggle,
  NarrationVoiceEditor,
  summarizeAudioSettings,
  summarizeVoiceSettings,
} from "../../src/features/narration/NarrationConfigEditor";
import {
  MAX_NARRATION_FIRST_PREP_SEC,
  MAX_NARRATION_PREP_SEC,
  readNarrationSettings,
  writeNarrationSettings,
  type NarrationSettings,
} from "../../src/features/narration/settings";
import { readDefaultRest, writeDefaultRest } from "../../src/features/session/restDefaults";
import { MAX_HARD_RPE, MIN_HARD_RPE } from "../../src/domain/hardSets";
import { formatNumber } from "../../src/shared/utils/format";
import { saveRmTable, SET_RATINGS_KEY, COMPARE_MODE_KEY, readBooleanPreference, readCompareMode, readHardRpe, RPE_PROMPT_KEY, writeHardRpe, writePreference, type CompareMode } from "../../src/shared/settings/preferences";

/** Workout defaults: rest, the RPE row, what "last time" compares with, and narrated mode cues. */
export default function TrainingSettingsScreen() {
  const { t } = useTranslation();
  const styles = useScaledStyles(baseStyles);
  const [rmTable, setTable] = useState(getRmTable);
  const [rpePrompt, setRpePrompt] = useState(() => readBooleanPreference(RPE_PROMPT_KEY, true));
  const [compareMode, setCompareMode] = useState<CompareMode>(readCompareMode);
  const [hardRpe, setHardRpe] = useState(readHardRpe);
  const [ratings, setRatings] = useBooleanPreference(SET_RATINGS_KEY, true);
  const [narration, setNarration] = useState<NarrationSettings>(readNarrationSettings);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [audioOpen, setAudioOpen] = useState(false);
  const [rest, setRest] = useState(() => ({ working: readDefaultRest("working"), warmup: readDefaultRest("warmup") }));
  useFocusEffect(useCallback(() => {
    setNarration(readNarrationSettings());
    setRest({ working: readDefaultRest("working"), warmup: readDefaultRest("warmup") });
  }, []));
  const changeRest = (kind: "working" | "warmup", seconds: number) => { setRest((current) => ({ ...current, [kind]: seconds })); writeDefaultRest(kind, seconds); };
  const updateNarration = (patch: Partial<NarrationSettings>) => {
    setNarration((current) => ({ ...current, ...patch }));
    writeNarrationSettings(patch);
  };
  return (
    <Screen>
      <PageHeading title={t("simple.workoutDefaults")} />
      <SectionTitle title={t("profile.restTitle")} action={<HelpTopicButton title={t("profile.restTitle")} sections={[{ body: t("profile.restHint") }]} />} />
      <Card>
        <DurationField label={t("logger.restWorking")} value={rest.working} max={600} presets={[30, 60, 90, 120, 180]} format={(seconds) => t("userProgram.secondsValue", { value: seconds })} onChange={(value) => changeRest("working", value)} />
        <DurationField label={t("logger.restWarmup")} value={rest.warmup} max={600} presets={[30, 60, 90, 120, 180]} format={(seconds) => t("userProgram.secondsValue", { value: seconds })} onChange={(value) => changeRest("warmup", value)} />
      </Card>
      <ListGroup>
        <SwitchRow icon="options-outline" title={t("profile.ratings")} value={ratings} onChange={setRatings} />
        <SwitchRow
          icon="speedometer-outline"
          title={t("profile.rpePrompt")}
          subtitle={t("profile.rpePromptHint")}
          value={rpePrompt}
          onChange={(next) => { setRpePrompt(next); writePreference(RPE_PROMPT_KEY, String(next)); }}
        />
      </ListGroup>
      <SectionTitle title={t("hardSets.title")} action={<HelpTopicButton title={t("hardSets.title")} sections={[{ body: t("hardSets.settingHint") }]} />} />
      <Card>
        <Stepper layout="row" label={t("hardSets.setting")} value={hardRpe} display={`RPE ${formatNumber(hardRpe)}+`} step={0.5} min={MIN_HARD_RPE} max={MAX_HARD_RPE} onChange={(next) => { setHardRpe(next); writeHardRpe(next); }} />
      </Card>
      <SectionTitle title={t("rmTable.title")} action={<HelpTopicButton title={t("rmTable.title")} sections={[{ label: t("rmTable.a"), body: t("rmTable.medium") }, { label: t("rmTable.b"), body: t("rmTable.low") }, { body: t("rmTable.scope") }]} />} />
      <Card>
        <SegmentedControl
          value={rmTable}
          onChange={(next) => { saveRmTable(next); bumpFinishedVersion(); setTable(next); }}
          options={[{ value: "A", label: t("rmTable.a") }, { value: "B", label: t("rmTable.b") }]}
        />
      </Card>
      <SectionTitle title={t("compare.profileTitle")} action={<HelpTopicButton title={t("compare.profileTitle")} sections={[{ body: t("compare.profileHint") }]} />} />
      <Card>
        <SegmentedControl
          value={compareMode}
          onChange={(next) => { setCompareMode(next); writePreference(COMPARE_MODE_KEY, next); }}
          options={[{ value: "session", label: t("compare.modeSession") }, { value: "any", label: t("compare.modeAny") }]}
        />
      </Card>
      <View style={styles.narration}>
        <SectionTitle title={t("narration.title")} action={<HelpTopicButton title={t("narration.title")} sections={[{ label: t("narration.firstSetPrep"), body: t("narration.firstSetPrepHint") }, { label: t("narration.prep"), body: t("narration.prepHint") }]} />} />
        <Card style={styles.timing}>
          <View style={styles.preparation}>
            <DurationField label={t("narration.firstSetPrep")} value={narration.firstPrepSec} min={0} max={MAX_NARRATION_FIRST_PREP_SEC} step={1} presets={[0, 5, 10, 15, 20]} format={(seconds) => seconds === 0 ? t("narration.prepOff") : t("userProgram.secondsValue", { value: seconds })} onChange={(value) => updateNarration({ firstPrepSec: value })} />
          </View>
          <View style={styles.preparation}>
            <DurationField label={t("narration.prep")} value={narration.prepSec} min={0} max={MAX_NARRATION_PREP_SEC} step={1} presets={[0, 3, 5, 10]} format={(seconds) => seconds === 0 ? t("narration.prepOff") : t("userProgram.secondsValue", { value: seconds })} onChange={(value) => updateNarration({ prepSec: value })} />
          </View>
        </Card>
        <NarrationSectionToggle
          icon={narration.voiceEnabled ? "volume-high-outline" : "volume-mute-outline"}
          title={t("narration.voiceSection")}
          summary={summarizeVoiceSettings(narration, t)}
          expanded={voiceOpen}
          onToggle={() => setVoiceOpen((open) => !open)}
        />
        {voiceOpen ? <NarrationVoiceEditor settings={narration} onChange={updateNarration} /> : null}
        <NarrationSectionToggle
          icon="options-outline"
          title={t("narration.audioSection")}
          summary={summarizeAudioSettings(narration, t)}
          expanded={audioOpen}
          onToggle={() => setAudioOpen((open) => !open)}
        />
        {audioOpen ? <NarrationAudioEditor settings={narration} onChange={updateNarration} /> : null}
      </View>
    </Screen>
  );
}

const baseStyles = StyleSheet.create({
  narration: { gap: spacing.md, marginTop: spacing.xs },
  timing: { paddingVertical: spacing.lg, gap: spacing.lg },
  preparation: { gap: spacing.sm },
});
