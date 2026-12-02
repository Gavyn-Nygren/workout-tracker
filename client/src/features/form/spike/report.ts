import { megabytesPerMinute, summarizeRun, summarizeSteps, type RunSummary, type SpikeSample, type StepSummary } from './metrics';
import type { RunId, SpikeConfig } from './protocol';

/**
 * The camera spike's export (roadmap G4.2): one JSON file per run, shared from the phone so the
 * numbers can be read on the PC. Pure; the screen supplies the device details and the samples.
 */
export const REPORT_SCHEMA = 'g42-perf/1';

export type SpikeConditions = { roomC?: number; inCase?: boolean; batteryHealthPercent?: number; brightnessPercent?: number; notes?: string };

export type SpikeEvent = { t: number; kind: 'start' | 'step' | 'config' | 'engine' | 'thermal' | 'error' | 'interruption' | 'end'; detail: string };

export type SpikeRecording = { t: number; seconds: number; bytes: number; codec: string };

/** The overlay and orientation choices on the screen, so a run's numbers can be tied to them. */
export type SpikeScreenSettings = { orientationMode: string; points: string; swapQuarterTurns: boolean; flipMirror: boolean; fit: string };

/**
 * The pose engine as loaded when the report was saved: which one was asked for (`asked`, the
 * run's last step in a run that changes engines) and what it ran on. Each load is also an event.
 */
export type SpikeEngineState = { asked?: string; ok: boolean; delegateActive: string; loadMs: number; error?: string };

/**
 * One pose as the engine returned it, for checking the model offline: MediaPipe's 33 landmarks as
 * [x, y, z, visibility, presence] fractions of the frame (rounded), with the frame's size and how
 * VisionCamera labelled it. `ms` is milliseconds since the run started.
 */
export type RawPoint = { ms: number; seq: number; orientation: string; mirrored: boolean; width: number; height: number; landmarks: number[] };

/** The last frame's geometry, so a report says how the camera delivered its frames. */
export type SpikeFrameInfo = { orientation: string; mirrored: boolean; width: number; height: number };

/** Only R0 (a minute) keeps its raw points: about 1 MB. Longer runs would be tens of MB. */
export const RAW_POINT_PRESETS: readonly (RunId | 'manual')[] = ['R0'];

/** A landmark array rounded for the file: x and y to 4 places, z to 3, visibility and presence to 2. */
export function roundLandmarks(landmarks: readonly number[]): number[] {
  return landmarks.map((value, i) => {
    if (!Number.isFinite(value)) return 0;
    const places = i % 5 < 2 ? 4 : i % 5 === 2 ? 3 : 2;
    const f = 10 ** places;
    return Math.round(value * f) / f;
  });
}

export type SpikeDevice = { modelId: string | null; modelName: string | null; osVersion: string | null; formSupported: boolean };

export type SpikeReportInput = {
  createdAt: Date;
  presetId: RunId | 'manual';
  presetTitle: string;
  appVersion: string | null;
  device: SpikeDevice;
  conditions: SpikeConditions;
  config: SpikeConfig;
  /** The engine as loaded when the report was saved; null with pose detection off or still loading. */
  engine?: SpikeEngineState | null;
  screen: SpikeScreenSettings;
  /** What the camera settled on (frame rate, pixel format), if VisionCamera said. */
  session?: Record<string, string | number | boolean | null>;
  /** How the camera labelled its frames (from the newest pose), if a pose was seen. */
  frame?: SpikeFrameInfo | null;
  events: readonly SpikeEvent[];
  recordings: readonly SpikeRecording[];
  /** R0 only: every pose read, raw. */
  points?: readonly RawPoint[];
  samples: readonly SpikeSample[];
  /** True when the run ran to its end; false when it was stopped or the screen closed. */
  completed: boolean;
};

export type SpikeReport = {
  schema: typeof REPORT_SCHEMA;
  createdAt: string;
  completed: boolean;
  preset: { id: RunId | 'manual'; title: string };
  app: { version: string | null };
  device: SpikeDevice;
  conditions: SpikeConditions;
  config: SpikeConfig;
  engine: SpikeEngineState | null;
  screen: SpikeScreenSettings;
  session?: Record<string, string | number | boolean | null>;
  frame: SpikeFrameInfo | null;
  summary: RunSummary;
  /** One summary per step (R1's engines, R3's sets and rests). */
  steps: StepSummary[];
  storage: { recordings: number; seconds: number; megabytes: number; megabytesPerMinute: number };
  events: SpikeEvent[];
  recordings: SpikeRecording[];
  samples: SpikeSample[];
  points?: RawPoint[];
};

/** NaN and Infinity aren't JSON; they become null. */
function jsonSafe<T>(value: T): T {
  return JSON.parse(JSON.stringify(value, (_key, v) => (typeof v === 'number' && !Number.isFinite(v) ? null : v))) as T;
}

export function buildReport(input: SpikeReportInput): SpikeReport {
  const seconds = input.recordings.reduce((n, r) => n + r.seconds, 0);
  const bytes = input.recordings.reduce((n, r) => n + r.bytes, 0);
  return jsonSafe({
    schema: REPORT_SCHEMA,
    createdAt: input.createdAt.toISOString(),
    completed: input.completed,
    preset: { id: input.presetId, title: input.presetTitle },
    app: { version: input.appVersion },
    device: input.device,
    conditions: input.conditions,
    config: input.config,
    engine: input.engine ?? null,
    screen: input.screen,
    session: input.session,
    frame: input.frame ?? null,
    summary: summarizeRun(input.samples),
    steps: summarizeSteps(input.samples),
    storage: { recordings: input.recordings.length, seconds, megabytes: bytes / 1_000_000, megabytesPerMinute: megabytesPerMinute(bytes, seconds) },
    events: [...input.events],
    recordings: [...input.recordings],
    samples: [...input.samples],
    ...(input.points ? { points: [...input.points] } : {}),
  });
}

/** "g42-R2-2026-11-09-1405.json", in the phone's local time. */
export function reportFileName(createdAt: Date, presetId: RunId | 'manual' | 'cutshort'): string {
  const two = (n: number) => String(n).padStart(2, '0');
  const date = `${createdAt.getFullYear()}-${two(createdAt.getMonth() + 1)}-${two(createdAt.getDate())}`;
  return `g42-${presetId}-${date}-${two(createdAt.getHours())}${two(createdAt.getMinutes())}.json`;
}

/** The run in progress saves itself under this name; a finished or stopped run removes it. */
export const AUTOSAVE_NAME = 'g42-autosave.json';

/**
 * The name an autosave left by a run iOS cut short is kept under, so the next run's autosave
 * doesn't replace it: "g42-cutshort-2026-11-09-1405.json", from when it was found.
 */
export function cutShortFileName(foundAt: Date): string {
  return reportFileName(foundAt, 'cutshort');
}

export function isCutShort(name: string): boolean {
  return name === AUTOSAVE_NAME || name.startsWith('g42-cutshort-');
}

/**
 * The spike's report files among a folder's file names, newest first by the date in the name.
 * A leftover autosave (the app was closed by iOS mid-run) comes first.
 */
export function savedReportNames(names: readonly string[]): string[] {
  const stamp = (name: string) => /(\d{4}-\d{2}-\d{2}-\d{4})\.json$/.exec(name)?.[1] ?? '9999';
  return names.filter((name) => /^g42-.+\.json$/.test(name)).sort((a, b) => stamp(b).localeCompare(stamp(a)) || a.localeCompare(b));
}
