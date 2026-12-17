import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { readExerciseRest, writeExerciseRest, type SetKind } from './restDefaults';
import { setEntryRest, setUnilateralRest, type SessionExercise } from './repository';
import { DurationField } from '../../shared/components/DateTimePickers';
import { Chip, Label, MenuGroup, SegmentedControl } from '../../shared/components/ui';
import { formatClock } from '../../shared/utils/format';

const REST_STEP_SEC = 15;
const WORKING_REST_PRESETS = [0, 60, 90, 120, 150, 180, 240];
const WARMUP_REST_PRESETS = [0, 30, 45, 60, 90, 120];

/** Rest after working sets and after warm-ups for one exercise; remembered for next workouts too. */
export function ExerciseRestFields({ exercise, onSaved }: { exercise: SessionExercise; onSaved: () => void }) {
  const { t } = useTranslation();
  const { entryId, exerciseId } = exercise;
  const unilateral = Boolean(exercise.unilateral) || exercise.sets.some((set) => set.pairId);
  const [mode, setMode] = useState<'side' | 'pair'>(exercise.unilateralRestMode ?? 'pair');
  const [defaultSaved, setDefaultSaved] = useState(false);
  const [rest, setRest] = useState(() => ({ working: readExerciseRest(exerciseId, 'working'), warmup: readExerciseRest(exerciseId, 'warmup') }));
  const change = (kind: SetKind, seconds: number) => {
    setRest((current) => ({ ...current, [kind]: seconds }));
    writeExerciseRest(exerciseId, kind, seconds);
    void setEntryRest(entryId, kind, seconds).then(onSaved);
  };
  const formatRest = (seconds: number) => (seconds <= 0 ? t('timedMethod.toneNone') : formatClock(seconds));
  return (
    <MenuGroup title={t('logger.restGroup')}>
      <DurationField
        label={t('logger.restWorking')}
        value={rest.working}
        min={0}
        max={600}
        step={REST_STEP_SEC}
        quickDeltas={[-30, -15, 15, 30]}
        presets={WORKING_REST_PRESETS}
        format={formatRest}
        onChange={(value) => change('working', value)}
      />
      <DurationField
        label={t('logger.restWarmup')}
        value={rest.warmup}
        min={0}
        max={600}
        step={REST_STEP_SEC}
        quickDeltas={[-30, -15, 15, 30]}
        presets={WARMUP_REST_PRESETS}
        format={formatRest}
        onChange={(value) => change('warmup', value)}
      />
      {unilateral ? <>
        <Label>{t('logger.unilateralRest')}</Label>
        <SegmentedControl<'side' | 'pair'>
          value={mode}
          onChange={(next) => { setMode(next); void setUnilateralRest(entryId, next).then(onSaved); }}
          options={[{ value: 'pair', label: t('logger.unilateralRestPair') }, { value: 'side', label: t('logger.unilateralRestSide') }]}
        />
        <Chip icon={defaultSaved ? 'checkmark' : undefined} label={defaultSaved ? t('logger.unilateralRestSaved') : t('logger.unilateralRestDefault')} selected={defaultSaved} onPress={() => void setUnilateralRest(entryId, mode, true).then(() => { setDefaultSaved(true); onSaved(); })} />
      </> : null}
    </MenuGroup>
  );
}
