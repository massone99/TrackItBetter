import type { VbtRep, VbtSessionAnalysis } from './types';

function csvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '';
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function exportVbtAnalysisCsv(
  analysis: VbtSessionAnalysis,
  meta?: { exerciseName?: string; recordedAtIso?: string; netLoadKg?: number | null },
): string {
  const header = [
    'exercise',
    'recorded_at',
    'net_load_kg',
    'archetype',
    'tracked_point',
    'calibration_validity',
    'pixels_per_meter',
    'rep_index',
    'classification',
    'start_ms',
    'concentric_start_ms',
    'concentric_end_ms',
    'eccentric_start_ms',
    'eccentric_end_ms',
    'concentric_dur_s',
    'eccentric_dur_s',
    'isometric_pause_s',
    'total_dur_s',
    'vertical_disp_m',
    'rom_m',
    'rom_norm',
    'mean_concentric_vel_ms',
    'peak_concentric_vel_ms',
    'mean_eccentric_vel_ms',
    'mean_concentric_vel_norm',
    'velocity_loss_pct',
    'horizontal_swing_m',
    'quality_flags',
    'manual_edited',
    'excluded',
  ];

  const rows = analysis.reps.map((rep: VbtRep) =>
    [
      meta?.exerciseName ?? '',
      meta?.recordedAtIso ?? '',
      meta?.netLoadKg ?? '',
      analysis.archetype,
      analysis.trackedPoint,
      analysis.calibration.validity,
      analysis.calibration.pixelsPerMeter?.toFixed(2) ?? '',
      rep.repIndex,
      rep.classification,
      Math.round(rep.startMs),
      Math.round(rep.concentricStartMs),
      Math.round(rep.concentricEndMs),
      Math.round(rep.eccentricStartMs),
      Math.round(rep.eccentricEndMs),
      rep.concentricDurationSec.toFixed(3),
      rep.eccentricDurationSec.toFixed(3),
      rep.isometricPauseSec.toFixed(3),
      rep.totalDurationSec.toFixed(3),
      rep.verticalDisplacementM?.toFixed(4) ?? '',
      rep.romM?.toFixed(4) ?? '',
      rep.romNormalized.toFixed(4),
      rep.meanConcentricVelocityMs?.toFixed(4) ?? '',
      rep.peakConcentricVelocityMs?.toFixed(4) ?? '',
      rep.meanEccentricVelocityMs?.toFixed(4) ?? '',
      rep.meanConcentricVelocityNorm.toFixed(4),
      rep.velocityLossPct.toFixed(2),
      rep.horizontalSwingM?.toFixed(4) ?? '',
      rep.qualityFlags.join('|'),
      rep.manualEdited,
      rep.excluded,
    ]
      .map(csvCell)
      .join(','),
  );

  return [header.join(','), ...rows].join('\n');
}

export function exportVbtAnalysisJson(
  analysis: VbtSessionAnalysis,
  meta?: { exerciseName?: string; recordedAtIso?: string; netLoadKg?: number | null },
): string {
  return JSON.stringify(
    {
      schemaVersion: 1,
      meta: meta ?? {},
      archetype: analysis.archetype,
      trackedPoint: analysis.trackedPoint,
      isCenterOfMass: analysis.isCenterOfMass,
      calibration: analysis.calibration,
      filterMethod: analysis.filterMethod,
      quality: analysis.quality,
      summary: {
        strictRepCount: analysis.strictRepCount,
        partialRepCount: analysis.partialRepCount,
        failedRepCount: analysis.failedRepCount,
        uncertainRepCount: analysis.uncertainRepCount,
        excludedRepCount: analysis.excludedRepCount,
        trimStartMs: analysis.trimStartMs,
        trimEndMs: analysis.trimEndMs,
        fastestRepIndex: analysis.fastestRepIndex,
        slowestRepIndex: analysis.slowestRepIndex,
        fastestMeanVelocityMs: analysis.fastestMeanVelocityMs,
        fastestMeanVelocityNorm: analysis.fastestMeanVelocityNorm,
        setVelocityLossPct: analysis.setVelocityLossPct,
      },
      reps: analysis.reps,
      series: analysis.series,
    },
    null,
    2,
  );
}
