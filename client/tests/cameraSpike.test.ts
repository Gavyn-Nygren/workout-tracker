// The camera spike's numbers, runs and export (G4.2): per-second windows from the camera and UI
// threads, run summaries (frame rate, latency, heat, battery drain from stepped levels, storage),
// the timed runs the owner plays, and the JSON file shared from the phone.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  addDrop,
  batteryDrain,
  closeAngleWindow,
  clockLooksRight,
  closeCameraWindow,
  closeUiWindow,
  cpuPercent,
  emptyDrops,
  isSettling,
  mainSide,
  megabytesPerMinute,
  newAngleWindow,
  newCameraWindow,
  newUiWindow,
  percentile,
  pressureName,
  recentRange,
  recordAngles,
  recordFrame,
  recordUiTick,
  summarizeRun,
  summarizeSteps,
  thermalTimeline,
  summarizeAngles,
  totalDrops,
  worstThermal,
  type AngleReading,
  type SpikeSample,
} from '../src/features/form/spike/metrics';
import { configForStep, DEFAULT_CONFIG, describeConfig, formatDuration, presetById, RUN_PRESETS, stepAt, totalSeconds } from '../src/features/form/spike/protocol';
import { AUTOSAVE_NAME, buildReport, cutShortFileName, isCutShort, RAW_POINT_PRESETS, REPORT_SCHEMA, reportFileName, roundLandmarks, savedReportNames } from '../src/features/form/spike/report';

describe('percentiles', () => {
  test('nearest rank, ignoring NaN', () => {
    const values = [5, 1, 4, 2, 3, NaN];
    assert.equal(percentile(values, 50), 3);
    assert.equal(percentile(values, 95), 5);
    assert.equal(percentile(values, 0), 1);
    assert.ok(Number.isNaN(percentile([], 50)));
  });
});

describe('camera window', () => {
  test('a second of frames: rate, timings and the gap between captures', () => {
    const w = newCameraWindow(1000);
    for (let i = 0; i < 30; i++) {
      const frameMs = 1000 + i * 33;
      recordFrame(w, { ok: true, poseFound: i % 3 !== 0, frameMs, entryMs: frameMs + 5, resultMs: frameMs + 25, inferMs: 18 + (i % 5) });
    }
    recordFrame(w, { ok: false, error: 'boom', poseFound: false, frameMs: 2000, entryMs: 2000, resultMs: 2000, inferMs: 0 });
    const second = closeCameraWindow(w, 2000);
    assert.equal(second.frames, 31);
    assert.equal(second.errors, 1);
    assert.equal(second.lastError, 'boom');
    assert.equal(second.poses, 20);
    assert.equal(Math.round(second.fps), 31);
    assert.equal(second.ageP50, 25);
    assert.equal(second.queueP50, 5);
    assert.equal(second.stepP50, 33);
    assert.equal(second.inferMax, 22);
  });

  test('the gap carries over into the next window', () => {
    const w = newCameraWindow(0, 967);
    recordFrame(w, { ok: true, poseFound: true, frameMs: 1000, entryMs: 1001, resultMs: 1020, inferMs: 19 });
    assert.deepEqual(w.step, [33]);
  });
});

describe('UI window', () => {
  test('counts refreshes, and overlay updates only for a new pose', () => {
    const w = newUiWindow(0);
    recordUiTick(w, 10, 1, 4);
    recordUiTick(w, 26, 1, 4);
    recordUiTick(w, 43, 2, 38);
    recordUiTick(w, 60, 2, 38);
    const second = closeUiWindow(w, 1000);
    assert.equal(second.refreshHz, 4);
    assert.equal(second.overlayFps, 2);
    assert.equal(second.lagP50, 5);
    assert.equal(second.lagP95, 6);
  });
});

