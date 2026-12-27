import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';
import i18n from '../../../shared/i18n';
import { ThemeProvider } from '../../../shared/theme/ThemeProvider';
import { TempoEditor } from '../TempoEditor';

jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useSegments: () => [] }));

const t = i18n.t.bind(i18n);
const changed = jest.fn();
function Editor({ initial }: { initial: string | null }) {
  const [value, setValue] = useState(initial);
  return <ThemeProvider><TempoEditor value={value} reps={8} onChange={(next) => { changed(next); setValue(next); }} /></ThemeProvider>;
}
beforeEach(() => changed.mockClear());

it('starts free, takes a ready-made tempo, and says it in words', () => {
  render(<Editor initial={null} />);
  expect(screen.getByText(t('tempo.noneBody'))).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: `${t('tempo.presets.negative')} · 30X0` }));
  expect(changed).toHaveBeenLastCalledWith('30X0');
  expect(screen.getByText(`${t('tempo.perRep', { value: 4 })} · ${t('tempo.perSet', { count: 8, value: 32 })}`)).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: t('tempo.none') }));
  expect(changed).toHaveBeenLastCalledWith(null);
});

it('changes one part at a time; below 1 s the lift is explosive', () => {
  render(<Editor initial="3010" />);
  const step = (phase: string, sign: string) => { const button = screen.getByRole('button', { name: `${t(`tempo.phase.${phase}`)} ${sign}` }); fireEvent(button, 'pressIn'); fireEvent.press(button); fireEvent(button, 'pressOut'); };
  step('up', '−');
  expect(changed).toHaveBeenLastCalledWith('30X0');
  step('bottom', '+');
  expect(changed).toHaveBeenLastCalledWith('31X0');
});

it('plays one rep in real time, naming each part, then stops', () => {
  jest.useFakeTimers();
  render(<Editor initial="21X0" />);
  fireEvent.press(screen.getByRole('button', { name: t('tempo.play') }));
  expect(screen.getAllByText(t('tempo.phase.down'))).toHaveLength(2);
  act(() => { jest.advanceTimersByTime(2000); });
  // Its row, the ready-made tempo of the same name, and the part being done.
  expect(screen.getAllByText(t('tempo.phase.bottom'))).toHaveLength(3);
  expect(screen.getAllByText(t('tempo.phase.down'))).toHaveLength(1);
  act(() => { jest.advanceTimersByTime(2000); });
  expect(screen.getByText(t('tempo.oneRep'))).toBeTruthy();
  jest.useRealTimers();
});
