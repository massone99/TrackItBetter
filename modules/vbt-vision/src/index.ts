import { requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core';
import type { ComponentType } from 'react';
import type { ViewProps } from 'react-native';
import type { NormalizedLandmark } from '../../../src/domain/vbt/types';

export interface VbtPreviewResult {
  uri: string;
  width: number;
  height: number;
  durationMs: number;
}

export interface VbtNativeAnalyzeOptions {
  maxFps?: number;
  trackEquipment?: boolean;
  seedXNorm?: number;
  seedYNorm?: number;
  seedRadiusNorm?: number;
  equipmentSource?: 'equipment' | 'marker';
}

export interface VbtNativeAnalyzeResult {
  trackUri: string;
  width: number;
  height: number;
  durationMs: number;
  frameCount: number;
}

export interface VbtLiveFrameEvent {
  timestampMs: number;
  width: number;
  height: number;
  landmarks: NormalizedLandmark[];
}

export interface VbtLiveCameraViewProps extends ViewProps {
  active: boolean;
  modelUri: string | null;
  facingFront?: boolean;
  onLiveFrame?: (event: { nativeEvent: VbtLiveFrameEvent }) => void;
  onLiveError?: (event: { nativeEvent: { message: string } }) => void;
}

export interface VbtLiveStartRecordingResult {
  started: boolean;
  uri: string | null;
  recordingStartMs: number;
  reason?: string | null;
}

export interface VbtLiveStopRecordingResult {
  uri: string | null;
  sizeBytes: number;
  durationMs: number;
  recordingStartMs: number;
  error?: string | null;
}

export interface VbtImagePoseResult {
  width: number;
  height: number;
  keypoints: { x: number; y: number; score: number }[];
}

export interface VbtVisionNativeModule {
  extractPreviewFrame(videoUri: string, timeMs: number): Promise<VbtPreviewResult>;
  detectImagePose?(imageUri: string, modelUri: string): Promise<VbtImagePoseResult>;
  analyzeVideo(videoUri: string, modelUri: string, options: VbtNativeAnalyzeOptions): Promise<VbtNativeAnalyzeResult>;
  cancelAnalysis(): void;
  startLiveRecording?(outputUri: string): Promise<VbtLiveStartRecordingResult>;
  stopLiveRecording?(): Promise<VbtLiveStopRecordingResult>;
  addListener?(eventName: 'onVbtProgress', listener: (event: { stage: string; doneFrames: number; estimatedTotalFrames: number }) => void): { remove: () => void };
}

export const VbtVision = requireOptionalNativeModule<VbtVisionNativeModule>('VbtVision');

export const VbtLiveCameraNativeView: ComponentType<VbtLiveCameraViewProps> | null = VbtVision
  ? requireNativeViewManager<VbtLiveCameraViewProps>('VbtVision')
  : null;
