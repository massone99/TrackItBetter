/** MediaPipe Pose Landmarker 33-keypoint indices. */
export const MP = {
  nose: 0,
  leftEyeInner: 1,
  leftEye: 2,
  leftEyeOuter: 3,
  rightEyeInner: 4,
  rightEye: 5,
  rightEyeOuter: 6,
  leftEar: 7,
  rightEar: 8,
  mouthLeft: 9,
  mouthRight: 10,
  leftShoulder: 11,
  rightShoulder: 12,
  leftElbow: 13,
  rightElbow: 14,
  leftWrist: 15,
  rightWrist: 16,
  leftPinky: 17,
  rightPinky: 18,
  leftIndex: 19,
  rightIndex: 20,
  leftThumb: 21,
  rightThumb: 22,
  leftHip: 23,
  rightHip: 24,
  leftKnee: 25,
  rightKnee: 26,
  leftAnkle: 27,
  rightAnkle: 28,
  leftHeel: 29,
  rightHeel: 30,
  leftFootIndex: 31,
  rightFootIndex: 32,
} as const;

export type MpLandmarkIndex = (typeof MP)[keyof typeof MP];

/** Single landmark in normalized [0..1] image coordinates (with depth z, visibility, presence). */
export interface NormalizedLandmark {
  x: number;
  y: number;
  z: number;
  visibility: number;
  presence: number;
}

/** Equipment / barbell / visual-marker observation in normalized [0..1] image coordinates. */
export interface EquipmentObservation {
  x: number;
  y: number;
  radiusNorm?: number;
  confidence: number;
  source: 'equipment' | 'marker';
}

/** Global background camera translation relative to previous frame, in image pixels. */
export interface CameraShift {
  dxPx: number;
  dyPx: number;
  confidence: number;
}

/** One frame emitted by native MediaPipe / video decoder (or synthetic benchmark). */
export interface VbtRawFrame {
  frameIndex: number;
  /** Exact presentation timestamp in milliseconds (never assumed constant FPS). */
  timestampMs: number;
  width: number;
  height: number;
  /** 33 MediaPipe normalized landmarks; empty if no athlete detected in this frame. */
  landmarks: NormalizedLandmark[];
  equipment?: EquipmentObservation | null;
  cameraShift?: CameraShift | null;
}

export interface VbtRawTrack {
  version: 1;
  width: number;
  height: number;
  durationMs: number;
  frames: VbtRawFrame[];
}

export type VbtArchetype =
  | 'pull_up'
  | 'dip'
  | 'push_up'
  | 'squat'
  | 'bench_press'
  | 'deadlift'
  | 'custom_vertical';

export type LegacyTrackedPointSource =
  | 'shoulder_midpoint'
  | 'torso_centroid'
  | 'hip_midpoint'
  | 'wrist_midpoint'
  | 'barbell_plate'
  | 'visual_marker';

export type AnatomicalLandmarkPoint =
  | 'elbow_midpoint'
  | 'knee_midpoint'
  | 'ankle_midpoint'
  | 'nose'
  | 'left_shoulder'
  | 'right_shoulder'
  | 'left_elbow'
  | 'right_elbow'
  | 'left_wrist'
  | 'right_wrist'
  | 'left_hip'
  | 'right_hip'
  | 'left_knee'
  | 'right_knee'
  | 'left_ankle'
  | 'right_ankle';

/** Custom anatomical point anchored to a body segment (landmarkA -> landmarkB with along/perp offsets). */
export type SegmentAnchorPoint = `seg:${number}:${number}:${string}:${string}`;

export type TrackedPointSource =
  | LegacyTrackedPointSource
  | AnatomicalLandmarkPoint
  | SegmentAnchorPoint;

export type TrackingTarget = 'anatomical' | 'equipment' | 'marker';
export type StartDirection = 'concentric_first' | 'eccentric_first';
export type FilterMethod = 'butterworth' | 'savitzky_golay' | 'one_euro';

export interface VbtExerciseConfig {
  archetype: VbtArchetype;
  trackingTarget: TrackingTarget;
  preferredTrackedPoint: TrackedPointSource;
  startDirection: StartDirection;
  /** Minimum fraction of set/expected ROM to count as strict full ROM (0..1). */
  minRomRatio: number;
  /** Minimum duration of concentric/eccentric phase in ms. */
  minPhaseDurationMs: number;
  /** Minimum lockout joint angle in degrees (e.g. elbow extension for pull-ups/dips/push-ups). */
  extensionAngleDeg: number;
  /** Target bottom/top flexion angle threshold in degrees. */
  flexionAngleDeg: number;
  /** Velocity-loss warning threshold in percent (0..100). */
  velocityLossThresholdPct: number;
  /** Signal filter used for offline analysis. */
  filterMethod: FilterMethod;
  /** Low-pass cutoff frequency in Hz (Butterworth) or target smoothing Hz. */
  cutoffHz: number;
  /** Horizontal swing threshold relative to torso length (pull-ups/dips). */
  swingThresholdRatio: number;
}

