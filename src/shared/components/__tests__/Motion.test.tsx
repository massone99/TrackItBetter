import { fireEvent, render, screen } from '@testing-library/react-native';
import { Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AnimationProvider } from '../../settings/AnimationProvider';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { AnimatedDayBadge, AnimatedProgressFill, HeroLivePulse, SpringPress, StaggerReveal } from '../Motion';

jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));

const metrics = { frame: { x: 0, y: 0, width: 360, height: 780 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const wrap = (node: React.ReactNode) => (
  <SafeAreaProvider initialMetrics={metrics}>
    <AnimationProvider>
      <ThemeProvider>{node}</ThemeProvider>
    </AnimationProvider>
  </SafeAreaProvider>
);

describe('Motion primitives', () => {
  it('renders StaggerReveal, AnimatedProgressFill, HeroLivePulse, AnimatedDayBadge, and SpringPress', () => {
    const onPress = jest.fn();
    render(wrap(
      <View>
        <StaggerReveal delay={40}>
          <Text>Staggered card</Text>
        </StaggerReveal>
        <AnimatedProgressFill progress={0.6} color="#2F45C8" trackColor="#E8EDF0" />
        <HeroLivePulse color="#FFFFFF" />
        <AnimatedDayBadge index={0} trained isToday backgroundColor="#2F45C8" borderColor="#2F45C8">
          <Text>M</Text>
        </AnimatedDayBadge>
        <SpringPress onPress={onPress} accessibilityLabel="Quick tile">
          <Text>Tap me</Text>
        </SpringPress>
      </View>,
    ));

    expect(screen.getByText('Staggered card')).toBeTruthy();
    expect(screen.getByText('M')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Quick tile' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});
