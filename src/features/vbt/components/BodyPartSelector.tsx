import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import {
  ANATOMICAL_PRESET_POINTS,
  INDIVIDUAL_LANDMARK_POINTS,
  MP,
  MP_INDEX_TO_POINT,
  formatTrackedPointLabel,
  parseSegmentAnchor,
  type AnatomicalLandmarkPoint,
  type TrackedPointSource,
} from '../../../domain/vbt';
import { ActionButton, Body, Chip, Label, Tag } from '../../../shared/components/ui';
import { useTheme } from '../../../shared/theme/ThemeProvider';
import { radii } from '../../../shared/theme/tokens';
import { useScaledStyles } from '../../../shared/theme/useScaledStyles';

/** Static normalized preview coordinates [0..1] for the anatomical silhouette indicator. */
const DIAGRAM_POINTS: Record<string, { x: number; y: number }> = {
  nose: { x: 0.5, y: 0.13 },
  left_shoulder: { x: 0.34, y: 0.27 },
  right_shoulder: { x: 0.66, y: 0.27 },
  shoulder_midpoint: { x: 0.5, y: 0.27 },
  torso_centroid: { x: 0.5, y: 0.38 },
  left_elbow: { x: 0.25, y: 0.42 },
  right_elbow: { x: 0.75, y: 0.42 },
  elbow_midpoint: { x: 0.5, y: 0.42 },
  left_wrist: { x: 0.2, y: 0.55 },
  right_wrist: { x: 0.8, y: 0.55 },
  wrist_midpoint: { x: 0.5, y: 0.55 },
  left_hip: { x: 0.4, y: 0.54 },
  right_hip: { x: 0.6, y: 0.54 },
  hip_midpoint: { x: 0.5, y: 0.54 },
  left_knee: { x: 0.39, y: 0.73 },
  right_knee: { x: 0.61, y: 0.73 },
  knee_midpoint: { x: 0.5, y: 0.73 },
  left_ankle: { x: 0.38, y: 0.9 },
  right_ankle: { x: 0.62, y: 0.9 },
  ankle_midpoint: { x: 0.5, y: 0.9 },
};

const DIAGRAM_SEGMENTS: [string, string][] = [
  ['left_shoulder', 'right_shoulder'],
  ['left_hip', 'right_hip'],
  ['left_shoulder', 'left_hip'],
  ['right_shoulder', 'right_hip'],
  ['left_shoulder', 'left_elbow'],
  ['left_elbow', 'left_wrist'],
  ['right_shoulder', 'right_elbow'],
  ['right_elbow', 'right_wrist'],
  ['left_hip', 'left_knee'],
  ['left_knee', 'left_ankle'],
  ['right_hip', 'right_knee'],
  ['right_knee', 'right_ankle'],
];

const DIAGRAM_W = 112;
const DIAGRAM_H = 148;

function resolveDiagramHighlight(point: TrackedPointSource): { x: number; y: number } | null {
  if (point in DIAGRAM_POINTS) return DIAGRAM_POINTS[point];
  const seg = parseSegmentAnchor(point);
  if (!seg) return null;
  const aName = MP_INDEX_TO_POINT[seg.anchorA];
  const bName = MP_INDEX_TO_POINT[seg.anchorB];
  const a = aName ? DIAGRAM_POINTS[aName] : null;
  const b = bName ? DIAGRAM_POINTS[bName] : null;
  if (!a || !b) return null;
  const dx = (b.x - a.x) * DIAGRAM_W;
  const dy = (b.y - a.y) * DIAGRAM_H;
  const len = Math.hypot(dx, dy);
  if (len < 1) return a;
  const nx = -dy / len;
  const ny = dx / len;
  const px = a.x * DIAGRAM_W + seg.t * dx + seg.perp * len * nx;
  const py = a.y * DIAGRAM_H + seg.t * dy + seg.perp * len * ny;
  return {
    x: Math.max(0.06, Math.min(0.94, px / DIAGRAM_W)),
    y: Math.max(0.06, Math.min(0.94, py / DIAGRAM_H)),
  };
}

/**
 * Clean, accessible body-part selector with a visual anatomical preview diagram,
 * bilateral center presets, and expandable pinpoint Left/Right joint selection.
 */
