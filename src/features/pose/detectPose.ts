import { Asset } from 'expo-asset';
import { VbtVision } from '../../../modules/vbt-vision/src';
import type { Pose } from '../../domain/pose';

let modelUriPromise: Promise<string> | null = null;

/**
 * Loads the MediaPipe Pose Landmarker model once; later calls reuse it.
 * Shared with VBT so only one pose model is bundled in the APK.
 */
function getModelUri(): Promise<string> {
  modelUriPromise ??= (async () => {
    // Bundled assets can only be referenced through require().
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const [asset] = await Asset.loadAsync(require('../../../assets/models/pose_landmarker_full.task'));
    if (!asset.localUri) throw new Error('Could not load the pose model');
    return /^[a-z][a-z0-9+.-]*:/i.test(asset.localUri) ? asset.localUri : `file://${asset.localUri}`;
  })().catch((error: unknown) => {
    modelUriPromise = null;
    throw error;
  });
  return modelUriPromise;
}

export const poseDetectionAvailable = Boolean(VbtVision?.detectImagePose);

/** Runs one step of the analysis; a failure names the step, so the message on screen says where it broke. */
async function step<T>(name: string, run: () => Promise<T> | T): Promise<T> {
  try {
    return await run();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`[pose] ${name} failed:`, error);
    throw new Error(`${name}: ${message}`);
  }
}

/**
 * Detects the 17 body keypoints in an image file on-device via MediaPipe PoseLandmarker.
 */
export async function detectPose(uri: string): Promise<{ pose: Pose; width: number; height: number }> {
  const detect = VbtVision?.detectImagePose;
  if (!detect) throw new Error('model: pose detection is not available on this platform');
  const modelUri = await step('model', getModelUri);
  const result = await step('run model', () => detect(uri, modelUri));
  return {
    pose: result.keypoints,
    width: result.width,
    height: result.height,
  };
}
