import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActionButton, Sheet } from '../../shared/components/ui';
import { TempoEditor } from './TempoEditor';

/** The usual tempo of an exercise, from its page. Closing the sheet keeps what was chosen. */
export function TempoSheet({ name, initial, onSave, onClose }: { name: string; initial: string | null; onSave: (tempo: string | null) => void; onClose: () => void }) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(initial);
  const close = () => { if (draft !== initial) onSave(draft); onClose(); };
  return (
    <Sheet visible onClose={close} title={t('tempo.title')} subtitle={name} body={t('tempo.usualBody')}>
      <TempoEditor value={draft} onChange={setDraft} />
      <ActionButton label={t('logger.done')} onPress={close} />
    </Sheet>
  );
}
