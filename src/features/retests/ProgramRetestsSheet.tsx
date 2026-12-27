import { useTranslation } from 'react-i18next';
import { Label, ListGroup, ListRow, Sheet } from '../../shared/components/ui';
import { ShowMore, usePaged } from '../../shared/components/paging';
import type { Retest } from './repository';
import type { RetestTarget } from './RetestSheet';
import { ruleLine } from './text';

const PAGE = 20;

/** The exercises of a program with when each is tested again; those sized from a max come first, as an old one makes their sets wrong. */
export function ProgramRetestsSheet({ visible, exercises, fromMax, retests, suggested, onOpen, onClose }: {
  visible: boolean;
  exercises: readonly RetestTarget[];
  fromMax: ReadonlySet<string>;
  retests: readonly Retest[];
  /** Exercises the program's method advises to test again. */
  suggested: ReadonlySet<string>;
  onOpen: (target: RetestTarget) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const now = new Date();
  const ordered = [...exercises.filter((item) => fromMax.has(item.exerciseId)), ...exercises.filter((item) => !fromMax.has(item.exerciseId))];
  const { shown, remaining, more } = usePaged(ordered, PAGE);
  const row = (item: RetestTarget) => {
    const retest = retests.find(({ rule }) => rule.exerciseId === item.exerciseId);
    return (
      <ListRow
        key={item.exerciseId}
        icon={retest ? 'alarm' : 'alarm-outline'}
        title={item.name}
        subtitle={retest ? ruleLine(retest, now, t) : t(suggested.has(item.exerciseId) ? 'retests.suggested' : 'retests.none')}
        onPress={() => onOpen(item)}
      />
    );
  };
  const sections = [
    { title: t('retests.fromMax'), items: shown.filter((item) => fromMax.has(item.exerciseId)) },
    { title: t('retests.others'), items: shown.filter((item) => !fromMax.has(item.exerciseId)) },
  ].filter(({ items }) => items.length > 0);
  return (
    <Sheet visible={visible} onClose={onClose} title={t('retests.many')} body={t('retests.programBody')}>
      {sections.map(({ title, items }) => [
        sections.length > 1 ? <Label key={`${title}-title`}>{title}</Label> : null,
        <ListGroup key={title}>{items.map(row)}</ListGroup>,
      ])}
      <ShowMore remaining={remaining} onPress={more} />
    </Sheet>
  );
}
