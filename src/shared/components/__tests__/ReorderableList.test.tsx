import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import i18n from '../../i18n';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { ReorderableList } from '../ReorderableList';
import { WorkoutOverview } from '../../../features/session/WorkoutOverview';
import type { SessionExercise } from '../../../features/session/repository';

jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));

type CapturedGesture = {
  delay?: number;
  onStart?: (event: { absoluteY: number }) => void;
  onUpdate?: (event: { translationY: number; absoluteY: number }) => void;
  onFinalize?: (event: unknown, success: boolean) => void;
};
const captured: CapturedGesture[] = [];

jest.mock('react-native-reanimated', () => {
  const { View: RNView } = jest.requireActual('react-native');
  return {
    __esModule: true,
    default: { View: RNView, createAnimatedComponent: (component: unknown) => component },
    useSharedValue: (initial: unknown) => ({ value: initial }),
    useAnimatedStyle: (factory: () => object) => factory(),
    withTiming: (value: unknown) => value,
    withSpring: (value: unknown) => value,
    Easing: { out: (fn: unknown) => fn, cubic: (x: number) => x },
  };
});

jest.mock('react-native-gesture-handler', () => ({
  Gesture: {
    Pan: () => {
      const state: CapturedGesture = {};
      captured.push(state);
      const builder = {
        runOnJS: () => builder,
        activateAfterLongPress: (ms: number) => { state.delay = ms; return builder; },
        onStart: (fn: CapturedGesture['onStart']) => { state.onStart = fn; return builder; },
        onUpdate: (fn: CapturedGesture['onUpdate']) => { state.onUpdate = fn; return builder; },
        onFinalize: (fn: CapturedGesture['onFinalize']) => { state.onFinalize = fn; return builder; },
      };
      return builder;
    },
  },
  GestureDetector: ({ children }: { children: unknown }) => children,
}));

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const wrap = (node: React.ReactElement) => (
  <SafeAreaProvider initialMetrics={metrics}>
    <ThemeProvider>{node}</ThemeProvider>
  </SafeAreaProvider>
);

const ITEMS = [
  { id: 'a', name: 'Pull-up' },
  { id: 'b', name: 'Dip' },
  { id: 'c', name: 'Row' },
];

beforeAll(async () => { await i18n.changeLanguage('en'); });
beforeEach(() => {
  captured.length = 0;
  jest.useFakeTimers();
});
afterEach(() => { jest.useRealTimers(); });

describe('ReorderableList', () => {
  it('drags via wrapDrag long press, calls onMove on release, and holds optimistic order until props refresh', () => {
    const onMove = jest.fn();
    const { rerender, UNSAFE_getAllByType } = render(wrap(
      <ReorderableList
        items={ITEMS}
        keyOf={(item) => item.id}
        nameOf={(item) => item.name}
        gap={10}
        onMove={onMove}
        renderRow={(item, _index, row) => row.wrapDrag(
          <View testID={`row-${item.id}`}><Text>{item.name}</Text></View>,
        )}
      />,
    ));

    // Layout each row at 60dp height.
    const views = UNSAFE_getAllByType(View).filter((node) => typeof node.props.onLayout === 'function');
    views.forEach((node, index) => {
      fireEvent(node, 'layout', { nativeEvent: { layout: { width: 320, height: 60, y: index * 70 } } });
    });

    // First row's wrapDrag gesture is the first gesture with delay > 200ms.
    const firstWrap = captured.find((g) => (g.delay ?? 0) >= 200)!;
    expect(firstWrap).toBeDefined();

    act(() => { firstWrap.onStart?.({ absoluteY: 100 }); });
    // Drag past row 2 (distance > 140px).
    act(() => { firstWrap.onUpdate?.({ translationY: 150, absoluteY: 250 }); });
    expect(onMove).not.toHaveBeenCalled();

    act(() => { firstWrap.onFinalize?.({}, true); });
    expect(onMove).toHaveBeenCalledWith(0, 2);

    // After the landing animation finishes, even before parent updates `items`,
    // the list holds the optimistic reordered order without snapping back.
    act(() => { jest.advanceTimersByTime(300); });
    const renderedOrder = screen.getAllByText(/Pull-up|Dip|Row/).map((el) => el.props.children);
    expect(renderedOrder).toEqual(['Dip', 'Row', 'Pull-up']);

    // Once the parent finishes its async refresh, the list continues showing the new order.
    rerender(wrap(
      <ReorderableList
        items={[ITEMS[1], ITEMS[2], ITEMS[0]]}
        keyOf={(item) => item.id}
        nameOf={(item) => item.name}
        gap={10}
        onMove={onMove}
        renderRow={(item, _index, row) => row.wrapDrag(
          <View testID={`row-${item.id}`}><Text>{item.name}</Text></View>,
        )}
      />,
    ));
    expect(screen.getAllByText(/Pull-up|Dip|Row/).map((el) => el.props.children)).toEqual(['Dip', 'Row', 'Pull-up']);
  });
});

describe('WorkoutOverview long-press drag', () => {
  const exercise = (id: string, name: string): SessionExercise => ({
    entryId: id,
    exerciseId: id,
    name,
    metric: 'reps',
    category: 'push',
    unilateral: false,
    notes: null,
    block: 'main',
    groupId: null,
    groupType: null,
    workoutGroupId: null,
    sets: [],
  } as unknown as SessionExercise);

  it('wires wrapDrag for movable exercises even outside Edit mode', () => {
    const a = exercise('e1', 'Pull-up');
    const b = exercise('e2', 'Dip');
    const receivedWrapDrag: boolean[] = [];

    render(wrap(
      <WorkoutOverview
        editing={false}
        onEditing={jest.fn()}
        groups={[{ id: null, name: 'Main work', exercises: [a, b] }]}
        folded={new Set()}
        nextId={null}
        onFold={jest.fn()}
        onFoldAll={jest.fn()}
        onGroupSheet={jest.fn()}
        canMove={(_ex, offset) => (_ex.entryId === 'e1' ? offset === 1 : offset === -1)}
        onMove={jest.fn(async () => undefined)}
        renderExercise={(ex, _marker, wrapDrag) => {
          receivedWrapDrag.push(Boolean(wrapDrag));
          return (wrapDrag ?? ((c) => c))(<View><Text>{ex.name}</Text></View>);
        }}
      />,
    ));

    expect(receivedWrapDrag).toEqual([true, true]);
    expect(captured.some((g) => (g.delay ?? 0) >= 200)).toBe(true);
  });
});
