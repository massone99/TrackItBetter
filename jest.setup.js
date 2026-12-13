jest.mock('react-native-reanimated', () => {
  const { View } = jest.requireActual('react-native');
  const chain = new Proxy(() => chain, { get: () => () => chain });
  const base = {
    __esModule: true,
    default: {
      View,
      createAnimatedComponent: (component) => component,
    },
    useSharedValue: (initial) => ({ value: initial }),
    useAnimatedStyle: (factory) => factory(),
    useReducedMotion: () => false,
    withTiming: (value, _config, cb) => {
      if (typeof cb === 'function') cb(true);
      return value;
    },
    withSpring: (value, _config, cb) => {
      if (typeof cb === 'function') cb(true);
      return value;
    },
    withDelay: (_delay, value) => value,
    withRepeat: (value) => value,
    withSequence: (...values) => values[values.length - 1],
    cancelAnimation: () => undefined,
    runOnJS: (fn) => fn,
    Easing: {
      out: (fn) => fn,
      in: (fn) => fn,
      inOut: (fn) => fn,
      cubic: (x) => x,
      linear: (x) => x,
      bezier: () => (x) => x,
    },
    FadeIn: { duration: () => undefined },
    ZoomIn: { duration: () => undefined },
  };
  return new Proxy(base, { get: (target, key) => (key in target ? target[key] : chain) });
});

jest.mock('react-native-gesture-handler', () => {
  const React = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  const chain = new Proxy(() => chain, { get: () => () => chain });
  return {
    Gesture: {
      Pan: () => chain,
      Pinch: () => chain,
      Tap: () => chain,
      LongPress: () => chain,
      Simultaneous: () => chain,
      Race: () => chain,
      Exclusive: () => chain,
    },
    GestureDetector: ({ children }) => children,
    GestureHandlerRootView: ({ children, ...props }) => React.createElement(View, props, children),
  };
});