describe('run numbers', () => {
  test('frame drops by reason', () => {
    const drops = emptyDrops();
    for (const r of ['frame-was-late', 'out-of-buffers', 'out-of-buffers', 'discontinuity', 'unknown', 'something-new']) addDrop(drops, r);
    assert.deepEqual(drops, { late: 1, outOfBuffers: 2, discontinuity: 1, unknown: 2 });
    assert.equal(totalDrops(drops), 6);
  });

  test('CPU use is a share of one core', () => {
    assert.equal(cpuPercent({ hostMs: 0, cpuSeconds: 10 }, { hostMs: 2000, cpuSeconds: 13 }), 150);
    assert.ok(Number.isNaN(cpuPercent({ hostMs: 0, cpuSeconds: 1 }, { hostMs: 0, cpuSeconds: 2 })));
  });

  test('time in each thermal state, and when each was first reached', () => {
    const t = thermalTimeline([
      { t: 0, thermalState: 0 },
      { t: 300, thermalState: 1 },
      { t: 900, thermalState: 2 },
      { t: 1000, thermalState: 1 },
      { t: 1200, thermalState: 1 },
    ]);
    assert.deepEqual(t.seconds, { nominal: 300, fair: 800, serious: 100, critical: 0, unknown: 0 });
    assert.deepEqual(t.firstReached, { nominal: 0, fair: 300, serious: 900 });
  });

  test('the hottest state reached, critical included', () => {
    assert.equal(worstThermal({ nominal: 0 }), 'nominal');
    assert.equal(worstThermal({ nominal: 0, fair: 40, serious: 90 }), 'serious');
    assert.equal(worstThermal({ critical: 0 }), 'critical');
    assert.equal(worstThermal({ unknown: 0 }), 'unknown');
    assert.equal(worstThermal({}), 'unknown');
  });

  test("the camera's pressure level is one short word", () => {
    assert.equal(pressureName('AVCaptureSystemPressureLevelNominal'), 'nominal');
    assert.equal(pressureName('AVCaptureSystemPressureLevelSerious'), 'serious');
    assert.equal(pressureName('fair'), 'fair');
    assert.equal(pressureName('unknown'), 'unknown');
    assert.equal(pressureName(''), 'unknown');
    assert.equal(pressureName(undefined), 'unknown');
  });

  test('battery drain from stepped levels uses the first and last step', () => {
    // 5% steps: 80% until 200 s, 75% at 200 s, 70% at 1100 s → 5 points in 900 s = 20 %/h.
    const readings = [
      { t: 0, level: 0.8, charging: false },
      { t: 100, level: 0.8, charging: false },
      { t: 200, level: 0.75, charging: false },
      { t: 600, level: 0.75, charging: false },
      { t: 1100, level: 0.7, charging: false },
      { t: 1200, level: 0.7, charging: false },
    ];
    const drain = batteryDrain(readings);
    assert.equal(drain.precise, true);
    assert.ok(Math.abs(drain.percentPerHour - 20) < 1e-9);
    assert.ok(Math.abs(drain.stepPercent - 5) < 1e-9);
  });

  test('one step or none is rough; charging and unknown levels are left out', () => {
    const rough = batteryDrain([
      { t: 0, level: 0.8, charging: false },
      { t: 1800, level: 0.75, charging: false },
      { t: 2000, level: 0.9, charging: true },
      { t: 2100, level: -1, charging: false },
    ]);
    assert.equal(rough.precise, false);
    assert.ok(Math.abs(rough.percentPerHour - 10) < 1e-9);
    assert.ok(Number.isNaN(batteryDrain([]).percentPerHour));
  });

  test('storage per minute of video', () => {
    assert.equal(megabytesPerMinute(120_000_000, 60), 120);
    assert.ok(Number.isNaN(megabytesPerMinute(1, 0)));
  });

  test('the clock check flags ages that are negative or over a second', () => {
    assert.equal(clockLooksRight({ ageP50: 24 }), true);
    assert.equal(clockLooksRight({ ageP50: -3 }), false);
    assert.equal(clockLooksRight({ ageP50: 5000 }), false);
    assert.equal(clockLooksRight(undefined), undefined);
  });

  test('a run summary combines the seconds', () => {
    const samples: SpikeSample[] = [0, 1, 2, 3].map((t) => {
      const w = newCameraWindow(t * 1000);
      for (let i = 0; i < 30; i++) {
        const f = t * 1000 + i * 33;
        recordFrame(w, { ok: true, poseFound: true, frameMs: f, entryMs: f + 4, resultMs: f + 30 + t, inferMs: 20 + t });
      }
      const drops = emptyDrops();
      drops.outOfBuffers = t === 3 ? 2 : 0;
      return {
        t,
        step: 'Smoke test',
        cam: closeCameraWindow(w, (t + 1) * 1000),
        ui: { atMs: 0, refreshHz: 60, overlayFps: 30, lagP50: 8, lagP95: 12 },
        drops,
        perf: { hostMs: t * 1000, thermalState: t < 2 ? 0 : 1, lowPowerMode: false, cpuSeconds: t * 0.8, footprintMB: 300 + t, availableMB: 2000, pressureLevel: 'nominal' },
        cpuPercent: t > 0 ? 80 : undefined,
      };
    });
    const s = summarizeRun(samples);
    assert.equal(s.seconds, 3);
    assert.equal(Math.round(s.processedFps.median), 30);
    assert.equal(s.inferMs.p50, 21);
    assert.equal(s.inferMs.p95, 23);
    assert.equal(s.drops.outOfBuffers, 2);
    assert.equal(s.poseFoundShare, 1);
    assert.equal(s.endToEndMs.p50, 31 + 8);
    assert.equal(s.cpuPercent.median, 80);
    assert.equal(s.footprintMB.max, 303);
    assert.deepEqual(s.thermal.seconds, { nominal: 2, fair: 1, serious: 0, critical: 0, unknown: 0 });
  });
});

