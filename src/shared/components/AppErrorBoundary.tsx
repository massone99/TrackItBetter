import { trackUsageError } from "../../features/usage/tracker";
import { Component, type ErrorInfo, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import i18n from "../i18n";
import { ActionButton, Body, Card, Heading, Screen } from "./ui";

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
}

/**
 * Global error boundary catching unexpected render failures and offering a calm 1-tap reload.
 */
export class AppErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error("Unhandled app render error", error, info);
    trackUsageError("render", error);
  }

  private handleReload = () => {
    this.setState({ hasError: false });
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }
    return (
      <Screen contentContainerStyle={styles.center}>
        <Card>
          <View style={styles.content}>
            <Heading>{i18n.t("startup.crashTitle")}</Heading>
            <Body>{i18n.t("startup.crashBody")}</Body>
            <ActionButton
              icon="refresh"
              label={i18n.t("startup.reload")}
              onPress={this.handleReload}
            />
          </View>
        </Card>
      </Screen>
    );
  }
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    justifyContent: "center",
  },
  content: {
    gap: 12,
  },
});
