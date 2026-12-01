import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import i18n from '../../../shared/i18n';
import { ThemeProvider } from '../../../shared/theme/ThemeProvider';
import { NarrationSetupSheet } from '../NarrationSetupSheet';

jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('../../../shared/settings/preferences', () => {
  const store = new Map<string, string>();
  return {
    __store: store,
    readPreference: jest.fn((key: string) => store.get(key) ?? null),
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
  it('defaults to the general prep setting, lets the user pick a preset, saves it, and starts', () => {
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
    fireEvent.press(screen.getByText('Start narrated mode'));

    expect(mockPrefs.get('narration.firstPrepSec')).toBe('15');
    expect(onStart).toHaveBeenCalledWith(15);
  });

  it('remembers a previously saved zero-second first-set prep', () => {
    mockPrefs.set('narration.prepSec', '5');
    mockPrefs.set('narration.firstPrepSec', '0');
    const onStart = jest.fn();
    render(
      <SafeAreaProvider initialMetrics={metrics}>
        <ThemeProvider>
          <NarrationSetupSheet visible subtitle="Dip" onClose={jest.fn()} onStart={onStart} />
        </ThemeProvider>
      </SafeAreaProvider>,
    );

    fireEvent.press(screen.getByText('Start narrated mode'));
    expect(onStart).toHaveBeenCalledWith(0);
  });
});
