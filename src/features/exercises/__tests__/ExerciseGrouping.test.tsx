import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import i18n from '../../../shared/i18n';
import { ThemeProvider } from '../../../shared/theme/ThemeProvider';
import { ExerciseGroupingControls, ExerciseGroupingHeader } from '../ExerciseGrouping';
import { UNCLASSIFIED_EXERCISE_GROUP } from '../groupExercises';

jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('../../../shared/settings/preferences', () => ({ ...jest.requireActual('../../../shared/settings/preferences'), readPreference: () => null, writePreference: jest.fn() }));

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const show = (node: React.ReactElement) => render(<SafeAreaProvider initialMetrics={metrics}><ThemeProvider>{node}</ThemeProvider></SafeAreaProvider>);

beforeAll(async () => { await i18n.changeLanguage('en'); });

describe('exercise grouping', () => {
  it('titles an untagged section with its group, and says "no tag" only when tags are all there is', () => {
    show(<ExerciseGroupingHeader count={7} path={[{ dimension: 'category', value: 'push' }, { dimension: 'group', value: 'horizontal_push' }, { dimension: 'tag', value: UNCLASSIFIED_EXERCISE_GROUP }]} />);
    expect(screen.getByRole('header').props.children).toMatch(/horizontal.push · 7/i);
    expect(screen.queryByText(/no movement tag/i)).toBeNull();
    screen.unmount();
    show(<ExerciseGroupingHeader count={3} path={[{ dimension: 'tag', value: UNCLASSIFIED_EXERCISE_GROUP }]} />);
    expect(screen.getByText('No movement tag · 3')).toBeTruthy();
  });

  it('says what the list is grouped by, and opens the choices on a tap', () => {
    show(<ExerciseGroupingControls />);
    const toggle = screen.getByRole('button', { name: 'Group by: Main category, Movement group, Movement tag' });
    expect(screen.queryByRole('button', { name: 'Group by: Movement tag' })).toBeNull();
    fireEvent.press(toggle);
    expect(screen.getByRole('button', { name: 'Group by: Movement tag' })).toBeTruthy();
  });
});
