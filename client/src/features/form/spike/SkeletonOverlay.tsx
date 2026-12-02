import { Canvas, Path, Skia } from '@shopify/react-native-skia';
import { StyleSheet } from 'react-native';
import { useDerivedValue, type SharedValue } from 'react-native-reanimated';

import { BONES, facingSide, isFarBone, JOINTS, sideOfLandmark, STRIDE, visibilityOf } from '../pose/landmarks';
import { toView, type Fit, type FrameOrientation, type OverlayGeometry, type PointSpace } from '../pose/overlayTransform';

/** The newest pose, written by the camera thread (never read there: a read would block it). */
export type LivePose = {
  seq: number;
  found: boolean;
  landmarks: number[];
  bufferWidth: number;
  bufferHeight: number;
  orientation: FrameOrientation;
  mirrored: boolean;
  /** Date.now() when the camera thread wrote it, for the UI lag. */
  writtenAt: number;
};

/** The overlay's own settings, set from the screen. */
export type OverlaySettings = { space: PointSpace; swapQuarterTurns: boolean; flipMirror: boolean; fit: Fit; viewWidth: number; viewHeight: number };

const MIN_VISIBILITY = 0.5;

/**
 * The live skeleton (G4.2 spike), drawn by Skia on the UI thread straight from the shared values,
 * so it never waits for the JS thread. Preview only: nothing here goes into the recorded video.
 * The side facing the camera, the one the angles are measured on, is drawn bright; the far side
 * faint, since side-on the engine is least sure of it.
 */
export function SkeletonOverlay({ pose, settings }: { pose: SharedValue<LivePose | null>; settings: SharedValue<OverlaySettings> }) {
  const bones = useDerivedValue(() => bonePath(pose.get(), settings.get(), false));
  const farBones = useDerivedValue(() => bonePath(pose.get(), settings.get(), true));
  const joints = useDerivedValue(() => jointPath(pose.get(), settings.get(), false));
  const farJoints = useDerivedValue(() => jointPath(pose.get(), settings.get(), true));

  return (
    <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
      <Path path={farBones} style="stroke" strokeWidth={3} strokeCap="round" color="#3DDC84" opacity={0.35} />
      <Path path={farJoints} color="#FFFFFF" opacity={0.35} />
      <Path path={bones} style="stroke" strokeWidth={4} strokeCap="round" color="#3DDC84" />
      <Path path={joints} color="#FFFFFF" />
    </Canvas>
  );
}

/** How the overlay maps this pose's points onto the screen. */
function geometryOf(p: LivePose, s: OverlaySettings): OverlayGeometry {
  'worklet';
  return {
    bufferWidth: p.bufferWidth,
    bufferHeight: p.bufferHeight,
    orientation: p.orientation,
    mirror: p.mirrored !== s.flipMirror,
    space: s.space,
    swapQuarterTurns: s.swapQuarterTurns,
    fit: s.fit,
    viewWidth: s.viewWidth,
    viewHeight: s.viewHeight,
  };
}

/** The bones on the side facing the camera (far false), or the rest (far true). */
function bonePath(p: LivePose | null, s: OverlaySettings, far: boolean) {
  'worklet';
  const builder = Skia.PathBuilder.Make();
  if (!p || !p.found || p.landmarks.length < 33 * STRIDE) return builder.detach();
  const near = facingSide(p.landmarks);
  const geometry = geometryOf(p, s);
  for (const [a, b] of BONES) {
    if (isFarBone(a, b, near) !== far) continue;
    if (visibilityOf(p.landmarks, a) < MIN_VISIBILITY || visibilityOf(p.landmarks, b) < MIN_VISIBILITY) continue;
    const from = toView(p.landmarks[a * STRIDE], p.landmarks[a * STRIDE + 1], geometry);
    const to = toView(p.landmarks[b * STRIDE], p.landmarks[b * STRIDE + 1], geometry);
    builder.moveTo(from.x, from.y);
    builder.lineTo(to.x, to.y);
  }
  return builder.detach();
}

/** The joints on the side facing the camera and the nose (far false), or the far side's (far true). */
function jointPath(p: LivePose | null, s: OverlaySettings, far: boolean) {
  'worklet';
  const builder = Skia.PathBuilder.Make();
  if (!p || !p.found || p.landmarks.length < 33 * STRIDE) return builder.detach();
  const near = facingSide(p.landmarks);
  const geometry = geometryOf(p, s);
  for (const index of JOINTS) {
    const side = sideOfLandmark(index);
    if ((side !== undefined && side !== near) !== far) continue;
    if (visibilityOf(p.landmarks, index) < MIN_VISIBILITY) continue;
    const point = toView(p.landmarks[index * STRIDE], p.landmarks[index * STRIDE + 1], geometry);
    builder.addCircle(point.x, point.y, 5);
  }
  return builder.detach();
}
