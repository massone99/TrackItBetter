import { fireEvent, render, screen } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { AppErrorBoundary } from "../AppErrorBoundary";
import { SkeletonCard, SkeletonList } from "../Skeleton";
import { Text } from "../Text";
import { AnimationProvider } from "../../settings/AnimationProvider";
import { ThemeProvider } from "../../theme/ThemeProvider";

jest.mock("react-native-keyboard-controller", () =>
  jest.requireActual("react-native-keyboard-controller/jest"),
);

function renderWithProviders(ui: React.ReactNode) {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <ThemeProvider>
        <AnimationProvider>{ui}</AnimationProvider>
      </ThemeProvider>
    </SafeAreaProvider>,
  );
}

describe("Skeleton & AppErrorBoundary", () => {
  it("renders SkeletonCard and SkeletonList without crashing", () => {
    renderWithProviders(
      <>
        <SkeletonCard lines={3} />
        <SkeletonList rows={3} />
      </>,
    );
  });

  it("catches render errors in AppErrorBoundary and recovers on Reload", () => {
    let shouldThrow = true;
    function FlakyChild() {
      if (shouldThrow) throw new Error("boom");
      return <Text>Recovered view</Text>;
    }

    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      renderWithProviders(
        <AppErrorBoundary>
          <FlakyChild />
        </AppErrorBoundary>,
      );

      expect(screen.getByText("Something unexpected happened")).toBeTruthy();
      shouldThrow = false;
      fireEvent.press(screen.getByText("Reload"));
      expect(screen.getByText("Recovered view")).toBeTruthy();
    } finally {
      errorSpy.mockRestore();
    }
  });
});
