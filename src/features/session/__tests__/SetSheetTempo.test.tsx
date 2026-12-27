import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import i18n from '../../../shared/i18n';
import { ThemeProvider } from '../../../shared/theme/ThemeProvider';
import type { SessionExercise, SessionSet } from '../repository';
import { SetSheet } from '../SetSheet';

jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useSegments: () => [] }));
jest.mock('../repository', () => ({ setTempo: jest.fn(async () => 1), updateSetNote: jest.fn(async () => undefined) }));
jest.mock('../../equipment/useEquipment', () => ({ useEquipment: () => ({ catalog: null }) }));
jest.mock('../../equipment/SetBandsField', () => ({ SetBandsField: () => null }));
jest.mock('../../../db/client', () => ({ db: {}, initializeDatabase: jest.fn(async () => undefined) }));
jest.mock('../../vbt/repository', () => ({ getVbtBadgesForSetIds: jest.fn(async () => new Map()), getVbtExerciseConfig: jest.fn(async () => null) }));
const { setTempo } = jest.requireMock('../repository') as { setTempo: jest.Mock };

const t = i18n.t.bind(i18n);
const metrics = { frame: { x: 0, y: 0, width: 360, height: 780 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const set = (id: string, tempo: string | null, done = false) => ({ id, kind: 'working', side: 'both', reps: 8, durationSec: null, distanceM: null, addedLoadKg: 0, bands: [], note: null, clipCount: 0, rpe: null, formRating: null, romRating: null, restSec: null, cluster: null, tempo, completedAt: done ? new Date() : null }) as unknown as SessionSet;
const open = (sets: SessionSet[], finished = false) => render(
  <SafeAreaProvider initialMetrics={metrics}><ThemeProvider>
    <SetSheet exercise={{ entryId: 'entry', exerciseId: 'dip', name: 'Dip', metric: 'reps', sets } as unknown as SessionExercise} set={sets[0]} initialView="tempo" finished={finished} onClose={jest.fn()} onChanged={jest.fn(async () => undefined)} onRemoved={jest.fn()} onToggleWarmup={jest.fn()} />
  </ThemeProvider></SafeAreaProvider>,
);
const pick = (tempo: string) => fireEvent.press(screen.getByRole('button', { name: new RegExp(tempo) }));
const done = () => act(async () => { fireEvent.press(screen.getByRole('button', { name: t('logger.done') })); });
beforeEach(() => setTempo.mockClear());

it('puts a new tempo on every set still to do', async () => {
  open([set('a', null), set('b', null)]);
  pick('30X0');
  await done();
  expect(setTempo.mock.calls).toEqual([[{ setId: 'a' }, '30X0'], [{ entryId: 'entry' }, '30X0']]);
});

it('writes nothing when nothing changed', async () => {
  open([set('a', '30X0'), set('b', '40X0')]);
  await done();
  expect(setTempo).not.toHaveBeenCalled();
});

it('leaves different tempos alone unless asked, then spreads this one even if unchanged', async () => {
  open([set('a', '30X0'), set('b', '40X0')]);
  pick('22X0');
  await done();
  expect(setTempo.mock.calls).toEqual([[{ setId: 'a' }, '22X0']]);
  screen.unmount();
  setTempo.mockClear();
  open([set('a', '30X0', true), set('b', null, true)], true);
  fireEvent.press(screen.getByRole('switch', { name: t('tempo.allSets') }));
  await done();
  expect(setTempo).toHaveBeenCalledWith({ entryId: 'entry' }, '30X0');
});
