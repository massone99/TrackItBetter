import { Redirect } from "expo-router";
import { useEffect } from "react";
import { resumeOnStart } from "../src/features/session/resumeOnStart";

export default function IndexRoute() {
  useEffect(() => { void resumeOnStart(); }, []);
  return <Redirect href="/(tabs)/today" />;
}
