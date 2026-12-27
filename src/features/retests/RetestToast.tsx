import { useTranslation } from 'react-i18next';
import { Toast } from '../../shared/components/ui';
import type { useRetestSheet } from './RetestSheet';

/** The messages of `useRetestSheet`, with Undo when there is something to put back. */
export function RetestToast({ retests, onChange, bottomOffset }: { retests: ReturnType<typeof useRetestSheet>; onChange: () => void; bottomOffset?: number }) {
  const { t } = useTranslation();
  const undo = retests.notice?.undo;
  return (
    <Toast
      message={retests.notice?.message ?? null}
      actionLabel={undo ? t('userProgram.undo') : undefined}
      onAction={undo ? () => { undo().then(onChange, () => retests.say(t('retests.saveError'))); } : undefined}
      onHide={retests.clear}
      bottomOffset={bottomOffset}
    />
  );
}
