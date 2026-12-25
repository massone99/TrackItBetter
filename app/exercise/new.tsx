import { zodResolver } from '@hookform/resolvers/zod';
import { router, useLocalSearchParams } from 'expo-router';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { createCustomExercise, updateExercise } from '../../src/features/exercises/customRepository';
import { ClassificationChoices } from '../../src/features/exercises/ClassificationChoices';
import {
  chooseMainCategory,
  EMPTY_EXERCISE_FORM,
  EXERCISE_CATEGORIES,
  EXERCISE_METRICS,
  exerciseFormSchema,
  exerciseToFormValues,
  formValuesToInput,
  toggleExtraCategory,
  type ExerciseFormInput,
  type ExerciseFormValues,
} from '../../src/features/exercises/exerciseForm';
import { MOBILITY_MODES } from '../../src/features/exercises/mobilityMode';
import { ApparatusField } from '../../src/features/equipment/ApparatusField';
import { Body, Chip, FooterAction, Label, PageHeading, Screen, TextField, ListGroup, SwitchRow, tapFeedback } from '../../src/shared/components/ui';
import { addExerciseToCompletedWorkout, addExerciseToWorkout, canHoldSets, replaceCompletedExercise, switchEntryExercise } from '../../src/features/session/repository';
import { getExerciseById } from '../../src/features/exercises/repository';
import { setPendingExercise } from '../../src/features/programs/pendingExercise';
import { useTheme } from '../../src/shared/theme/ThemeProvider';
import { useScaledStyles } from '../../src/shared/theme/useScaledStyles';
import { useSaveOnLeave } from '../../src/shared/forms/useSaveOnLeave';
import { goBack } from '../../src/shared/navigation/goBack';
import { Chevron, Unfold } from '../../src/shared/components/Unfold';
import { spacing } from '../../src/shared/theme/tokens';