export type CalibrationMode =
  | 'two_point'
  | 'reference_object'
  | 'weight_plate'
  | 'anatomical_fallback'
  | 'none';

export type CalibrationValidity =
  | 'valid_metric'
  | 'low_confidence_anatomical'
  | 'invalid'
  | 'uncalibrated';

export interface CalibrationPoint {
  /** Normalized [0..1] image X. */
  xNorm: number;
  /** Normalized [0..1] image Y. */
  yNorm: number;
}

export interface CalibrationInput {
  mode: CalibrationMode;
  frameWidth: number;
  frameHeight: number;
  /** Two calibration endpoints for two_point / reference_object / weight_plate diameter. */
  p1?: CalibrationPoint;
  p2?: CalibrationPoint;
  /** Known real-world distance between p1 and p2 in millimeters. */
  knownLengthMm?: number;
  /** Standard weight plate diameter in millimeters (e.g. 450 mm). */
  plateDiameterMm?: number;
  /** Measured plate diameter in image pixels (if circle-fitted directly). */
  plateDiameterPx?: number;
  /** Optional athlete height in cm for lower-confidence anatomical scaling fallback. */
  athleteHeightCm?: number;
  /** Optional observed torso or forearm length in pixels for anatomical fallback. */
  anatomicalSpanPx?: number;
  /** Anatomical segment used when mode === 'anatomical_fallback'. */
  anatomicalSegment?: 'torso' | 'forearm' | 'upper_arm';
  /** Optional measured camera roll/tilt in degrees from vertical/horizontal reference. */
  cameraTiltDeg?: number;
  /** Optional perspective obliqueness estimate in degrees (0 = perpendicular side-on). */
  cameraObliqueDeg?: number;
}

export interface CalibrationResult {
  mode: CalibrationMode;
  validity: CalibrationValidity;
  /** Null when uncalibrated or invalid; must NEVER be used to fabricate m/s when null. */
  pixelsPerMeter: number | null;
  pixelSpan: number | null;
  cameraTiltDeg: number | null;
  cameraObliqueDeg: number | null;
  warnings: CalibrationWarning[];
  invalidReason: string | null;
}

export type CalibrationWarning =
  | 'excessive_tilt'
  | 'oblique_camera_angle'
  | 'anatomical_fallback_low_confidence'
  | 'short_calibration_span'
  | 'uncalibrated_normalized_only';

export type VbtRepClassification =
  | 'strict_full_rom'
  | 'partial_rom'
  | 'failed'
  | 'uncertain';

export type VbtPartialReason =
  | 'rom_below_target'
  | 'incomplete_lockout'
  | 'chin_not_cleared';

export interface VbtAnalysisOptions {
  /** Optional 1-based rep index used as the 100% full-ROM reference instead of max ROM in the set. */
  referenceRepIndex?: number | null;
  /** Minimum inter-rep gap in seconds treated as an intra-set cluster pause (e.g., 5 s). */
  clusterPauseThresholdSec?: number | null;
  /** Optional inclusive trim start timestamp in ms; frames before this are excluded from analysis. */
  trimStartMs?: number | null;
  /** Optional inclusive trim end timestamp in ms; frames after this are excluded from analysis. */
  trimEndMs?: number | null;
}

export type VbtQualityFlag =
  | 'short_gap_interpolated'
  | 'long_occlusion'
  | 'low_landmark_confidence'
  | 'camera_movement'
  | 'excessive_swing'
  | 'incomplete_lockout'
  | 'chin_clearance_uncertain'
  | 'equipment_fallback_to_anatomical'
  | 'variable_frame_rate'
  | 'manual_boundary_edited';

export interface RepJointMetrics {
  minElbowDeg?: number;
  maxElbowDeg?: number;
  minKneeDeg?: number;
  maxKneeDeg?: number;
  minHipDeg?: number;
  maxHipDeg?: number;
  peakAngularVelocityDegPerSec?: number;
  chinOverBarConfirmed?: boolean | null;
}