describe('run summaries with rests, engine changes and steps', () => {
  /** A second with the camera processing frames (or, with `frames: 0`, a camera-off rest). */
  const second = (
    t: number,
    step: string,
    opts: { frames?: number; inferMs?: number; cpu?: number; settling?: boolean; size?: [number, number]; cameraOn?: boolean } = {},
  ): SpikeSample => {
    const frames = opts.frames ?? 30;
    const w = newCameraWindow(t * 1000);
    for (let i = 0; i < frames; i++) {
      const f = t * 1000 + i * 33;
      recordFrame(w, { ok: true, poseFound: true, frameMs: f, entryMs: f + 4, resultMs: f + 30, inferMs: opts.inferMs ?? 20, bufferWidth: opts.size?.[0], bufferHeight: opts.size?.[1] });
    }
    return {
      t,
      step,
      cam: frames > 0 ? closeCameraWindow(w, (t + 1) * 1000) : undefined,
      ui: { atMs: 0, refreshHz: 60, overlayFps: frames > 0 ? 30 : 0, lagP50: 8, lagP95: 12 },
      drops: emptyDrops(),
      cpuPercent: opts.cpu ?? 90,
      settling: opts.settling,
      cameraOn: opts.cameraOn,
    };
  };

  test("camera-off rests don't drag the overlay rate or CPU down; rest CPU is its own figure", () => {
    const samples = [second(0, 'Set 1'), second(1, 'Set 1'), second(2, 'Rest', { frames: 0, cpu: 5 }), second(3, 'Rest', { frames: 0, cpu: 5 }), second(4, 'Rest', { frames: 0, cpu: 5 })];
    const s = summarizeRun(samples);
    assert.equal(s.overlayFps.median, 30);
    assert.equal(s.cpuPercent.median, 90);
    assert.equal(s.restCpuPercent.median, 5);
  });

  test('a pose-off run has no camera numbers, and its CPU is still the run CPU', () => {
    // R4: the camera records, the plugin is off, so no second carries frames.
    const samples = [0, 1, 2, 3].map((t) => second(t, 'Baseline', { frames: 0, cpu: 35, cameraOn: true }));
    const s = summarizeRun(samples);
    assert.equal(s.cpuPercent.median, 35);
    assert.ok(Number.isNaN(s.restCpuPercent.median));
    assert.ok(Number.isNaN(s.processedFps.median));
  });

  test("a camera second that arrives late, in a rest, isn't the rest's frame rate or CPU", () => {
    const samples = [
      second(0, 'Set 1', { cameraOn: true }),
      second(1, 'Set 1', { cameraOn: true }),
      // The camera's last window closes after the set ended: it began before the rest did.
      second(2, 'Rest', { cameraOn: false, settling: true, cpu: 80 }),
      second(3, 'Rest', { frames: 0, cameraOn: false, settling: false, cpu: 6 }),
      second(4, 'Rest', { frames: 0, cameraOn: false, settling: false, cpu: 4 }),
    ];
    const s = summarizeRun(samples);
    assert.equal(s.cpuPercent.median, 90);
    assert.equal(s.restCpuPercent.median, 4);
    const rest = summarizeSteps(samples)[1];
    assert.equal(rest.step, 'Rest');
    assert.ok(Number.isNaN(rest.summary.processedFps.median));
  });

  test('a camera-on second with no camera numbers still counts as working CPU', () => {
    // Camera windows run a little over a second, so now and then a tick has none waiting.
    const samples = [second(0, 'Soak', { cameraOn: true, cpu: 90 }), second(1, 'Soak', { frames: 0, cameraOn: true, cpu: 92 }), second(2, 'Soak', { cameraOn: true, cpu: 94 })];
    const s = summarizeRun(samples);
    assert.equal(s.cpuPercent.median, 92);
    assert.ok(Number.isNaN(s.restCpuPercent.median));
  });

  test('which seconds are settling', () => {
    // A camera second: its window began before the step did.
    assert.equal(isSettling({ atMs: 10_500, seconds: 1 }, 10_600, 10_000), true);
    assert.equal(isSettling({ atMs: 11_100, seconds: 1 }, 11_200, 10_000), false);
    // No camera second: only when the load ended within the last half second.
    assert.equal(isSettling(undefined, 10_100, 10_000), true);
    assert.equal(isSettling(undefined, 11_000, 10_000), false);
    // Nothing has loaded or started yet.
    assert.equal(isSettling(undefined, 50_000, 0), false);
  });

  test('a second that straddles an engine change is left out', () => {
    const s = summarizeRun([second(0, 'A', { inferMs: 20 }), second(1, 'A', { inferMs: 400, settling: true }), second(2, 'A', { inferMs: 22 })]);
    assert.equal(s.inferMs.max, 22);
  });

  test("the analysis frames' size is recorded, the most common one wins", () => {
    const s = summarizeRun([second(0, 'A', { size: [1920, 1080] }), second(1, 'A', { size: [1920, 1080] }), second(2, 'A', { size: [1280, 720] })]);
    assert.equal(s.frameSize, '1920x1080');
    assert.equal(second(0, 'A', { size: [1920, 1080] }).cam?.bufferWidth, 1920);
  });

  test('one summary per step, in order', () => {
    const steps = summarizeSteps([second(0, 'Lite', { inferMs: 10 }), second(1, 'Lite', { inferMs: 10 }), second(2, 'Full', { inferMs: 30 }), second(3, 'Full', { inferMs: 30 })]);
    assert.deepEqual(steps.map((s) => s.step), ['Lite', 'Full']);
    assert.deepEqual(steps.map((s) => s.startsAt), [0, 2]);
    assert.equal(steps[0].summary.inferMs.p50, 10);
    assert.equal(steps[1].summary.inferMs.p50, 30);
  });
});

