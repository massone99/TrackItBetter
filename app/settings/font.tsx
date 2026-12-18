import { useFonts } from "expo-font";
import { useTranslation } from "react-i18next";
import { PageHeading, Screen } from "../../src/shared/components/ui";
import { FontSettings } from "../../src/shared/settings/FontSettings";
import { fontAssets } from "../../src/shared/theme/typography";

export default function FontSettingsScreen() {
  const { t } = useTranslation();
  useFonts(fontAssets);
  return (
    <Screen>
      <PageHeading title={t("profile.fontTitle")} />
      <FontSettings />
    </Screen>
  );
}
