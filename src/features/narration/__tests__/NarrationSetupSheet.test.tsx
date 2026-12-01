import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import i18n from '../../../shared/i18n';
import { ThemeProvider } from '../../../shared/theme/ThemeProvider';
import { NarrationSetupSheet } from '../NarrationSetupSheet';

jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('../../../shared/audio/beeps', () => ({
  BEEP_TONES: ['none', 'soft', 'tick', 'sharp', 'double', 'go', 'bell', 'done'],
  isBeepTone: (v: unknown) => typeof v === 'string' && ['none', 'soft', 'tick', 'sharp', 'double', 'go', 'bell', 'done'].includes(v),
  playBeep: jest.fn(),
}));
jest.mock('../../../shared/settings/preferences', () => {
  const store = new Map<string, string>();
  return {
    __store: store,
    readPreference: jest.fn((key: string) => store.get(key) ?? null),
    readBooleanPreference: jest.fn((key: string, fallback: boolean) => {
      const raw = store.get(key);
      return raw === undefined ? fallback : raw === 'true';
    }),
    writePreference: jest.fn((key: string, value: string) => { store.set(key, value); }),
  };
});

const { __store: mockPrefs } = jest.requireMock('../../../shared/settings/preferences') as { __store: Map<string, string> };
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };

beforeAll(async () => {
  await i18n.changeLanguage('en');
});

beforeEach(() => {
  mockPrefs.clear();
});

describe('NarrationSetupSheet', () => {
  it('saves first-set prep, voice, and audio configuration and passes full settings on start', () => {
    mockPrefs.set('narration.prepSec', '5');
    const onStart = jest.fn();
    render(
      <SafeAreaProvider initialMetrics={metrics}>
        <ThemeProvider>
          <NarrationSetupSheet visible subtitle="Pull-up" onClose={jest.fn()} onStart={onStart} />
        </ThemeProvider>
      </SafeAreaProvider>,
    );

    expect(screen.getByText('Pull-up')).toBeTruthy();
    expect(screen.getByText('Prepare before first set')).toBeTruthy();

    fireEvent.press(screen.getByText('15 s'));
    fireEvent.press(screen.getByText('Voice & announcements'));
    fireEvent.press(screen.getByRole('switch', { name: 'Announce exercise name' }));
    fireEvent.press(screen.getByRole('switch', { name: 'Spoken rest announcement' }));
    fireEvent.press(screen.getByText('1.15×'));

    fireEvent.press(screen.getByText('Beeps, holds & countdown'));
    fireEvent.press(screen.getByRole('switch', { name: 'Halfway cue during holds' }));
    fireEvent.press(screen.getByLabelText('Hold pace beep: 10 s'));

    fireEvent.press(screen.getByText('Start narrated mode'));

    expect(mockPrefs.get('narration.firstPrepSec')).toBe('15');
    expect(mockPrefs.get('cue.exerciseName')).toBe('false');
    expect(mockPrefs.get('cue.rest')).toBe('false');
    expect(mockPrefs.get('narration.speechRate')).toBe('1.15');
    expect(mockPrefs.get('narration.halfwayCue')).toBe('true');
    expect(mockPrefs.get('narration.holdPaceSec')).toBe('10');
    expect(onStart).toHaveBeenCalledWith(expect.objectContaining({
      firstPrepSec: 15,
      prepSec: 5,
      announceExercise: false,
      restVoice: false,
      speechRate: 1.15,
      halfwayCue: true,
      holdPaceSec: 10,
    }));
  });

  it('remembers previously saved zero-second prep and announceExercise preference', () => {
    mockPrefs.set('narration.prepSec', '5');
    mockPrefs.set('narration.firstPrepSec', '0');
    mockPrefs.set('cue.exerciseName', 'false');
    const onStart = jest.fn();
    render(
      <SafeAreaProvider initialMetrics={metrics}>
        <ThemeProvider>
          <NarrationSetupSheet visible subtitle="Dip" onClose={jest.fn()} onStart={onStart} />
        </ThemeProvider>
      </SafeAreaProvider>,
    );

    fireEvent.press(screen.getByText('Start narrated mode'));
    expect(onStart).toHaveBeenCalledWith(expect.objectContaining({ firstPrepSec: 0, announceExercise: false }));
  });
});