describe('joint angles over time', () => {
  const reading = (knee: number | undefined, patch: Partial<AngleReading> = {}): AngleReading => ({ side: 'left', knee, hip: knee === undefined ? undefined : knee - 10, heelSeen: true, toeSeen: false, ...patch });

  test("a second's readings: each angle's range, the side most faced, and how often the foot was seen", () => {
    const w = newAngleWindow();
    for (const knee of [175, 120, 84, 90, 150]) recordAngles(w, reading(knee, { toeSeen: knee > 100 }));
    const second = closeAngleWindow(w)!;
    assert.equal(second.readings, 5);
    assert.equal(second.side, 'left');
    assert.equal(second.otherSide, 0);
    assert.deepEqual(second.knee, { min: 84, max: 175 });
    assert.deepEqual(second.hip, { min: 74, max: 165 });
    assert.equal(second.ankle, undefined, 'never seen, so left out');
    assert.equal(second.heelSeen, 1);
    assert.equal(second.toeSeen, 3 / 5);
  });

  test("a reading or two of the far leg is left out, so a range is one leg's", () => {
    // A split squat, left side to the camera: two readings take the rear (right) leg.
    const w = newAngleWindow();
    for (let i = 0; i < 8; i++) recordAngles(w, reading(165, { hip: 120 }));
    recordAngles(w, reading(92, { side: 'right', hip: 178, heelSeen: false }));
    recordAngles(w, reading(92, { side: 'right', hip: 178, heelSeen: false }));
    const second = closeAngleWindow(w)!;
    assert.equal(second.side, 'left');
    assert.equal(second.readings, 8);
    assert.equal(second.otherSide, 2);
    assert.deepEqual(second.knee, { min: 165, max: 165 }, 'not the rear knee’s 92°');
    assert.deepEqual(second.hip, { min: 120, max: 120 });
    assert.equal(second.heelSeen, 1);
  });

  test('on a tie, the side is the latest reading’s', () => {
    assert.equal(mainSide([reading(170), reading(160, { side: 'right' })]), 'right');
    assert.equal(mainSide([reading(160, { side: 'right' }), reading(170)]), 'left');
    assert.equal(mainSide([]), undefined);
  });

  test('a second with no pose has no angles', () => {
    assert.equal(closeAngleWindow(newAngleWindow()), undefined);
  });

  test("the big readout's last few seconds: the low and high of an angle, for the side it names", () => {
    const readings = [reading(170), reading(95), reading(undefined), reading(60, { side: 'right' }), reading(168)];
    assert.deepEqual(recentRange(readings, 'knee', 'left'), { min: 95, max: 170 }, 'the right leg’s 60° is not the left knee’s');
    assert.deepEqual(recentRange(readings, 'knee', 'right'), { min: 60, max: 60 });
    assert.equal(recentRange(readings, 'ankle', 'left'), undefined);
    assert.equal(recentRange([], 'knee', 'left'), undefined);
  });

  test("a run's angles: the side faced most, its widest range, and its foot seen share weighted by readings", () => {
    const summary = summarizeAngles([
      { readings: 10, side: 'left', otherSide: 0, knee: { min: 150, max: 176 }, heelSeen: 1, toeSeen: 0.5 },
      { readings: 5, side: 'left', otherSide: 0, knee: { min: 82, max: 140 }, ankle: { min: 95, max: 120 }, heelSeen: 0.2, toeSeen: 0.2 },
      { readings: 5, side: 'right', otherSide: 0, knee: { min: 40, max: 170 }, heelSeen: 0, toeSeen: 0 },
    ]);
    assert.equal(summary.seconds, 2);
    assert.equal(summary.side, 'left');
    assert.equal(summary.otherSideSeconds, 1);
    assert.deepEqual(summary.knee, { min: 82, max: 176 }, 'the right-side second’s 40° is left out');
    assert.deepEqual(summary.ankle, { min: 95, max: 120 });
    assert.equal(summary.hip, undefined);
    assert.equal(summary.heelSeenShare, (10 + 1) / 15);
    assert.equal(summary.toeSeenShare, (5 + 1) / 15);
    const none = summarizeAngles([]);
    assert.equal(none.side, null);
    assert.ok(Number.isNaN(none.heelSeenShare));
  });

  test("a run summary's angles leave out rests and settling seconds", () => {
    const base = { step: 'Set', drops: emptyDrops() };
    const angles = (min: number) => ({ readings: 10, side: 'left' as const, otherSide: 0, knee: { min, max: 175 }, heelSeen: 1, toeSeen: 1 });
    const s = summarizeRun([
      { ...base, t: 0, cameraOn: true, settling: true, angles: angles(20) },
      { ...base, t: 1, cameraOn: true, settling: false, angles: angles(85) },
      { ...base, t: 2, cameraOn: false, settling: false, angles: angles(30) },
    ]);
    assert.deepEqual(s.angles.knee, { min: 85, max: 175 });
    assert.equal(s.angles.seconds, 1);
  });

  test('the report keeps the angles, and its JSON has no NaN', () => {
    const report = buildReport({
      createdAt: new Date(2026, 11, 1, 22, 33),
      presetId: 'R0',
      presetTitle: 'Smoke test',
      appVersion: '1.0.0',
      device: { modelId: 'iPhone16,2', modelName: 'iPhone 15 Pro Max', osVersion: '27.2.1', formSupported: true },
      conditions: {},
      config: DEFAULT_CONFIG,
      screen: { orientationMode: 'frame', points: 'auto (buffer)', swapQuarterTurns: false, flipMirror: false, fit: 'cover' },
      events: [],
      recordings: [],
      samples: [{ t: 1, step: 'Smoke test', drops: emptyDrops(), cameraOn: true, settling: false, angles: { readings: 10, side: 'left', otherSide: 0, knee: { min: 84, max: 176 }, heelSeen: 1, toeSeen: 0 } }],
      completed: true,
    });
    assert.deepEqual(report.summary.angles.knee, { min: 84, max: 176 });
    assert.equal(report.samples[0].angles?.knee?.min, 84);
    assert.deepEqual(JSON.parse(JSON.stringify(report)), report);
  });
});

