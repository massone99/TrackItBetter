import { fireEvent, render, screen } from '@testing-library/react-native';
import { useState, type ReactNode } from 'react';
import { Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import i18n from '../../../shared/i18n';
import { ThemeProvider } from '../../../shared/theme/ThemeProvider';
import { RateSetStrip } from '../RateSetStrip';
import { WorkoutDockFrame } from '../WorkoutDock';

jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: 360, height: 780, scale: 3, fontScale: 1 }),
}));

const metrics = { frame: { x: 0, y: 0, width: 360, height: 780 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
function wrap(node: ReactNode) {
  render(<SafeAreaProvider initialMetrics={metrics}><ThemeProvider>{node}</ThemeProvider></SafeAreaProvider>);
}

function Harness({ activeTimer = false }: { activeTimer?: boolean }) {
  const [minimized, setMinimized] = useState(false);
  return (
    <WorkoutDockFrame
      minimized={minimized}
      onToggle={() => setMinimized((v) => !v)}
      activeTimer={activeTimer}
      summaryLabel={activeTimer ? 'Resting' : 'Log set 1'}
      summaryValue={activeTimer ? <Text>01:30</Text> : null}
    >
      <Text>Expanded dock content</Text>
    </WorkoutDockFrame>
  );
}

beforeAll(() => { void i18n.changeLanguage('en'); });

describe('WorkoutDockFrame', () => {
  it('minimizes to a compact bar with live timer value and expands back on press', () => {
    wrap(<Harness activeTimer />);
    expect(screen.getByText('Expanded dock content')).toBeTruthy();
    expect(screen.queryByText('01:30')).toBeNull();

    fireEvent.press(screen.getByLabelText('Minimize bottom bar'));
    expect(screen.queryByText('Expanded dock content')).toBeNull();
    expect(screen.getByText('Resting')).toBeTruthy();
    expect(screen.getByText('01:30')).toBeTruthy();
    expect(screen.getByLabelText('Expand bottom bar').props.accessibilityState).toMatchObject({ expanded: false });

    fireEvent.press(screen.getByLabelText('Expand bottom bar'));
    expect(screen.getByText('Expanded dock content')).toBeTruthy();
    expect(screen.getByLabelText('Minimize bottom bar').props.accessibilityState).toMatchObject({ expanded: true });
  });

  it('minimizes in idle mode without an active timer', () => {
    wrap(<Harness activeTimer={false} />);
    fireEvent.press(screen.getByLabelText('Minimize bottom bar'));
    expect(screen.getByText('Log set 1')).toBeTruthy();
    expect(screen.queryByText('Expanded dock content')).toBeNull();
  });
});

describe('RateSetStrip', () => {
  it('collapses and re-expands the rating rows while showing selected values inline', () => {
    const onMore = jest.fn();
    wrap(
      <RateSetStrip
        setLabel="Set 1"
        rpe={8}
        target={8}
        form={4}
        showRpe
        onRpe={jest.fn()}
        onForm={jest.fn()}
        onMore={onMore}
      />,
    );
    expect(screen.getByLabelText('FORM 4')).toBeTruthy();
    const toggle = screen.getByLabelText('Rate Set 1 · optional');
    expect(toggle.props.accessibilityState).toMatchObject({ expanded: true });

    fireEvent.press(toggle);
    expect(screen.queryByLabelText('FORM 4')).toBeNull();
    expect(screen.getByText('RPE 8 · FORM 4')).toBeTruthy();
    expect(screen.getByLabelText('Rate Set 1 · optional').props.accessibilityState).toMatchObject({ expanded: false });

    fireEvent.press(screen.getByLabelText('Rate Set 1 · optional'));
    expect(screen.getByLabelText('FORM 4')).toBeTruthy();
  });
});