export interface VbtRep {
  repIndex: number;
  classification: VbtRepClassification;
  startMs: number;
  concentricStartMs: number;
  concentricEndMs: number;
  isometricPauseStartMs: number | null;
  isometricPauseEndMs: number | null;
  eccentricStartMs: number;
  eccentricEndMs: number;
  endMs: number;
  concentricDurationSec: number;
  eccentricDurationSec: number;
  isometricPauseSec: number;
  totalDurationSec: number;
  /** Vertical concentric displacement in meters (null if uncalibrated/invalid). */
  verticalDisplacementM: number | null;
  /** Total ROM in meters (null if uncalibrated/invalid). */
  romM: number | null;
  /** Normalized vertical displacement (fraction of image height or torso length). */
  romNormalized: number;
  /** Percentage of the reference full rep's ROM (e.g. 100 = full, 74 = 74% of reference). */
  romPctOfReference?: number;
  /** Explicit reasons why this rep was classified as partial_rom (empty for full reps). */
  partialReasons?: VbtPartialReason[];
  /** 1-based cluster mini-set index when inter-rep pauses split the set into clusters. */
  clusterIndex?: number;
  /** Mean concentric velocity = verticalDisplacementM / concentricDurationSec (null if uncalibrated). */
  meanConcentricVelocityMs: number | null;
  peakConcentricVelocityMs: number | null;
  meanEccentricVelocityMs: number | null;
  /** Normalized concentric speed (normalized units / sec) always available even uncalibrated. */
  meanConcentricVelocityNorm: number;
  peakConcentricVelocityNorm: number;
  meanEccentricVelocityNorm: number;
  /** 100 * (1 - currentMCV / fastestValidMCV), using metric MCV when calibrated else normalized MCV. */
  velocityLossPct: number;
  horizontalSwingM: number | null;
  horizontalSwingNorm: number;
  jointMetrics: RepJointMetrics;
  qualityFlags: VbtQualityFlag[];
  manualEdited: boolean;
  /** True when the user excluded a falsely detected rep from all set metrics, velocity loss, and charts. */
  excluded: boolean;
}

export interface ManualRepBoundary {
  repIndex: number;
  concentricStartMs: number;
  concentricEndMs: number;
  eccentricStartMs: number;
  eccentricEndMs: number;
  classification?: VbtRepClassification;
  /** True when boundaries or classification were manually adjusted (defaults to true for backwards compatibility). */
  manualEdited?: boolean;
  /** True when this rep is excluded from set counts, velocity loss, ROM reference, and charts. */
  excluded?: boolean;
}

export interface TimeSeriesSample {
  timestampMs: number;
  /** Upward displacement in pixels relative to start/baseline (positive = upward). */
  displacementPx: number;
  /** Smoothed upward displacement in meters (null if uncalibrated) or pixels. */
  displacementM: number | null;
  /** Normalized upward displacement (relative to body scale or frame height). */
  displacementNorm: number;
  /** Smoothed vertical velocity in m/s (null if uncalibrated). */
  velocityMs: number | null;
  /** Smoothed normalized vertical velocity (norm units / s). */
  velocityNorm: number;
  /** Horizontal displacement in meters (null if uncalibrated) and normalized. */
  horizontalPx: number;
  elbowDeg: number | null;
  kneeDeg: number | null;
  hipDeg: number | null;
  confidence: number;
  interpolated: boolean;
  occluded: boolean;
  cameraMoving: boolean;
  trackedSource: TrackedPointSource;
}

export interface VbtQualityReport {
  frameCount: number;
  durationMs: number;
  avgFps: number;
  medianDtMs: number;
  dtJitterRatio: number;
  isVariableFrameRate: boolean;
  occludedFrameRatio: number;
  interpolatedFrameRatio: number;
  cameraMovementRatio: number;
  meanLandmarkConfidence: number;
  /** Overall 0..100 quality score. */
  score: number;
  flags: VbtQualityFlag[];
}

export interface VbtSessionAnalysis {
  archetype: VbtArchetype;
  /** Explicit identification of tracked point (distinct from body center of mass). */
  trackedPoint: TrackedPointSource;
  isCenterOfMass: false;
  calibration: CalibrationResult;
  filterMethod: FilterMethod;
  series: TimeSeriesSample[];
  reps: VbtRep[];
  strictRepCount: number;
  partialRepCount: number;
  failedRepCount: number;
  uncertainRepCount: number;
  excludedRepCount: number;
  trimStartMs: number | null;
  trimEndMs: number | null;
  fastestRepIndex: number | null;
  slowestRepIndex: number | null;
  fastestMeanVelocityMs: number | null;
  fastestMeanVelocityNorm: number | null;
  setVelocityLossPct: number | null;
  quality: VbtQualityReport;
}
