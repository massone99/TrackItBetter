import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import i18n from '../../i18n';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { TextField } from '../ui';

jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));

const metrics = { frame: { x: 0, y: 0, width: 360, height: 780 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const wrap = (node: React.ReactNode) => (
  <SafeAreaProvider initialMetrics={metrics}>
    <ThemeProvider>{node}</ThemeProvider>
  </SafeAreaProvider>
);

beforeAll(async () => {
  await i18n.changeLanguage('en');
});

describe('TextField clearable', () => {
  it('hides the clear button when empty and clears text when pressed', () => {
    const onChangeText = jest.fn();
    const { rerender } = render(wrap(
      <TextField clearable value="" onChangeText={onChangeText} placeholder="Search" />,
    ));

    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();

    rerender(wrap(
      <TextField clearable value="Pull-up" onChangeText={onChangeText} placeholder="Search" />,
    ));

    const clearBtn = screen.getByRole('button', { name: 'Clear' });
    fireEvent.press(clearBtn);
    expect(onChangeText).toHaveBeenCalledWith('');
  });

  it('keeps the same TextInput mounted when typing the first character', () => {
    const onBlur = jest.fn();
    function ControlledSearch() {
      const [value, setValue] = useState('');
      return <TextField clearable value={value} onChangeText={setValue} onBlur={onBlur} placeholder="Search" />;
    }

    render(wrap(<ControlledSearch />));

    const inputBefore = screen.getByPlaceholderText('Search');
    fireEvent(inputBefore, 'focus');
    fireEvent.changeText(inputBefore, 'a');

    const inputAfter = screen.getByPlaceholderText('Search');
    expect(inputAfter).toBe(inputBefore);
    expect(onBlur).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Clear' })).toBeTruthy();

    fireEvent.changeText(inputAfter, 'ab');
    expect(screen.getByPlaceholderText('Search').props.value).toBe('ab');

    fireEvent.press(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.getByPlaceholderText('Search').props.value).toBe('');
  });
});