export function BodyPartSelector({
  value,
  onChange,
  compact = false,
}: {
  value: TrackedPointSource;
  onChange: (point: TrackedPointSource) => void;
  compact?: boolean;
}) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();
  const isIndividual = INDIVIDUAL_LANDMARK_POINTS.includes(value as AnatomicalLandmarkPoint);
  const [showIndividual, setShowIndividual] = useState(isIndividual);

  const highlight = resolveDiagramHighlight(value);
  const seg = parseSegmentAnchor(value);
  const isCustomPinpoint = seg !== null;

  return (
    <View style={styles.root}>
      <View style={[styles.previewRow, { backgroundColor: palette.surfaceMuted, borderColor: palette.border }]}>
        <View
          style={[styles.diagram, { backgroundColor: palette.surface, borderColor: palette.border }]}
          accessible={false}
          importantForAccessibility="no-hide-descendants"
        >
          {/* Head */}
          <View
            style={[
              styles.head,
              {
                left: DIAGRAM_POINTS.nose.x * DIAGRAM_W - 8,
                top: DIAGRAM_POINTS.nose.y * DIAGRAM_H - 8,
                borderColor: palette.textMuted,
              },
            ]}
          />
          {/* Body segments */}
          {DIAGRAM_SEGMENTS.map(([aKey, bKey]) => {
            const a = DIAGRAM_POINTS[aKey];
            const b = DIAGRAM_POINTS[bKey];
            const x1 = a.x * DIAGRAM_W;
            const y1 = a.y * DIAGRAM_H;
            const x2 = b.x * DIAGRAM_W;
            const y2 = b.y * DIAGRAM_H;
            const len = Math.hypot(x2 - x1, y2 - y1);
            const deg = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
            const activeSeg =
              seg !== null &&
              ((MP_INDEX_TO_POINT[seg.anchorA] === aKey && MP_INDEX_TO_POINT[seg.anchorB] === bKey) ||
                (MP_INDEX_TO_POINT[seg.anchorA] === bKey && MP_INDEX_TO_POINT[seg.anchorB] === aKey));
            return (
              <View
                key={`${aKey}-${bKey}`}
                style={{
                  position: 'absolute',
                  left: (x1 + x2) / 2 - len / 2,
                  top: (y1 + y2) / 2 - 1,
                  width: len,
                  height: activeSeg ? 3 : 2,
                  backgroundColor: activeSeg ? palette.accent : palette.textMuted,
                  opacity: activeSeg ? 1 : 0.45,
                  transform: [{ rotate: `${deg}deg` }],
                }}
              />
            );
          })}
          {/* Reference joint dots */}
          {Object.entries(DIAGRAM_POINTS)
            .filter(([k]) => k in MP || INDIVIDUAL_LANDMARK_POINTS.includes(k as AnatomicalLandmarkPoint))
            .map(([k, pt]) => (
              <View
                key={k}
                style={{
                  position: 'absolute',
                  left: pt.x * DIAGRAM_W - 2.5,
                  top: pt.y * DIAGRAM_H - 2.5,
                  width: 5,
                  height: 5,
                  borderRadius: 3,
                  backgroundColor: palette.textMuted,
                  opacity: 0.6,
                }}
              />
            ))}
          {/* Highlighted selected target */}
          {highlight ? (
            <>
              <View
                style={{
                  position: 'absolute',
                  left: highlight.x * DIAGRAM_W - 10,
                  top: highlight.y * DIAGRAM_H - 10,
                  width: 20,
                  height: 20,
                  borderRadius: 10,
                  borderWidth: 2,
                  borderColor: palette.accent,
                  backgroundColor: palette.accentSoft,
                }}
              />
              <View
                style={{
                  position: 'absolute',
                  left: highlight.x * DIAGRAM_W - 4,
                  top: highlight.y * DIAGRAM_H - 4,
                  width: 8,
                  height: 8,
                  borderRadius: 4,
                  backgroundColor: palette.accentStrong,
                }}
              />
            </>
          ) : null}
        </View>

        <View style={styles.previewMeta}>
          <Label>{t('vbt.activeTrackedPoint')}</Label>
          <Tag color={isCustomPinpoint ? palette.success : palette.accent}>
            {formatTrackedPointLabel(value, t)}
          </Tag>
          <Body>{t('vbt.bodyPartHint')}</Body>
        </View>
      </View>

      <Label>{t('vbt.bodyPartCenters')}</Label>
      <View style={styles.chipWrap}>
        {ANATOMICAL_PRESET_POINTS.map((pt) => (
          <Chip
            key={pt}
            label={t(`vbt.trackedPoints.${pt}`)}
            selected={value === pt}
            onPress={() => onChange(pt)}
          />
        ))}
      </View>

      {!compact ? (
        <View style={styles.individualBlock}>
          <View style={styles.individualHeader}>
            <Label>{t('vbt.bodyPartExactJoints')}</Label>
            <ActionButton
              compact
              secondary
              label={showIndividual ? t('vbt.hideExactJoints') : t('vbt.showExactJoints')}
              onPress={() => setShowIndividual((v) => !v)}
            />
          </View>
          {showIndividual ? (
            <View style={styles.chipWrap}>
              {INDIVIDUAL_LANDMARK_POINTS.map((pt) => (
                <Chip
                  key={pt}
                  label={t(`vbt.trackedPoints.${pt}`)}
                  selected={value === pt}
                  onPress={() => onChange(pt)}
                />
              ))}
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const baseStyles = StyleSheet.create({
  root: { gap: 10 },
  previewRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: radii.control,
    borderWidth: 1,
  },
  diagram: {
    width: DIAGRAM_W,
    height: DIAGRAM_H,
    borderRadius: radii.control,
    borderWidth: 1,
    overflow: 'hidden',
  },
  head: {
    position: 'absolute',
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 2,
  },
  previewMeta: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 150,
    gap: 6,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  individualBlock: {
    gap: 8,
  },
  individualHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
});