describe('timed runs', () => {
  test('five runs, R0 to R4, with the planned lengths', () => {
    assert.deepEqual(RUN_PRESETS.map((p) => p.id), ['R0', 'R1', 'R2', 'R3', 'R4']);
    assert.deepEqual(RUN_PRESETS.map((p) => totalSeconds(p)), [60, 720, 1800, 1680, 1800]);
    for (const p of RUN_PRESETS) for (const s of p.steps) assert.ok(s.seconds > 0, `${p.id} ${s.label}`);
  });

  test('the real session alternates one-minute sets with camera-off rests', () => {
    const r3 = presetById('R3');
    assert.equal(r3.steps.filter((s) => s.cameraOn).length, 10);
    assert.equal(r3.steps.filter((s) => !s.cameraOn).length, 9);
    assert.ok(r3.steps.every((s, i) => s.cameraOn === (i % 2 === 0)));
  });

  test('finding the step at a time', () => {
    const r1 = presetById('R1');
    assert.equal(stepAt(r1, 0)?.index, 0);
    assert.equal(stepAt(r1, 119.9)?.index, 0);
    assert.equal(stepAt(r1, 120)?.index, 1);
    assert.equal(stepAt(r1, 719)?.index, 5);
    assert.equal(stepAt(r1, 720), undefined);
    assert.equal(stepAt(r1, -1), undefined);
  });

  test("a step's settings sit on top of the run's", () => {
    const r4 = presetById('R4');
    const config = configForStep({ ...DEFAULT_CONFIG, model: 'full' }, r4.steps[0]);
    assert.equal(config.pose, false);
    assert.equal(config.overlay, false);
    assert.equal(config.model, 'full');
  });

  test('durations and labels', () => {
    assert.equal(formatDuration(1680), '28:00');
    assert.equal(formatDuration(59.9), '0:59');
    assert.equal(formatDuration(3725), '1:02:05');
    assert.equal(describeConfig(DEFAULT_CONFIG), 'MediaPipe lite GPU, back 30 fps, recording H.264, format-size frames, overlay');
    assert.match(describeConfig({ ...DEFAULT_CONFIG, pose: false }), /^pose off/);
    assert.match(describeConfig({ ...DEFAULT_CONFIG, engine: 'vision' }), /^Apple Vision/);
  });
});

