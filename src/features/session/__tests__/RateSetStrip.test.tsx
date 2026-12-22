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

function renderStrip(props: { rpe?: number | null; target?: number; form?: number | null; showRpe?: boolean; onRpe?: (value: number | null) => void; onMore?: () => void } = {}) {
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
            showRpe={props.showRpe ?? true}
            target={props.target}
            onRpe={props.onRpe ?? (() => undefined)}
            onMore={props.onMore ?? (() => undefined)}
          />
        </AnimationProvider>
      </ThemeProvider>
    </SafeAreaProvider>,
  );
}

describe('RateSetStrip', () => {
  it('rates the set in one tap, adds a half on the second and clears on the third', () => {
    const onRpe = jest.fn();
    const view = renderStrip({ onRpe });
    fireEvent.press(screen.getByLabelText('RPE 8'));
    fireEvent.press(screen.getByLabelText('RPE <6'));
    expect(onRpe.mock.calls).toEqual([[8], [5]]);
    view.unmount();

    const rated = renderStrip({ rpe: 8, onRpe });
    fireEvent.press(screen.getByLabelText('RPE 8'));
    expect(onRpe).toHaveBeenLastCalledWith(8.5);
    rated.unmount();

    renderStrip({ rpe: 8.5, onRpe });
    fireEvent.press(screen.getByLabelText('RPE 8.5'));
    expect(onRpe).toHaveBeenLastCalledWith(null);
  });

  it('marks the planned RPE until a value is chosen', () => {
    renderStrip({ target: 8 }).unmount();
    renderStrip({ target: 8 });
    expect(screen.getByLabelText(/^RPE 8 · /)).toBeTruthy();
    screen.unmount();
    renderStrip({ target: 8, rpe: 9 });
    expect(screen.queryByLabelText(/^RPE 8 · /)).toBeNull();
  });

  it('with the RPE prompt off, stays a one-line shortcut to the set sheet', () => {
    const onMore = jest.fn();
    renderStrip({ onMore, showRpe: false });

    expect(screen.queryByLabelText('FORM 4')).toBeNull();
    expect(screen.queryByLabelText('RPE 8')).toBeNull();
    expect(screen.getByText('Rate 1')).toBeTruthy();
    expect(screen.getByText('More')).toBeTruthy();

    fireEvent.press(screen.getByLabelText('Rate 1, More'));
    expect(onMore).toHaveBeenCalledTimes(1);
  });

  it('shows inline RPE and Form summary when already rated', () => {
    renderStrip({ rpe: 8, form: 4 }).unmount();
    renderStrip({ rpe: 8, form: 4, showRpe: false });
    expect(screen.getByText('RPE 8 · FORM 4')).toBeTruthy();
    screen.unmount();
    renderStrip({ rpe: 8, form: 4 });
    expect(screen.getByText('FORM 4')).toBeTruthy();
  });
});
