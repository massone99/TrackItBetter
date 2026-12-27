import { useTranslation } from 'react-i18next';
import { ShowMore, usePaged } from '../../../shared/components/paging';
import { Body, ListGroup, ListRow, Sheet } from '../../../shared/components/ui';

/** Picks the exercise that trades places with `name`, in this workout and in the ones still to do. */
export function ExchangeSheet({ name, everywhere, choices, onChoose, onClose }: { name: string | null; everywhere: boolean; choices: readonly { id: string; name: string }[]; onChoose: (id: string) => void; onClose: () => void }) {
  const { t } = useTranslation();
  const { shown, remaining, more } = usePaged(choices, 20);
  return (
    <Sheet visible={name !== null} onClose={onClose} title={name ?? ''} subtitle={t('arrange.exchange')}>
      <Body>{t(everywhere ? 'arrange.exchangeHintAll' : 'arrange.exchangeHint')}</Body>
      <ListGroup>{shown.map((item) => <ListRow key={item.id} icon="swap-horizontal" title={item.name} onPress={() => onChoose(item.id)} />)}</ListGroup>
      <ShowMore remaining={remaining} onPress={more} />
    </Sheet>
  );
}