describe('export', () => {
  const input = {
    createdAt: new Date(2026, 10, 9, 14, 5),
    presetId: 'R2' as const,
    presetTitle: 'Soak',
    appVersion: '1.0.0',
    device: { modelId: 'iPhone15,2', modelName: 'iPhone 14 Pro', osVersion: '26.6', formSupported: true },
    conditions: { roomC: 22, inCase: true },
    config: DEFAULT_CONFIG,
    screen: { orientationMode: 'frame', points: 'auto (buffer)', swapQuarterTurns: false, flipMirror: false, fit: 'cover' },
    events: [{ t: 0, kind: 'start' as const, detail: 'Soak' }],
    recordings: [
      { t: 60, seconds: 60, bytes: 100_000_000, codec: 'h264' },
      { t: 120, seconds: 60, bytes: 110_000_000, codec: 'h264' },
    ],
    samples: [],
    completed: true,
  };

  test('a versioned JSON file with the summary and storage', () => {
    const report = buildReport(input);
    assert.equal(report.schema, REPORT_SCHEMA);
    assert.equal(report.preset.id, 'R2');
    assert.equal(report.storage.recordings, 2);
    assert.equal(report.storage.megabytes, 210);
    assert.equal(report.storage.megabytesPerMinute, 105);
    assert.deepEqual(JSON.parse(JSON.stringify(report)), report);
  });

  test('numbers that are missing become null, since JSON has no NaN', () => {
    const report = buildReport(input);
    assert.equal(report.summary.processedFps.median, null);
  });

  test('the engine that really ran is in the file', () => {
    assert.equal(buildReport(input).engine, null);
    const report = buildReport({ ...input, engine: { asked: 'mediapipe lite gpu', ok: true, delegateActive: 'cpu', loadMs: 412 } });
    assert.equal(report.config.delegate, 'gpu');
    assert.equal(report.engine?.delegateActive, 'cpu');
    assert.equal(report.engine?.asked, 'mediapipe lite gpu', 'which engine it was, since a run can change engines');
  });

  test('raw points: landmarks rounded for the file, kept by R0 only, and the frame geometry noted', () => {
    assert.deepEqual(roundLandmarks([0.123456, 0.987654, -0.123456, 0.98765, 0.12345, NaN]), [0.1235, 0.9877, -0.123, 0.99, 0.12, 0]);
    assert.deepEqual([...RAW_POINT_PRESETS], ['R0']);
    const point = { ms: 1234, seq: 7, orientation: 'left', mirrored: false, width: 1920, height: 1080, landmarks: roundLandmarks(Array.from({ length: 165 }, (_, i) => i / 165)) };
    const report = buildReport({ ...input, frame: { orientation: 'left', mirrored: false, width: 1920, height: 1080 }, points: [point] });
    assert.deepEqual(report.frame, { orientation: 'left', mirrored: false, width: 1920, height: 1080 });
    assert.equal(report.points?.length, 1);
    assert.equal(report.points?.[0].landmarks.length, 165);
    const without = buildReport(input);
    assert.equal(without.frame, null);
    assert.equal('points' in without, false, 'a run without raw points has no points key');
  });

  test('a run iOS cut short is kept under its own name, and still listed', () => {
    const kept = cutShortFileName(new Date(2026, 10, 19, 14, 5));
    assert.equal(kept, 'g42-cutshort-2026-11-19-1405.json');
    assert.ok(isCutShort(kept) && isCutShort(AUTOSAVE_NAME) && !isCutShort('g42-R2-2026-11-19-1405.json'));
    assert.deepEqual(savedReportNames(['g42-R0-2026-11-20-0900.json', kept]), ['g42-R0-2026-11-20-0900.json', kept]);
  });

  test('saved report files: only ours, newest first, a leftover autosave on top', () => {
    const names = ['g42-R0-2026-11-18-0900.json', 'g42-R2-2026-11-19-1405.json', 'notes.txt', AUTOSAVE_NAME, 'g42-R1-2026-11-18-2010.json', 'SQLite'];
    assert.deepEqual(savedReportNames(names), [AUTOSAVE_NAME, 'g42-R2-2026-11-19-1405.json', 'g42-R1-2026-11-18-2010.json', 'g42-R0-2026-11-18-0900.json']);
    assert.deepEqual(savedReportNames([]), []);
  });

  test("the file name uses the phone's local time", () => {
    assert.equal(reportFileName(new Date(2026, 10, 9, 14, 5), 'R2'), 'g42-R2-2026-11-09-1405.json');
    assert.equal(reportFileName(new Date(2026, 0, 2, 3, 4), 'manual'), 'g42-manual-2026-01-02-0304.json');
  });
});
