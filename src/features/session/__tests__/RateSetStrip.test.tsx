import '../../../shared/i18n';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AnimationProvider } from '../../../shared/settings/AnimationProvider';
import { ThemeProvider } from '../../../shared/theme/ThemeProvider';
import { RateSetStrip } from '../RateSetStrip';

jest.mock('react-native-keyboard-controller', () =>
  jest.requireActual('react-native-keyboard-controller/jest'),
);

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: 390, height: 844, scale: 3, fontScale: 1 }),
}));

function Harness({ showRpe = true }: { showRpe?: boolean }) {
  const [rpe, setRpe] = useState<number | null>(null);
  const [form, setForm] = useState<number | null>(null);
  return (
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <ThemeProvider>
        <AnimationProvider>
          <RateSetStrip
            setLabel="1"
            rpe={rpe}
            target={8}
            form={form}
            showRpe={showRpe}
            onRpe={setRpe}
            onForm={setForm}
            onMore={() => undefined}
          />
        </AnimationProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

describe('RateSetStrip', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('starts collapsed, expands on tap, and auto-collapses after rating both RPE and Form', () => {
    render(<Harness />);
    expect(screen.queryByLabelText('FORM 4')).toBeNull();

    // Tap header to expand
    fireEvent.press(screen.getByLabelText('Rate 1'));
    expect(screen.getByLabelText('FORM 4')).toBeTruthy();

    fireEvent.press(screen.getByLabelText('RPE 8'));
    fireEvent.press(screen.getByLabelText('FORM 4'));

    // Still open immediately after tap; collapses after 550ms
    expect(screen.getByLabelText('FORM 4')).toBeTruthy();

    act(() => {
      jest.advanceTimersByTime(600);
    });

    expect(screen.queryByLabelText('FORM 4')).toBeNull();
    expect(screen.getByText('RPE 8 · FORM 4')).toBeTruthy();

    // Tap header to re-expand
    fireEvent.press(screen.getByLabelText('Rate 1'));
    expect(screen.getByLabelText('FORM 4')).toBeTruthy();
  });
});
