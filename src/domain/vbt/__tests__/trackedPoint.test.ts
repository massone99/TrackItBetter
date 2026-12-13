import {
  MP,
  createPinpointAnatomicalTarget,
  defaultConfigForExercise,
  encodeSegmentAnchor,
  extractExerciseSignals,
  formatTrackedPointLabel,
  isKnownTrackedPoint,
  parseSegmentAnchor,
  resolveTrackedPointOnFrame,
  type NormalizedLandmark,
  type VbtRawFrame,
} from '..';

function blankLandmarks(): NormalizedLandmark[] {
  return Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.1, presence: 0.1 }));
}

function makeAthleteFrame(shiftY = 0, shiftX = 0): VbtRawFrame {
  const lm = blankLandmarks();
  const put = (idx: number, x: number, y: number, vis = 0.95) => {
    lm[idx] = { x: x + shiftX, y: y + shiftY, z: 0, visibility: vis, presence: vis };
  };
  put(MP.nose, 0.5, 0.16);
  put(MP.leftShoulder, 0.42, 0.28);
  put(MP.rightShoulder, 0.58, 0.28);
  put(MP.leftElbow, 0.36, 0.40);
  put(MP.rightElbow, 0.64, 0.40);
  put(MP.leftWrist, 0.34, 0.52);
  put(MP.rightWrist, 0.66, 0.52);
  put(MP.leftHip, 0.44, 0.54);
  put(MP.rightHip, 0.56, 0.54);
  put(MP.leftKnee, 0.44, 0.72);
  put(MP.rightKnee, 0.56, 0.72);
  put(MP.leftAnkle, 0.44, 0.88);
  put(MP.rightAnkle, 0.56, 0.88);
  return { frameIndex: 0, timestampMs: 0, width: 720, height: 1280, landmarks: lm };
}

describe('VBT pinpoint trackedPoint domain', () => {
  test('encodes and parses segment-anchored points cleanly and rejects malformed strings', () => {
    const encoded = encodeSegmentAnchor(MP.leftShoulder, MP.leftHip, 0.35, -0.125);
    expect(encoded).toBe('seg:11:23:0.350:-0.125');
    expect(isKnownTrackedPoint(encoded)).toBe(true);
    const parsed = parseSegmentAnchor(encoded);
    expect(parsed).toEqual({ anchorA: 11, anchorB: 23, t: 0.35, perp: -0.125 });

    expect(parseSegmentAnchor('seg:99:11:0.5:0')).toBeNull();
    expect(parseSegmentAnchor('seg:11:11:0.5:0')).toBeNull();
    expect(parseSegmentAnchor('not_a_seg')).toBeNull();
    expect(isKnownTrackedPoint('shoulder_midpoint')).toBe(true);
    expect(isKnownTrackedPoint('left_wrist')).toBe(true);
    expect(isKnownTrackedPoint('bogus_point')).toBe(false);
  });

  test('resolves individual left/right landmarks and midpoints accurately', () => {
    const frame = makeAthleteFrame();
    const ls = resolveTrackedPointOnFrame(frame, 'left_shoulder', 'anatomical', 'pull_up');
    expect(ls.source).toBe('left_shoulder');
    expect(ls.point?.x).toBeCloseTo(0.42, 4);
    expect(ls.point?.y).toBeCloseTo(0.28, 4);

    const rw = resolveTrackedPointOnFrame(frame, 'right_wrist', 'anatomical', 'squat');
    expect(rw.source).toBe('right_wrist');
    expect(rw.point?.x).toBeCloseTo(0.66, 4);
    expect(rw.point?.y).toBeCloseTo(0.52, 4);

    const km = resolveTrackedPointOnFrame(frame, 'knee_midpoint', 'anatomical', 'squat');
    expect(km.source).toBe('knee_midpoint');
    expect(km.point?.x).toBeCloseTo(0.5, 4);
    expect(km.point?.y).toBeCloseTo(0.72, 4);
  });

  test('snaps to closest visible joint when snapToJoint is enabled', () => {
    const frame = makeAthleteFrame();
    const snapped = createPinpointAnatomicalTarget(0.425, 0.282, frame.landmarks, frame.width, frame.height, {
      snapToJoint: true,
    });
    expect(snapped).toBe('left_shoulder');
  });

  test('anchors exact custom tap point to a body segment and tracks translation accurately', () => {
    const frame0 = makeAthleteFrame(0, 0);
    // Tap exact chest/sternum point below shoulder line (not directly on a joint).
    const tapX = 0.5;
    const tapY = 0.34;
    const target = createPinpointAnatomicalTarget(tapX, tapY, frame0.landmarks, frame0.width, frame0.height, {
      snapToJoint: false,
    });
    expect(target).not.toBeNull();
    expect(parseSegmentAnchor(target!)).not.toBeNull();

    // Verify exact round-trip at frame0.
    const r0 = resolveTrackedPointOnFrame(frame0, target!, 'anatomical', 'pull_up');
    expect(r0.point?.x).toBeCloseTo(tapX, 2);
    expect(r0.point?.y).toBeCloseTo(tapY, 2);

    // Move athlete upward by 0.12 (y - 0.12) and sideways by 0.04; pinpoint point must move identically.
    const frame1 = makeAthleteFrame(-0.12, 0.04);
    const r1 = resolveTrackedPointOnFrame(frame1, target!, 'anatomical', 'pull_up');
    expect(r1.point?.x).toBeCloseTo(tapX + 0.04, 2);
    expect(r1.point?.y).toBeCloseTo(tapY - 0.12, 2);
  });

  test('extractExerciseSignals honors explicit pinpoint targets on squat without overriding to hip', () => {
    const cfg = {
      ...defaultConfigForExercise('bodyweight-squat'),
      preferredTrackedPoint: 'left_shoulder' as const,
    };
    const frames = [makeAthleteFrame(0), makeAthleteFrame(0.1)];
    const { signals, primarySource } = extractExerciseSignals(frames, cfg);
    expect(primarySource).toBe('left_shoulder');
    expect(signals[0].trackedSource).toBe('left_shoulder');
    expect(signals[0].xNorm).toBeCloseTo(0.42, 4);
  });

  test('falls back gracefully when a single requested joint is occluded', () => {
    const frame = makeAthleteFrame();
    frame.landmarks[MP.leftWrist].visibility = 0.1;
    const res = resolveTrackedPointOnFrame(frame, 'left_wrist', 'anatomical', 'pull_up');
    expect(res.point).not.toBeNull();
    expect(res.source).toBe('shoulder_midpoint');
  });

  test('formats localized labels for named points and segment anchors', () => {
    const mockT = (key: string, opts?: Record<string, unknown>) =>
      opts ? `${key}:${JSON.stringify(opts)}` : key;
    expect(formatTrackedPointLabel('left_hip', mockT)).toBe('vbt.trackedPoints.left_hip');
    const segLabel = formatTrackedPointLabel('seg:11:23:0.400:0.000', mockT);
    expect(segLabel).toContain('vbt.trackedPoints.customPinpoint');
    expect(segLabel).toContain('vbt.trackedPoints.left_shoulder');
    expect(segLabel).toContain('vbt.trackedPoints.left_hip');
    expect(segLabel).toContain('"pct":40');
  });
});
