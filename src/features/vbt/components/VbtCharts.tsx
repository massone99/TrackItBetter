import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import type { LoadVelocityRegression, TimeSeriesSample, VbtRep } from '../../../domain/vbt';
import { Body, Label, Text } from '../../../shared/components/ui';
import { useTheme } from '../../../shared/theme/ThemeProvider';
import { fonts } from '../../../shared/theme/typography';
import { MIN_TOUCH_TARGET, radii } from '../../../shared/theme/tokens';
import { useScaledStyles } from '../../../shared/theme/useScaledStyles';
import { pressable } from '../../../shared/components/pressable';

const PLOT_HEIGHT = 136;

/**
 * Downsamples a continuous time-series to at most ~90 points for responsive rendering
 * and draws normalized displacement & vertical velocity curves with a playback cursor.
 */
export function PositionVelocityCurve({
  series,
  isMetric,
  currentTimeMs,
  onSelectTime,
}: {
  series: readonly TimeSeriesSample[];
  isMetric: boolean;
  currentTimeMs: number;
  onSelectTime?: (ms: number) => void;
}) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();
  const [width, setWidth] = useState(280);

  if (series.length < 2) return null;

  const step = Math.max(1, Math.floor(series.length / 90));
  const sampled = series.filter((_, idx) => idx % step === 0 || idx === series.length - 1);
  const dispVals = sampled.map((s) => (isMetric && s.displacementM !== null ? s.displacementM : s.displacementNorm));
  const velVals = sampled.map((s) => (isMetric && s.velocityMs !== null ? s.velocityMs : s.velocityNorm));

  const minD = Math.min(...dispVals);
  const maxD = Math.max(...dispVals);
  const spanD = Math.max(1e-4, maxD - minD);

  const maxAbsV = Math.max(1e-4, ...velVals.map(Math.abs));
  const tStart = series[0].timestampMs;
  const tEnd = series[series.length - 1].timestampMs;
  const tSpan = Math.max(1, tEnd - tStart);

  const pointCoords = (vals: readonly number[], minVal: number, span: number) =>
    sampled.map((s, i) => ({
      x: ((s.timestampMs - tStart) / tSpan) * width,
      y: PLOT_HEIGHT - 8 - ((vals[i] - minVal) / span) * (PLOT_HEIGHT - 16),
    }));

  const dispPts = pointCoords(dispVals, minD, spanD);
  const velPts = pointCoords(velVals, -maxAbsV, maxAbsV * 2);
  const zeroY = PLOT_HEIGHT - 8 - ((0 - -maxAbsV) / (maxAbsV * 2)) * (PLOT_HEIGHT - 16);
  const cursorX = Math.max(0, Math.min(width - 2, ((currentTimeMs - tStart) / tSpan) * width));

  const renderSegments = (pts: { x: number; y: number }[], color: string, prefix: string) =>
    pts.map((pt, i) => {
      if (i === 0) return null;
      const prev = pts[i - 1];
      const dx = pt.x - prev.x;
      const dy = pt.y - prev.y;
      const len = Math.hypot(dx, dy);
      const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
      return (
        <View
          key={`${prefix}-${i}`}
          style={[
            styles.segment,
            {
              width: len,
              left: (prev.x + pt.x - len) / 2,
              top: (prev.y + pt.y) / 2 - 1,
              backgroundColor: color,
              transform: [{ rotate: `${angle}deg` }],
            },
          ]}
        />
      );
    });

  return (
    <View style={styles.chartBlock}>
      <View style={styles.legendRow}>
        <View style={styles.legendItem}>
          <View style={[styles.swatch, { backgroundColor: palette.accentStrong }]} />
          <Text style={[styles.legendText, { color: palette.textMuted }]}>{isMetric ? t('vbt.chartPosMetric') : t('vbt.chartPosNorm')}</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.swatch, { backgroundColor: palette.record }]} />
          <Text style={[styles.legendText, { color: palette.textMuted }]}>{isMetric ? t('vbt.chartVelMetric') : t('vbt.chartVelNorm')}</Text>
        </View>
        <Text style={[styles.monoMuted, { color: palette.textMuted }]}>
          {isMetric ? `±${maxAbsV.toFixed(2)} m/s` : `±${maxAbsV.toFixed(2)} /s`}
        </Text>
      </View>
      <Pressable
        accessibilityRole="adjustable"
        accessibilityLabel={t('vbt.chartsTitle')}
        onLayout={(e) => setWidth(Math.max(120, e.nativeEvent.layout.width))}
        onPress={(e) => {
          if (!onSelectTime) return;
          const ratio = Math.max(0, Math.min(1, e.nativeEvent.locationX / Math.max(1, width)));
          onSelectTime(tStart + ratio * tSpan);
        }}
        style={[styles.plotBox, { height: PLOT_HEIGHT, borderColor: palette.border, backgroundColor: palette.surfaceMuted }]}
      >
        <View style={[styles.zeroLine, { top: zeroY, backgroundColor: palette.border }]} />
        {renderSegments(dispPts, palette.accentStrong, 'disp')}
        {renderSegments(velPts, palette.record, 'vel')}
        <View style={[styles.cursorLine, { left: cursorX, backgroundColor: palette.text }]} />
      </Pressable>
    </View>
  );
}

