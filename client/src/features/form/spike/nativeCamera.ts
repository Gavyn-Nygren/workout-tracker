import { requireOptionalNativeModule } from 'expo';
import { TurboModuleRegistry } from 'react-native';

/** The camera stack's native objects: VisionCamera's and the form-pose plugin's. */
const NEEDED = ['CameraFactory', 'FormPose'] as const;

/**
 * Whether this build has the camera stack, and if not, what's missing, so the screen can say
 * which part to look at. `g42Build` says whether the build has the other native code added at
 * G4.2 (expo-battery), which tells a build made before G4.2 from one whose camera code didn't load.
 */
export type CameraStackStatus = { ok: true } | { ok: false; reason: string; g42Build: boolean; registered?: string[] };

/**
 * The camera stack (VisionCamera, Nitro and the form-pose plugin) is in the Tracker Dev build
 * made for G4.2 or later. Expo Go and the first Tracker Dev build don't have it, and importing
 * VisionCamera there throws, so screens check this before loading any camera code. Never throws.
 */
export function cameraStackStatus(): CameraStackStatus {
  let g42Build = false;
  try {
    g42Build = requireOptionalNativeModule('ExpoBattery') != null;
  } catch {
    g42Build = false;
  }
  try {
    if (TurboModuleRegistry.get('NitroModules') == null) return { ok: false, reason: "Nitro's native module isn't in this build.", g42Build };
  } catch (e) {
    return { ok: false, reason: `Looking for Nitro failed: ${message(e)}`, g42Build };
  }
  try {
    // Loaded only once Nitro's native half is known to be there.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { NitroModules } = require('react-native-nitro-modules') as typeof import('react-native-nitro-modules');
    const missing = NEEDED.filter((name) => !NitroModules.hasHybridObject(name));
    if (missing.length === 0) return { ok: true };
    let registered: string[] | undefined;
    try {
      registered = NitroModules.getAllHybridObjectNames();
    } catch {
      registered = undefined;
    }
    return { ok: false, reason: `Nitro loaded, but ${missing.join(' and ')} ${missing.length > 1 ? "aren't" : "isn't"} registered.`, g42Build, registered };
  } catch (e) {
    return { ok: false, reason: `Nitro failed to start: ${message(e)}`, g42Build };
  }
}

export function cameraStackAvailable(): boolean {
  return cameraStackStatus().ok;
}

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
