import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { ScrollView } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import i18n from '../../i18n';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { DurationField } from '../DateTimePickers';
import { Wheel } from '../Wheel';

jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const wrap = (node: React.ReactElement) => (
  <SafeAreaProvider initialMetrics={metrics}>
    <ThemeProvider>{node}</ThemeProvider>
  </SafeAreaProvider>
);

const ITEMS = Array.from({ length: 10 }, (_, value) => ({ value, label: String(value).padStart(2, '0') }));

beforeAll(async () => { await i18n.changeLanguage('en'); });
beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.useRealTimers(); });

describe('Wheel', () => {
  it('enables nested scrolling and omits dynamic contentOffset so Android Fabric never snaps back mid-drag', () => {
    const { UNSAFE_getByType } = render(wrap(<Wheel label="Seconds" items={ITEMS} value={2} onChange={jest.fn()} />));
    const scrollView = UNSAFE_getByType(ScrollView);
    expect(scrollView.props.nestedScrollEnabled).toBe(true);
    expect(scrollView.props.contentOffset).toBeUndefined();
  });

  it('waits until drag and momentum end before committing, never fighting an active drag', () => {
    const onChange = jest.fn();
    const { UNSAFE_getByType } = render(wrap(<Wheel label="Seconds" items={ITEMS} value={1} onChange={onChange} />));
    const scrollView = UNSAFE_getByType(ScrollView);
    const rowHeight = scrollView.props.snapToInterval as number;

    fireEvent(scrollView, 'layout', { nativeEvent: { layout: { width: 84, height: rowHeight * 5 } } });
    fireEvent(scrollView, 'scrollBeginDrag', { nativeEvent: { contentOffset: { x: 0, y: rowHeight } } });
    fireEvent.scroll(scrollView, { nativeEvent: { contentOffset: { x: 0, y: rowHeight * 4 } } });

    // Even after a long pause with the finger still down, nothing commits prematurely.
    act(() => { jest.advanceTimersByTime(500); });
    expect(onChange).not.toHaveBeenCalled();

    fireEvent(scrollView, 'scrollEndDrag', { nativeEvent: { contentOffset: { x: 0, y: rowHeight * 4 } } });
    fireEvent(scrollView, 'momentumScrollBegin', { nativeEvent: { contentOffset: { x: 0, y: rowHeight * 4 } } });
    act(() => { jest.advanceTimersByTime(500); });
    expect(onChange).not.toHaveBeenCalled();

    fireEvent(scrollView, 'momentumScrollEnd', { nativeEvent: { contentOffset: { x: 0, y: rowHeight * 6 } } });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(6);
  });

  it('commits after a slow drag without momentum', () => {
    const onChange = jest.fn();
    const { UNSAFE_getByType } = render(wrap(<Wheel label="Seconds" items={ITEMS} value={0} onChange={onChange} />));
    const scrollView = UNSAFE_getByType(ScrollView);
    const rowHeight = scrollView.props.snapToInterval as number;

    fireEvent(scrollView, 'layout', { nativeEvent: { layout: { width: 84, height: rowHeight * 5 } } });
    fireEvent(scrollView, 'scrollBeginDrag', { nativeEvent: { contentOffset: { x: 0, y: 0 } } });
    fireEvent.scroll(scrollView, { nativeEvent: { contentOffset: { x: 0, y: rowHeight * 3 } } });
    fireEvent(scrollView, 'scrollEndDrag', { nativeEvent: { contentOffset: { x: 0, y: rowHeight * 3 } } });

    act(() => { jest.advanceTimersByTime(100); });
    expect(onChange).toHaveBeenCalledWith(3);
  });

  it('commits on debounced scroll events (web mouse wheel / trackpad) and on item tap', () => {
    const onChange = jest.fn();
    const { UNSAFE_getByType } = render(wrap(<Wheel label="Seconds" items={ITEMS} value={0} onChange={onChange} />));
    const scrollView = UNSAFE_getByType(ScrollView);
    const rowHeight = scrollView.props.snapToInterval as number;

    act(() => { jest.advanceTimersByTime(400); });
    fireEvent.scroll(scrollView, { nativeEvent: { contentOffset: { x: 0, y: rowHeight * 5 } } });
    act(() => { jest.advanceTimersByTime(200); });
    expect(onChange).toHaveBeenCalledWith(5);

    fireEvent.press(screen.getByRole('button', { name: 'Seconds 08' }));
    expect(onChange).toHaveBeenCalledWith(8);
  });

  it('composes minutes and seconds updates in DurationField inside a nested-scroll Sheet', () => {
    const onChange = jest.fn();
    const { UNSAFE_getAllByType } = render(wrap(
      <DurationField label="Hold" value={30} min={0} max={600} format={(s) => `${s}s`} onChange={onChange} />,
    ));

    fireEvent.press(screen.getByRole('button', { name: 'Hold: 30s' }));
    const scrolls = UNSAFE_getAllByType(ScrollView);
    // Outer Sheet ScrollView + two Wheel ScrollViews all support nested scrolling.
    expect(scrolls.length).toBeGreaterThanOrEqual(3);
    scrolls.forEach((sv) => expect(sv.props.nestedScrollEnabled).toBe(true));

    fireEvent.press(screen.getByRole('button', { name: `${i18n.t('picker.minutes')} 2` }));
    fireEvent.press(screen.getByRole('button', { name: `${i18n.t('picker.seconds')} 15` }));
    fireEvent.press(screen.getByRole('button', { name: i18n.t('common.save') }));
    expect(onChange).toHaveBeenCalledWith(135);
  });
});
