import '../../../shared/i18n';
import { fireEvent, render, screen } from '@testing-library/react-native';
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

function renderStrip(props: { rpe?: number | null; form?: number | null; onMore?: () => void } = {}) {
  return render(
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
            rpe={props.rpe ?? null}
            form={props.form ?? null}
            showRpe
            onMore={props.onMore ?? (() => undefined)}
          />
        </AnimationProvider>
      </ThemeProvider>
    </SafeAreaProvider>,
  );
}

describe('RateSetStrip', () => {
  it('renders a single-line shortcut without inline RPE/Form bars and opens SetSheet on press', () => {
    const onMore = jest.fn();
    renderStrip({ onMore });

    expect(screen.queryByLabelText('FORM 4')).toBeNull();
    expect(screen.queryByLabelText('RPE 8')).toBeNull();
    expect(screen.getByText('Rate 1')).toBeTruthy();
    expect(screen.getByText('More')).toBeTruthy();

    fireEvent.press(screen.getByLabelText('Rate 1, More'));
    expect(onMore).toHaveBeenCalledTimes(1);
  });

  it('shows inline RPE and Form summary when already rated', () => {
    renderStrip({ rpe: 8, form: 4 });
    expect(screen.getByText('RPE 8 · FORM 4')).toBeTruthy();
  });
});
