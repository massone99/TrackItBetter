import { StyleSheet, View } from 'react-native';
import { Body } from '../../../shared/components/ui';
import { useTheme } from '../../../shared/theme/ThemeProvider';
import { radii } from '../../../shared/theme/tokens';

import type { LiveCameraPreviewProps } from './LiveCameraPreview';

export function LiveCameraPreview({ unavailableLabel }: LiveCameraPreviewProps) {
  const { palette } = useTheme();
  return (
    <View style={[styles.box, { backgroundColor: palette.mediaBackdrop, borderColor: palette.border }]}>
      <Body>{unavailableLabel}</Body>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    width: '100%',
    minHeight: 220,
    borderRadius: radii.control,
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
});