/** Per-rep Mean & Peak Concentric Velocity bars + Velocity Loss (%) threshold chart. */
export function RepVelocityAndLossCharts({
  reps,
  isMetric,
  lossThresholdPct,
  fastestRepIndex,
  slowestRepIndex,
  onSelectRep,
}: {
  reps: readonly VbtRep[];
  isMetric: boolean;
  lossThresholdPct: number;
  fastestRepIndex: number | null;
  slowestRepIndex: number | null;
  onSelectRep?: (rep: VbtRep) => void;
}) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();
  const [viewport, setViewport] = useState(280);

  const activeReps = reps.filter((r) => !r.excluded);
  if (activeReps.length === 0) return null;

  const plotW = Math.max(viewport, activeReps.length * MIN_TOUCH_TARGET);
  const peakVals = activeReps.map((r) => (isMetric && r.peakConcentricVelocityMs !== null ? r.peakConcentricVelocityMs : r.peakConcentricVelocityNorm));
  const meanVals = activeReps.map((r) => (isMetric && r.meanConcentricVelocityMs !== null ? r.meanConcentricVelocityMs : r.meanConcentricVelocityNorm));
  const maxVel = Math.max(0.1, ...peakVals, ...meanVals);
  const maxLoss = Math.max(lossThresholdPct + 5, 30, ...activeReps.map((r) => r.velocityLossPct));
  const thresholdTop = PLOT_HEIGHT - (lossThresholdPct / maxLoss) * (PLOT_HEIGHT - 16) - 4;

  return (
    <View style={styles.chartBlock} onLayout={(e) => setViewport(Math.max(140, e.nativeEvent.layout.width))}>
      <Label>{t('vbt.repVelChartTitle')}</Label>
      <ScrollView horizontal showsHorizontalScrollIndicator={plotW > viewport}>
        <View style={[styles.barRow, { width: plotW, minHeight: PLOT_HEIGHT + 28, borderBottomColor: palette.border }]}>
          {activeReps.map((rep, idx) => {
            const trackH = PLOT_HEIGHT - 20;
            const meanH = Math.max(4, Math.min(trackH, (meanVals[idx] / maxVel) * trackH));
            const peakBottom = Math.max(0, Math.min(trackH - 3, (peakVals[idx] / maxVel) * (trackH - 3)));
            const isFastest = rep.repIndex === fastestRepIndex;
            const isSlowest = rep.repIndex === slowestRepIndex;
            const barColor = isFastest ? palette.success : isSlowest ? palette.warning : palette.accentStrong;
            return (
              <Pressable
                key={rep.repIndex}
                accessibilityRole="button"
                accessibilityLabel={t('vbt.repNumber', { index: rep.repIndex })}
                onPress={() => onSelectRep?.(rep)}
                style={pressable(styles.barCol)}
              >
                <Text style={[styles.barValue, { color: palette.textMuted }]}>
                  {isMetric && rep.meanConcentricVelocityMs !== null
                    ? rep.meanConcentricVelocityMs.toFixed(2)
                    : rep.meanConcentricVelocityNorm.toFixed(2)}
                </Text>
                <View style={[styles.barTrack, { height: trackH }]}>
                  <View style={[styles.peakTick, { bottom: peakBottom, backgroundColor: palette.record }]} />
                  <View style={[styles.barFill, { height: meanH, backgroundColor: barColor }]} />
                </View>
                <Text style={[styles.barLabel, { color: palette.text }]}>{`#${rep.repIndex}`}</Text>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>

      <Label>{t('vbt.velLossChartTitle')}</Label>
      <ScrollView horizontal showsHorizontalScrollIndicator={plotW > viewport}>
        <View style={[styles.barRow, { width: plotW, minHeight: PLOT_HEIGHT + 24, borderBottomColor: palette.border }]}>
          <View style={[styles.thresholdLine, { top: thresholdTop, backgroundColor: palette.warning }]} />
          {activeReps.map((rep) => {
            const lossTrackH = PLOT_HEIGHT - 16;
            const lossH = Math.max(2, Math.min(lossTrackH, (rep.velocityLossPct / maxLoss) * lossTrackH));
            const over = rep.velocityLossPct >= lossThresholdPct;
            return (
              <Pressable
                key={`loss-${rep.repIndex}`}
                accessibilityRole="button"
                accessibilityLabel={t('vbt.repNumber', { index: rep.repIndex })}
                onPress={() => onSelectRep?.(rep)}
                style={pressable(styles.barCol)}
              >
                <Text style={[styles.barValue, { color: over ? palette.warning : palette.textMuted }]}>{`${Math.round(rep.velocityLossPct)}%`}</Text>
                <View style={[styles.barTrack, { height: lossTrackH }]}>
                  <View style={[styles.barFill, { height: lossH, backgroundColor: over ? palette.warning : palette.accent }]} />
                </View>
                <Text style={[styles.barLabel, { color: palette.text }]}>{`#${rep.repIndex}`}</Text>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

/** ROM consistency and per-rep phase duration breakdown (Concentric / Pause / Eccentric). */
export function RomAndDurationChart({
  reps,
  isMetric,
}: {
  reps: readonly VbtRep[];
  isMetric: boolean;
}) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();
  const activeReps = reps.filter((r) => !r.excluded);
  if (activeReps.length === 0) return null;

  const maxRom = Math.max(0.1, ...activeReps.map((r) => (isMetric && r.romM !== null ? r.romM : r.romNormalized)));

  return (
    <View style={styles.chartBlock}>
      <Label>{t('vbt.romDurationChartTitle')}</Label>
      <View style={styles.legendRow}>
        <View style={styles.legendItem}>
          <View style={[styles.swatch, { backgroundColor: palette.accentStrong }]} />
          <Text style={[styles.legendText, { color: palette.textMuted }]}>{t('vbt.concentricLabel')}</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.swatch, { backgroundColor: palette.record }]} />
          <Text style={[styles.legendText, { color: palette.textMuted }]}>{t('vbt.pauseLabel')}</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.swatch, { backgroundColor: palette.success }]} />
          <Text style={[styles.legendText, { color: palette.textMuted }]}>{t('vbt.eccentricLabel')}</Text>
        </View>
      </View>

      {activeReps.map((rep) => {
        const romVal = isMetric && rep.romM !== null ? rep.romM : rep.romNormalized;
        const romPct = Math.round((romVal / maxRom) * 100);
        return (
          <View key={`dur-${rep.repIndex}`} style={styles.durRow}>
            <Text style={[styles.durIndex, { color: palette.text }]}>{`#${rep.repIndex}`}</Text>
            <View style={styles.durBars}>
              <View style={styles.stackedTrack}>
                <View style={[styles.phaseSeg, { flex: Math.max(0.05, rep.concentricDurationSec), backgroundColor: palette.accentStrong }]} />
                {rep.isometricPauseSec > 0.02 ? (
                  <View style={[styles.phaseSeg, { flex: rep.isometricPauseSec, backgroundColor: palette.record }]} />
                ) : null}
                <View style={[styles.phaseSeg, { flex: Math.max(0.05, rep.eccentricDurationSec), backgroundColor: palette.success }]} />
              </View>
              <View style={[styles.romBarTrack, { backgroundColor: palette.surfaceMuted }]}>
                <View style={[styles.romBarFill, { width: `${Math.min(100, romPct)}%`, backgroundColor: palette.accent }]} />
              </View>
            </View>
            <Text style={[styles.monoMuted, { color: palette.textMuted }]}>
              {`${rep.concentricDurationSec.toFixed(2)}s / ${isMetric && rep.romM !== null ? `${(rep.romM * 100).toFixed(0)}cm` : `${romPct}%`}`}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

/** Scatter + linear regression chart for individual Load-Velocity profiles. */
export function LoadVelocityChart({
  regression,
  onSelectSession,
}: {
  regression: LoadVelocityRegression;
  onSelectSession?: (sessionId: string) => void;
}) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();
  const [width, setWidth] = useState(280);

  if (regression.points.length === 0) {
    return <Body>{t('vbt.loadVelocityInsufficient')}</Body>;
  }

  const loads = regression.points.map((p) => p.netLoadKg);
  const vels = regression.points.map((p) => p.fastestMeanVelocityMs);
  const minX = Math.min(...loads) - 2;
  const maxX = Math.max(...loads) + 2;
  const spanX = Math.max(1, maxX - minX);
  const minY = 0;
  const maxY = Math.max(0.8, ...vels) * 1.1;

  const toX = (kg: number) => 12 + ((kg - minX) / spanX) * (width - 24);
  const toY = (v: number) => PLOT_HEIGHT - 12 - ((Math.max(minY, Math.min(maxY, v)) - minY) / (maxY - minY)) * (PLOT_HEIGHT - 24);

  const lineStart =
    regression.slope !== null && regression.intercept !== null
      ? { x: toX(minX), y: toY(regression.slope * minX + regression.intercept) }
      : null;
  const lineEnd =
    regression.slope !== null && regression.intercept !== null
      ? { x: toX(maxX), y: toY(regression.slope * maxX + regression.intercept) }
      : null;

  return (
    <View style={styles.chartBlock}>
      <View style={styles.legendRow}>
        <Text style={[styles.monoMuted, { color: palette.textMuted }]}>{`${maxY.toFixed(2)} m/s`}</Text>
        <Text style={[styles.monoMuted, { color: palette.textMuted }]}>{`0.00 m/s`}</Text>
      </View>
      <View
        onLayout={(e) => setWidth(Math.max(140, e.nativeEvent.layout.width))}
        style={[styles.plotBox, { height: PLOT_HEIGHT, borderColor: palette.border, backgroundColor: palette.surfaceMuted }]}
      >
        {lineStart && lineEnd ? (
          <View
            pointerEvents="none"
            style={[
              styles.segment,
              {
                width: Math.hypot(lineEnd.x - lineStart.x, lineEnd.y - lineStart.y),
                left: (lineStart.x + lineEnd.x - Math.hypot(lineEnd.x - lineStart.x, lineEnd.y - lineStart.y)) / 2,
                top: (lineStart.y + lineEnd.y) / 2 - 1,
                backgroundColor: palette.record,
                transform: [{ rotate: `${(Math.atan2(lineEnd.y - lineStart.y, lineEnd.x - lineStart.x) * 180) / Math.PI}deg` }],
              },
            ]}
          />
        ) : null}
        {regression.points.map((pt) =>
          onSelectSession ? (
            <Pressable
              key={pt.sessionId}
              accessibilityRole="button"
              accessibilityLabel={`${pt.netLoadKg.toFixed(1)} kg · ${pt.fastestMeanVelocityMs.toFixed(2)} m/s`}
              hitSlop={20}
              onPress={() => onSelectSession(pt.sessionId)}
              style={pressable([
                styles.scatterDot,
                {
                  left: toX(pt.netLoadKg) - 6,
                  top: toY(pt.fastestMeanVelocityMs) - 6,
                  backgroundColor: palette.accentStrong,
                  borderColor: palette.surface,
                },
              ])}
            />
          ) : (
            <View
              key={pt.sessionId}
              style={[
                styles.scatterDot,
                {
                  left: toX(pt.netLoadKg) - 6,
                  top: toY(pt.fastestMeanVelocityMs) - 6,
                  backgroundColor: palette.accentStrong,
                  borderColor: palette.surface,
                },
              ]}
            />
          ),
        )}
      </View>
      <View style={styles.legendRow}>
        <Text style={[styles.monoMuted, { color: palette.textMuted }]}>{`${Math.round(minX + 2)} kg`}</Text>
        <Text style={[styles.monoMuted, { color: palette.textMuted }]}>{`${Math.round(maxX - 2)} kg`}</Text>
      </View>
      {regression.slope !== null && regression.rSquared !== null ? (
        <Body>
          {t('vbt.loadVelocityFit', {
            count: regression.points.length,
            slope: regression.slope.toFixed(4),
            r2: regression.rSquared.toFixed(2),
          })}
        </Body>
      ) : (
        <Body>{t('vbt.loadVelocityInsufficient')}</Body>
      )}
    </View>
  );
}

const baseStyles = StyleSheet.create({
  chartBlock: { gap: 10 },
  legendRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, justifyContent: 'space-between' },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  swatch: { width: 10, height: 10, borderRadius: 2 },
  legendText: { fontSize: 12 },
  monoMuted: { fontFamily: fonts.mono, fontSize: 12 },
  plotBox: { borderWidth: 1, borderRadius: radii.control, overflow: 'hidden', position: 'relative' },
  zeroLine: { position: 'absolute', left: 0, right: 0, height: 1 },
  cursorLine: { position: 'absolute', top: 0, bottom: 0, width: 2, opacity: 0.7 },
  segment: { position: 'absolute', height: 2 },
  barRow: { flexDirection: 'row', alignItems: 'flex-end', borderBottomWidth: 1, position: 'relative' },
  barCol: { flex: 1, minWidth: MIN_TOUCH_TARGET, alignItems: 'center', gap: 4, paddingBottom: 4 },
  barTrack: { width: 22, justifyContent: 'flex-end', position: 'relative', alignItems: 'center' },
  barFill: { width: 16, borderTopLeftRadius: 2, borderTopRightRadius: 2 },
  peakTick: { position: 'absolute', width: 22, height: 3, borderRadius: 1 },
  barValue: { fontFamily: fonts.mono, fontSize: 12 },
  barLabel: { fontFamily: fonts.mono, fontSize: 12 },
  thresholdLine: { position: 'absolute', left: 0, right: 0, height: 1.5, opacity: 0.85 },
  durRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  durIndex: { fontFamily: fonts.mono, fontSize: 13, minWidth: 28 },
  durBars: { flex: 1, minWidth: 120, gap: 4 },
  stackedTrack: { flexDirection: 'row', height: 8, gap: 2 },
  phaseSeg: { height: 8, borderRadius: 2 },
  romBarTrack: { height: 4, borderRadius: 2, overflow: 'hidden' },
  romBarFill: { height: 4, borderRadius: 2 },
  scatterDot: { position: 'absolute', width: 12, height: 12, borderRadius: 6, borderWidth: 1.5 },
});
