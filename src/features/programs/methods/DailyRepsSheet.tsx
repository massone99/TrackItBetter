import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { EstablishedMax } from '../../../domain/maxSizing';
import type { UserProgram } from '../../../domain/userProgram';
import { ActionButton, Sheet } from '../../../shared/components/ui';
import { settleTyping } from '../../../shared/forms/settleTyping';
import { withStoredRetest } from '../../retests/methodRetest';
import { findMethod } from './index';
import { KBogesDailyReps } from './KBogesDailyReps';
import { firstTrainingWeek, type KBogesSettings } from './kboges';
import { editedByHand, tuneProgram } from './save';

/**
 * Daily rep targets of a block already going: turned on, changed or taken off without going through its settings. Closing
 * it in any way saves, and the page offers to undo.
 * Workouts changed by hand keep their changes, and what was trained is not touched.
 */
export function DailyRepsSheet({ program, nextGroupId, library, maxes, onSaved, onFailed, onClose }: {
  program: UserProgram;
  /** The group (week) of the next workout, to show that week first. */
  nextGroupId: string | null;
  library: ReadonlyMap<string, { name: string; metric: string }>;
  maxes: ReadonlyMap<string, EstablishedMax>;
  onSaved: (saved: UserProgram, before: UserProgram) => void;
  onFailed: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const method = findMethod(program.recipe?.method)!;
  const [settings, setSettings] = useState<KBogesSettings>(() => method.parse(program.recipe!.settings) as KBogesSettings);
  const latest = useRef(settings);
  useEffect(() => { latest.current = settings; });
  const [busy, setBusy] = useState(false);
  const [edited] = useState(() => editedByHand(program, method, [...library].map(([id, item]) => ({ id, ...item }))));
  const [startWeek] = useState(() => (program.groups ?? []).findIndex((group) => group.id === nextGroupId) + 1 - firstTrainingWeek(settings));
  const [initial] = useState(() => JSON.stringify(settings.dailyReps));

  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      // A number still being typed counts.
      await settleTyping();
      const chosen = latest.current;
      if (JSON.stringify(chosen.dailyReps) === initial) { onClose(); return; }
      const stored = await withStoredRetest(method, method.parse(program.recipe!.settings)) as KBogesSettings;
      const saved = await tuneProgram(program.id, method, { ...stored, dailyReps: chosen.dailyReps });
      if (!saved) throw new Error('Program not found');
      onSaved(saved, program);
    } catch {
      onFailed();
    }
  };

  return (
    <Sheet visible onClose={() => void save()} title={t('dailyReps.title')} subtitle={program.name} footer={<ActionButton label={t('generator.save')} disabled={busy} onPress={() => void save()} />}>
      <KBogesDailyReps settings={settings} onChange={setSettings} library={library} maxes={maxes} startWeek={startWeek} edited={edited} />
    </Sheet>
  );
}