export default function NewExerciseRoute() {
  const styles = useScaledStyles(baseStyles);
  // Set when opened from an active workout: the new exercise is added to it right away.
  // Set when editing an existing exercise (catalog or custom) instead of creating one.
  // Set when opened from the program builder: the new exercise goes into that workout of the program.
  // Set when opened from a finished (past) workout: the exercise is added to it as done.
  // `name` prefills the name field, e.g. what was searched for in a picker before choosing "create".
  // `replaceEntry` (with `addTo` or `addToPast`) makes the new exercise take the place of that exercise of the workout; `replaceProgramExercise` (with `addToProgram`) does the same for a program workout.
  const { addTo, addToPast, addToProgram, edit, name: suggestedName, replaceEntry, replaceProgramExercise, metric: likeMetric, category: likeCategory } = useLocalSearchParams<{ metric?: string; category?: string; addTo?: string; addToPast?: string; addToProgram?: string; edit?: string; name?: string; replaceEntry?: string; replaceProgramExercise?: string }>();
  // `metric` and `category` (with `replaceEntry`) are those of the exercise replaced: the new one starts from them.
  const like = replaceEntry ? { metric: EXERCISE_METRICS.find((metric) => metric === likeMetric), category: EXERCISE_CATEGORIES.find((category) => category === likeCategory) } : {};
  // In a finished workout the new exercise has to hold the sets already logged.
  const metrics = addToPast && like.metric ? EXERCISE_METRICS.filter((metric) => canHoldSets(metric, like.metric!, [{ addedLoadKg: 1 }])) : EXERCISE_METRICS;
  const { t, i18n } = useTranslation();
  const { palette } = useTheme();
  const [saving, setSaving] = useState(false);
  // Why the last save failed, shown with the message so a failure on a phone can be reported.
  const [saveError, setSaveError] = useState<string | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const { control, handleSubmit, reset, setValue, getValues, formState: { errors, isDirty } } = useForm<ExerciseFormInput, unknown, ExerciseFormValues>({
    resolver: zodResolver(exerciseFormSchema),
    defaultValues: { ...EMPTY_EXERCISE_FORM, name: edit ? EMPTY_EXERCISE_FORM.name : suggestedName?.slice(0, 80) ?? EMPTY_EXERCISE_FORM.name, ...(like.metric ? { metric: like.metric } : {}), ...(like.category ? { category: like.category } : {}) },
  });
  const [category, extraCategories, movementTags, movementGroup, mobilityMode, apparatusIds, defaultApparatusId, apparatusAffectsDifficulty] = useWatch({ control, name: ['category', 'extraCategories', 'movementTags', 'movementGroup', 'mobilityMode', 'apparatusIds', 'defaultApparatusId', 'apparatusAffectsDifficulty'] });
  const isMobility = category === 'mobility' || extraCategories.includes('mobility');
  const detailErrors = Boolean(errors.equipment || errors.cues || errors.demoUrl);

  useEffect(() => {
    if (!edit) return;
    void getExerciseById(edit).then((exercise) => {
      if (exercise) reset(exerciseToFormValues(exercise));
    });
  }, [edit, reset]);

  const save = async (values: ExerciseFormValues) => {
    if (saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      const input = formValuesToInput(values);
      if (edit) {
        await updateExercise(edit, input);
        allowLeave();
        goBack({ pathname: '/exercise/[id]', params: { id: edit } });
        return;
      }
      const id = await createCustomExercise(input);
      if (addToProgram) {
        setPendingExercise({ sessionId: addToProgram, exerciseId: id, metric: input.metric, replaceId: replaceProgramExercise });
        goBack('/program-builder');
      } else if (addToPast) {
        if (replaceEntry) await replaceCompletedExercise(replaceEntry, id);
        else await addExerciseToCompletedWorkout(addToPast, id);
        goBack({ pathname: '/workout/history/[id]', params: { id: addToPast } });
      } else if (addTo) {
        if (replaceEntry) await switchEntryExercise(replaceEntry, id);
        else await addExerciseToWorkout(addTo, id);
        goBack({ pathname: '/workout/[id]', params: { id: addTo } });
      } else {
        router.replace({ pathname: '/exercise/[id]', params: { id } });
      }
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  // Hidden detail fields with an error open up so the message is never out of sight.
  const submit = () => void handleSubmit(save, (invalid) => {
    if (invalid.equipment || invalid.cues || invalid.demoUrl) setDetailsOpen(true);
  })();

  // Editing autosaves on the way out: back (header, gesture or system) saves valid changes, invalid ones are dropped.
  const { allowLeave } = useSaveOnLeave({
    dirty: Boolean(edit) && isDirty,
    save: () => new Promise<boolean>((resolve) => {
      void handleSubmit(
        async (values) => { await updateExercise(edit!, formValuesToInput(values)); resolve(true); },
        () => resolve(false),
      )().catch(() => resolve(false));
    }),
  });

  const pickMain = (next: (typeof EXERCISE_CATEGORIES)[number]) => {
    const picked = chooseMainCategory(getValues(), next);
    setValue('category', picked.category);
    setValue('extraCategories', picked.extraCategories);
  };

  return (
    <Screen footer={<FooterAction icon="checkmark" label={saving ? t('customExercise.saving') : t('common.save')} disabled={saving} onPress={submit} />}>
      <PageHeading title={edit ? t('customExercise.editTitle') : t('customExercise.title')} subtitle={edit ? t('customExercise.editSubtitle') : undefined} />

      <Controller control={control} name="name" render={({ field: { onChange, onBlur, value } }) => (
        <TextField
          label={t('customExercise.name')}
          autoCapitalize="words"
          maxLength={80}
          returnKeyType="done"
          value={value}
          onChangeText={onChange}
          onBlur={onBlur}
          placeholder={t('customExercise.namePlaceholder')}
          error={errors.name ? t(errors.name.message ?? 'customExercise.errors.name') : null}
        />
      )} />

      <View style={styles.field}>
        <Label>{t('customExercise.metric')}</Label>
        <Controller control={control} name="metric" render={({ field: { onChange, value } }) => (
          <View style={styles.choices}>
            {metrics.map((metric) => <Chip key={metric} label={t(`customExercise.metrics.${metric}`)} selected={value === metric} onPress={() => onChange(metric)} />)}
          </View>
        )} />
      </View>

      <View style={styles.field}>
        <Controller control={control} name="unilateral" render={({ field: { onChange, value } }) => {
          const label = t('customExercise.unilateral', { defaultValue: i18n.language.startsWith('it') ? 'Monolaterale' : 'Unilateral' });
          return <ListGroup><SwitchRow title={label} value={value === true} onChange={onChange} /></ListGroup>;
        }} />
      </View>

      <ApparatusField
        value={{ ids: apparatusIds ?? [], defaultId: defaultApparatusId ?? null, affectsDifficulty: apparatusAffectsDifficulty === true }}
        onChange={(next) => {
          setValue('apparatusIds', next.ids, { shouldDirty: true });
          setValue('defaultApparatusId', next.defaultId, { shouldDirty: true });
          setValue('apparatusAffectsDifficulty', next.affectsDifficulty, { shouldDirty: true });
        }}
      />

      <View style={styles.field}>
        <Label>{t('customExercise.category')}</Label>
        <View style={styles.choices}>
          {EXERCISE_CATEGORIES.map((item) => {
            const label = t(`library.category.${item}`);
            return <Chip key={item} label={label} accessibilityLabel={`${t('customExercise.category')}: ${label}`} selected={category === item} onPress={() => pickMain(item)} />;
          })}
        </View>
      </View>

      <View style={styles.field}>
        <Label>{t('customExercise.extraCategories')}</Label>
        <View style={styles.choices}>
          {EXERCISE_CATEGORIES.filter((item) => item !== category).map((item) => {
            const label = t(`library.category.${item}`);
            return (
              <Chip
                key={item}
                label={label}
                accessibilityLabel={`${t('customExercise.extraCategories')}: ${label}`}
                selected={extraCategories.includes(item)}
                onPress={() => setValue('extraCategories', toggleExtraCategory(getValues('extraCategories'), item))}
              />
            );
          })}
        </View>
      </View>

      {isMobility ? (
        <View style={styles.field}>
          <Label>{t('customExercise.mobilityMode.title')}</Label>
          <View style={styles.choices}>
            {MOBILITY_MODES.map((mode) => <Chip key={mode} label={t(`customExercise.mobilityMode.${mode}`)} selected={mobilityMode === mode} onPress={() => setValue('mobilityMode', mobilityMode === mode ? null : mode)} />)}
          </View>
          <Body style={{ color: palette.textMuted }}>{mobilityMode ? t(`customExercise.mobilityMode.${mobilityMode}Hint`) : t('customExercise.mobilityMode.hint')}</Body>
        </View>
      ) : null}

      <ClassificationChoices
        movementTags={movementTags ?? []}
        movementGroup={movementGroup}
        onTagsChange={(value) => { setValue('movementTags', value); setValue('movementTag', value[0] ?? null); }}
        onGroupChange={(value) => setValue('movementGroup', value)}
      />

      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: detailsOpen || detailErrors }}
        onPress={() => { tapFeedback('selection'); setDetailsOpen((open) => !open); }}
        style={({ pressed }) => [styles.detailsToggle, { borderColor: palette.border }, pressed && { opacity: 0.7 }]}
      >
        <Label>{t('customExercise.details')}</Label>
        <Chevron open={detailsOpen || detailErrors} size={18} color={palette.textMuted} />
      </Pressable>

      {detailsOpen || detailErrors ? (
        <Unfold style={styles.unfold}>
          <Controller control={control} name="equipment" render={({ field: { onChange, onBlur, value } }) => (
            <TextField
              label={t('customExercise.equipment')}
              maxLength={240}
              value={value}
              onChangeText={onChange}
              onBlur={onBlur}
              placeholder={t('customExercise.equipmentPlaceholder')}
              error={errors.equipment ? t(errors.equipment.message ?? 'customExercise.errors.equipmentLength') : null}
            />
          )} />
          <Controller control={control} name="cues" render={({ field: { onChange, onBlur, value } }) => (
            <TextField
              label={t('customExercise.cues')}
              multiline
              value={value}
              onChangeText={onChange}
              onBlur={onBlur}
              placeholder={t('customExercise.cuesPlaceholder')}
              hint={t('customExercise.cuesHint')}
              error={errors.cues ? t(errors.cues.message ?? 'customExercise.errors.cuesLength') : null}
            />
          )} />
          <Controller control={control} name="demoUrl" render={({ field: { onChange, onBlur, value } }) => (
            <TextField
              label={t('logger.reference')}
              value={value}
              onChangeText={onChange}
              onBlur={onBlur}
              placeholder={t('logger.referencePlaceholder')}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              error={errors.demoUrl ? t('logger.referenceInvalid') : null}
            />
          )} />
        </Unfold>
      ) : null}

      {saveError !== null ? <Body accessibilityRole="alert" style={{ color: palette.warning }}>{`${t('customExercise.errors.save')} (${saveError})`}</Body> : null}
    </Screen>
  );
}

const baseStyles = StyleSheet.create({
  unfold: { gap: spacing.md },
  field: { gap: 8 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  detailsToggle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 48, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 12 },
});
