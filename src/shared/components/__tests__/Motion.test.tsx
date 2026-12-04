import { fireEvent, render, screen } from '@testing-library/react-native';
import { Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AnimationProvider } from '../../settings/AnimationProvider';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { Arrive, RecordReveal } from '../Arrive';
import { AnimatedDayBadge, AnimatedProgressFill, HeroLivePulse, SpringPress, StaggerReveal, useSpringPress } from '../Motion';

jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));

const metrics = { frame: { x: 0, y: 0, width: 360, height: 780 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const wrap = (node: React.ReactNode) => (
  <SafeAreaProvider initialMetrics={metrics}>
    <AnimationProvider>
      <ThemeProvider>{node}</ThemeProvider>
    </AnimationProvider>
  </SafeAreaProvider>
);

function HookProbe() {
  const { animatedStyle, onPressIn, onPressOut } = useSpringPress(0.96);
  return (
    <View onTouchStart={onPressIn} onTouchEnd={onPressOut} style={animatedStyle as never}>
      <Text>Hook probe</Text>
    </View>
  );
}

describe('Motion primitives', () => {
  it('renders StaggerReveal, AnimatedProgressFill, HeroLivePulse, AnimatedDayBadge, SpringPress, Arrive, RecordReveal, and useSpringPress', () => {
    const onPress = jest.fn();
    render(wrap(
      <View>
        <StaggerReveal delay={40}>
          <Text>Staggered card</Text>
        </StaggerReveal>
        <Arrive delay={20}>
          <Text>Arrived badge</Text>
        </Arrive>
        <RecordReveal delay={40} active>
          <Text>New PR</Text>
        </RecordReveal>
        <RecordReveal active={false}>
          <Text>Historical PR</Text>
        </RecordReveal>
        <HookProbe />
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
    expect(screen.getByText('Arrived badge')).toBeTruthy();
    expect(screen.getByText('New PR')).toBeTruthy();
    expect(screen.getByText('Historical PR')).toBeTruthy();
    expect(screen.getByText('Hook probe')).toBeTruthy();
    expect(screen.getByText('M')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Quick tile' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});
