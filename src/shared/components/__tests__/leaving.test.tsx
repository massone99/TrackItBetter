import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { Chevron, Unfold } from '../Unfold';
import { Sheet, Toast } from '../ui';

jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
// Animations that never report their end, the worst case on a phone: things must still go away.
jest.mock('react-native-reanimated', () => {
  const { View } = jest.requireActual('react-native');
  const chain: object = new Proxy(() => chain, { get: () => () => chain });
  const base: Record<string | symbol, unknown> = {
    __esModule: true, default: { View, createAnimatedComponent: (component: unknown) => component },
    useSharedValue: (initial: unknown) => ({ value: initial }), useAnimatedStyle: (factory: () => object) => factory(),
    useReducedMotion: () => (globalThis as { __calm?: boolean }).__calm === true,
    withTiming: (value: unknown) => value, withSpring: (value: unknown) => value, runOnJS: (fn: unknown) => fn, Easing: chain,
  };
  return new Proxy(base, { get: (target, key) => (key in target ? target[key] : chain) });
});

const metrics = { frame: { x: 0, y: 0, width: 360, height: 780 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const wrap = (node: React.ReactNode) => <SafeAreaProvider initialMetrics={metrics}><ThemeProvider>{node}</ThemeProvider></SafeAreaProvider>;
const calm = (value: boolean) => { (globalThis as { __calm?: boolean }).__calm = value; };

beforeEach(() => { jest.useFakeTimers(); calm(false); });
afterEach(() => jest.useRealTimers());

describe('a sheet on its way out', () => {
  /** As the screens do it: the item both opens the sheet and fills it, and closing clears it. */
  const sheet = (item: string | null, onClose = jest.fn()) => wrap(<Sheet visible={item !== null} onClose={onClose} title={item ?? ''}>{item ? <Text>{`${item} options`}</Text> : null}</Sheet>);

  it('keeps its content while it leaves, then is gone although no animation reported its end', () => {
    const { rerender } = render(sheet('Pull-up'));
    rerender(sheet(null));
    expect(screen.getByText('Pull-up', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByText('Pull-up options', { includeHiddenElements: true })).toBeTruthy();
    act(() => { jest.advanceTimersByTime(400); });
    expect(screen.queryByText('Pull-up options', { includeHiddenElements: true })).toBeNull();
  });

  it('opens again for something else while still leaving, and stays', () => {
    const { rerender } = render(sheet('Pull-up'));
    rerender(sheet(null));
    act(() => { jest.advanceTimersByTime(50); });
    rerender(sheet('Dip'));
    act(() => { jest.advanceTimersByTime(1000); });
    expect(screen.getByText('Dip options')).toBeTruthy();
    expect(screen.queryByText('Pull-up options')).toBeNull();
  });

  it('still updates its content while open', () => {
    const { rerender } = render(sheet('Pull-up'));
    rerender(sheet('Dip'));
    expect(screen.getByText('Dip options')).toBeTruthy();
  });

  it('goes at once with reduced motion', () => {
    calm(true);
    const { rerender } = render(sheet('Pull-up'));
    rerender(sheet(null));
    expect(screen.queryByText('Pull-up options', { includeHiddenElements: true })).toBeNull();
  });
});

describe('a toast on its way out', () => {
  const toast = (message: string | null, onAction = jest.fn()) => wrap(<Toast message={message} actionLabel="Restore" onAction={onAction} onHide={jest.fn()} />);

  it('keeps its words while it leaves, then is gone', () => {
    const { rerender } = render(toast('Set removed'));
    rerender(toast(null));
    expect(screen.getByText('Set removed')).toBeTruthy();
    act(() => { jest.advanceTimersByTime(400); });
    expect(screen.queryByText('Set removed')).toBeNull();
  });

  it('shows a new message at once instead of finishing the old one', () => {
    const { rerender } = render(toast('Set removed'));
    rerender(toast(null));
    rerender(toast('Exercise removed'));
    act(() => { jest.advanceTimersByTime(1000); });
    expect(screen.getByText('Exercise removed')).toBeTruthy();
    fireEvent.press(screen.getByText('Restore'));
    expect(screen.queryByText('Set removed')).toBeNull();
  });
});

it('shows unfolded content and the arrow even when nothing animates', () => {
  render(wrap(<><Unfold><Text>Inside</Text></Unfold><Chevron open color="#000" /></>));
  const style = screen.getByText('Inside').parent?.parent?.props.style as { opacity?: number }[];
  expect(screen.getByText('Inside')).toBeTruthy();
  expect(Math.min(...[style].flat(3).map((item) => item?.opacity ?? 1))).toBeGreaterThan(0.3);
});
