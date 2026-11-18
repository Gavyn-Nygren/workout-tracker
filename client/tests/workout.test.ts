import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { effectiveLoadKg } from '../src/data/calculations';
import { builtinExercises } from '../src/data/content';
import { derivePersonalRecords, deriveRecordBests, livePRSetIds, newRecords, sessionsBefore } from '../src/data/records';
import { asBeforeReopen } from '../src/data/reopen';
import type { LoggedSet, PersonalRecord, WorkoutSession } from '../src/data/types';
import { sessionForFinish, sessionForReopen } from '../src/features/workout/buildSession';
import { bodyweightForSet, copyOfPrevious, lastEntryFor, recordsAddedByReopen } from '../src/features/workout/history';
import { continueAs, discardPlan, sessionToResume } from '../src/features/workout/persistence';
import { completionOf, countSets, finishPrompt, unfilledDoneSet, workoutReducer, type ActiveWorkout } from '../src/features/workout/workoutReducer';

const exercisesById = new Map(builtinExercises.map((e) => [e.id, e]));
const SQUAT = 'ex_back_squat';
const BENCH = 'ex_bench_press';
const PULL_UP = 'ex_pull_up';
const ASSISTED_PULL_UP = 'ex_assisted_pull_up';
const TODAY = '2026-10-22';

let nextId = 0;
const set = (patch: Partial<LoggedSet> = {}): LoggedSet => ({ id: `set${nextId++}`, kind: 'normal', modifiers: [], ...patch });
/** A set done on `day`, `minute` minutes into the hour, so sets within a workout keep their order. */
const lifted = (day: string, loadKg: number, reps: number, minute = 0, patch: Partial<LoggedSet> = {}) =>
  set({ loadKg, reps, completedAt: `${day}T10:${String(minute).padStart(2, '0')}:00.000Z`, ...patch });

/** A workout with one single-exercise block per entry; entry ids are e0, e1, … */
const workoutOn = (day: string, entries: [exerciseId: string, sets: LoggedSet[]][], status: WorkoutSession['status'] = 'completed'): WorkoutSession => ({
  id: `sess_${day}_${nextId++}`,
  name: day,
  status,
  completion: status === 'completed' ? 'full' : undefined,
  completedDate: status === 'completed' ? day : undefined,
  completedAt: status === 'completed' ? `${day}T11:00:00.000Z` : undefined,
  startedAt: `${day}T10:00:00.000Z`,
  blocks: entries.map(([exerciseId, sets], i) => ({ id: `b${i}`, type: 'single', exercises: [{ id: `e${i}`, exerciseId, skipped: false, sets }] })),
  createdAt: `${day}T10:00:00.000Z`,
  updatedAt: `${day}T11:00:00.000Z`,
});

const open = (session: WorkoutSession, mode: ActiveWorkout['mode'] = 'new'): ActiveWorkout => ({ mode, session });
const setsOf = (workout: ActiveWorkout | null, entry = 0) => workout!.session.blocks[entry].exercises[0].sets;
const edit = (workout: ActiveWorkout | null, setId: string, patch: Partial<LoggedSet>, entryId = 'e0') => workoutReducer(workout, { type: 'updateSet', entryId, setId, patch });

/** The live PR badges, measured the way the app does: against the finished workouts before this one. */
const badges = (sessions: WorkoutSession[], workout: ActiveWorkout | null) =>
  livePRSetIds(workout!.session, deriveRecordBests(sessionsBefore(sessions, workout!.session, workout!.mode), exercisesById), exercisesById);

describe('editing the live workout', () => {
  test('an assisted exercise is added with assisted sets; any other with normal sets', () => {
    const empty = open(workoutOn(TODAY, [], 'in_progress'));
    const assisted = workoutReducer(empty, { type: 'addExercise', exerciseId: ASSISTED_PULL_UP, isAssisted: true });
    assert.deepEqual(setsOf(assisted).map((s) => s.kind), ['assisted', 'assisted', 'assisted']);
    const plain = workoutReducer(empty, { type: 'addExercise', exerciseId: SQUAT });
    assert.deepEqual(setsOf(plain).map((s) => s.kind), ['normal', 'normal', 'normal']);
  });

  test('a swap switches normal and assisted sets to suit the new exercise, both ways, and clears what was logged', () => {
    const logged = set({ id: 'top', reps: 8, addedLoadKg: 10, bodyweightSnapshotKg: 80, effectiveLoadOverrideKg: 85, recordingId: 'rec1', completedAt: `${TODAY}T10:00:00.000Z` });
    const pullUps = open(workoutOn(TODAY, [[PULL_UP, [set({ kind: 'warmup', reps: 5 }), logged, set({ kind: 'drop', addedLoadKg: 5, reps: 6 }), set({ kind: 'timed_hold', durationSec: 30 })]]], 'in_progress'));

    const toAssisted = workoutReducer(pullUps, { type: 'swapExercise', entryId: 'e0', exerciseId: ASSISTED_PULL_UP, isAssisted: true });
    assert.deepEqual(setsOf(toAssisted).map((s) => s.kind), ['warmup', 'assisted', 'drop', 'timed_hold']);
    const swapped = setsOf(toAssisted)[1];
    for (const field of ['completedAt', 'loadKg', 'addedLoadKg', 'assistanceKg', 'effectiveLoadOverrideKg', 'bodyweightSnapshotKg', 'recordingId'] as const) {
      assert.equal(swapped[field], undefined, field);
    }
    assert.equal(swapped.reps, 8, 'reps are kept');

    const withAssistance = edit(toAssisted, 'top', { assistanceKg: 20 });
    const back = workoutReducer(withAssistance, { type: 'swapExercise', entryId: 'e0', exerciseId: PULL_UP, isAssisted: false });
    assert.deepEqual(setsOf(back).map((s) => s.kind), ['warmup', 'normal', 'drop', 'timed_hold']);
    assert.equal(setsOf(back)[1].assistanceKg, undefined);
  });

  test('switching a set to assisted drops its added weight; switching back drops its assistance', () => {
    const pullUps = open(workoutOn(TODAY, [[PULL_UP, [set({ id: 'x', addedLoadKg: 10, reps: 8 })]]], 'in_progress'));
    const assisted = edit(pullUps, 'x', { kind: 'assisted' });
    assert.equal(setsOf(assisted)[0].addedLoadKg, undefined);
    const withAssistance = edit(assisted, 'x', { assistanceKg: 20 });
    assert.equal(setsOf(withAssistance)[0].assistanceKg, 20);
    const normal = edit(withAssistance, 'x', { kind: 'normal' });
    assert.equal(setsOf(normal)[0].kind, 'normal');
    assert.equal(setsOf(normal)[0].assistanceKg, undefined);
    // Other kind changes keep the weight.
    assert.equal(setsOf(edit(pullUps, 'x', { kind: 'drop' }))[0].addedLoadKg, 10);
  });

  test('re-checking a set in a reopened workout keeps the bodyweight it was logged with', () => {
    const old = open(sessionForReopen(workoutOn('2026-10-01', [[PULL_UP, [set({ id: 'x', reps: 8, bodyweightSnapshotKg: 80, completedAt: '2026-10-01T10:00:00.000Z' })]]])), 'reopen');
    const unchecked = workoutReducer(old, { type: 'uncompleteSet', entryId: 'e0', setId: 'x' });
    const rechecked = workoutReducer(unchecked, { type: 'completeSet', entryId: 'e0', setId: 'x', completedAt: `${TODAY}T10:00:00.000Z`, bodyweightKg: 85 });
    assert.equal(setsOf(rechecked)[0].bodyweightSnapshotKg, 80);
    // A set with no snapshot yet takes today's.
    const fresh = open(workoutOn(TODAY, [[PULL_UP, [set({ id: 'y', reps: 8 })]]], 'in_progress'));
    assert.equal(setsOf(workoutReducer(fresh, { type: 'completeSet', entryId: 'e0', setId: 'y', completedAt: 'now', bodyweightKg: 85 }))[0].bodyweightSnapshotKg, 85);
  });
});

describe('live PR badge (spec 2.6)', () => {
  const history = [workoutOn('2026-10-01', [[SQUAT, [lifted('2026-10-01', 100, 5)]]]), workoutOn('2026-10-08', [[SQUAT, [lifted('2026-10-08', 110, 5)]]])];
  const today = () => {
    const heavy = lifted(TODAY, 120, 5, 1);
    const next = lifted(TODAY, 115, 5, 2);
    return { heavy, next, workout: open(workoutOn(TODAY, [[SQUAT, [heavy, next]]], 'in_progress')) };
  };

  test('only a set that beats every set before it gets the badge', () => {
    const { heavy, workout } = today();
    // 115 beats last week's 110, but not the 120 done earlier today.
    assert.deepEqual([...badges([...history, workout.session], workout)], [heavy.id]);
  });

  test('an exercise’s first-ever workout shows no badge', () => {
    const bench = open(workoutOn(TODAY, [[BENCH, [lifted(TODAY, 100, 5, 1), lifted(TODAY, 110, 5, 2)]]], 'in_progress'));
    assert.equal(badges([...history, bench.session], bench).size, 0);
    assert.equal(badges([bench.session], bench).size, 0);
  });

  test('editing a badged set to a warm-up or a lower weight takes its badge away', () => {
    const { heavy, next, workout } = today();
    const all = (w: ActiveWorkout | null) => [...history, w!.session];
    for (const patch of [{ kind: 'warmup' as const }, { loadKg: 105 }]) {
      const edited = edit(workout, heavy.id, patch);
      const flagged = badges(all(edited), edited);
      assert.ok(!flagged.has(heavy.id), JSON.stringify(patch));
      // With the 120 gone, 115 is now the heaviest since last week.
      assert.ok(flagged.has(next.id), JSON.stringify(patch));
    }
    const unchecked = workoutReducer(workout, { type: 'uncompleteSet', entryId: 'e0', setId: heavy.id });
    assert.ok(!badges(all(unchecked), unchecked).has(heavy.id));
  });

  test('sets done before an exercise is skipped keep their badge', () => {
    const { heavy, workout } = today();
    const skipped = workoutReducer(workout, { type: 'toggleSkip', entryId: 'e0' });
    assert.ok(badges([...history, skipped!.session], skipped).has(heavy.id));
  });

  test('a history of only sets over 12 reps gives no e1RM to beat, so no false badge', () => {
    const highReps = [workoutOn('2026-10-01', [[SQUAT, [lifted('2026-10-01', 60, 15)]]])];
    const workout = open(workoutOn(TODAY, [[SQUAT, [lifted(TODAY, 60, 10, 1)]]], 'in_progress'));
    assert.equal(badges([...highReps, workout.session], workout).size, 0);
  });

  test('a reopened workout is measured only against workouts finished before it', () => {
    const first = workoutOn('2026-10-01', [[SQUAT, [lifted('2026-10-01', 100, 5)]]]);
    const middle = workoutOn('2026-10-08', [[SQUAT, [lifted('2026-10-08', 105, 5, 0, { id: 'mid' })]]]);
    const later = workoutOn('2026-10-15', [[SQUAT, [lifted('2026-10-15', 130, 5)]]]);
    const all = [first, middle, later];
    const edited = edit(open(sessionForReopen(middle), 'reopen'), 'mid', { loadKg: 120 });

    assert.deepEqual(sessionsBefore(all, edited!.session, 'reopen').map((s) => s.id), [first.id]);
    assert.ok(badges(all, edited).has('mid'));
    // Measured against every other workout, the later 130 would hide it.
    assert.ok(!badges(all, { ...edited!, mode: 'new' }).has('mid'));
  });
});

describe('finishing a reopened workout (G3.6)', () => {
  const summary = (records: PersonalRecord[]) => records.map((r) => [r.type, Math.round(r.value * 100) / 100]);
  const finish = (workout: ActiveWorkout | null): WorkoutSession => ({ ...workout!.session, status: 'completed' });

  test('finishing without changes adds no records', () => {
    const first = workoutOn('2026-10-01', [[SQUAT, [lifted('2026-10-01', 100, 5)]]]);
    const original = workoutOn('2026-10-08', [[SQUAT, [lifted('2026-10-08', 110, 5)]]]);
    const unchanged = finish(open(sessionForReopen(original), 'reopen'));
    assert.ok(derivePersonalRecords([first, original], exercisesById).length > 0, 'the workout already holds records');
    assert.deepEqual(newRecords(derivePersonalRecords([first, original], exercisesById), derivePersonalRecords([first, unchanged], exercisesById)), []);
    assert.deepEqual(recordsAddedByReopen([first, original], original, unchanged, exercisesById), []);
  });

  test('a heavier edit adds only the record it changed', () => {
    const first = workoutOn('2026-10-01', [[SQUAT, [lifted('2026-10-01', 100, 5)]]]);
    const original = workoutOn('2026-10-08', [[SQUAT, [lifted('2026-10-08', 110, 5), lifted('2026-10-08', 90, 20, 1, { id: 'light' })]]]);
    // 90 × 20 → 120 × 15: the same volume and no e1RM (over 12 reps), but a heavier weight.
    const edited = finish(edit(open(sessionForReopen(original), 'reopen'), 'light', { loadKg: 120, reps: 15 }));
    const added = newRecords(derivePersonalRecords([first, original], exercisesById), derivePersonalRecords([first, edited], exercisesById));
    assert.deepEqual(summary(added), [['heaviest_weight', 120]]);
    assert.deepEqual(summary(recordsAddedByReopen([first, original], original, edited, exercisesById)), [['heaviest_weight', 120]]);
  });

  test('lowering a record, or handing one to a later workout, is nothing to celebrate', () => {
    const first = workoutOn('2026-10-01', [[SQUAT, [lifted('2026-10-01', 100, 5)]]]);
    const middle = workoutOn('2026-10-08', [[SQUAT, [lifted('2026-10-08', 120, 5, 0, { id: 'top' })]]]);
    const later = workoutOn('2026-10-15', [[SQUAT, [lifted('2026-10-15', 110, 5)]]]);
    const lowered = finish(edit(open(sessionForReopen(middle), 'reopen'), 'top', { loadKg: 105 }));
    const after = derivePersonalRecords([first, lowered, later], exercisesById);
    // 105 still beats 100, and the later 110 now beats 105, but both only follow from the correction.
    assert.ok(after.some((r) => r.sessionId === middle.id));
    assert.ok(after.some((r) => r.sessionId === later.id));
    assert.deepEqual(recordsAddedByReopen([first, middle, later], middle, lowered, exercisesById), []);
  });
});

describe('the copy a reopened workout keeps (spec 2.10)', () => {
  test('it reads as it was until Finish, which saves the edits and drops the copy', () => {
    const finished = workoutOn('2026-10-08', [[SQUAT, [lifted('2026-10-08', 100, 5, 0, { id: 'top' })]]]);
    const reopened = sessionForReopen(finished);
    assert.deepEqual(reopened.beforeReopen, finished);
    const edited = edit(open(reopened, 'reopen'), 'top', { loadKg: 200 })!.session;
    assert.deepEqual(asBeforeReopen(edited), finished);

    const saved = sessionForFinish(edited, true, new Date(`${TODAY}T18:00:00.000Z`));
    assert.equal('beforeReopen' in saved, false);
    assert.deepEqual([saved.status, saved.completion, saved.completedAt, saved.completedDate], ['completed', 'full', finished.completedAt, '2026-10-08']);
    assert.equal(saved.blocks[0].exercises[0].sets[0].loadKg, 200);
  });

  test('the copy is never nested, even from a session that still has one', () => {
    const finished = workoutOn('2026-10-08', [[SQUAT, [lifted('2026-10-08', 100, 5)]]]);
    const stale = { ...finished, beforeReopen: { ...finished, name: 'Old name' } };
    assert.deepEqual(sessionForReopen(stale).beforeReopen, finished);
  });

  test('a new workout finishes now', () => {
    const now = new Date(`${TODAY}T18:00:00.000Z`);
    const saved = sessionForFinish(workoutOn(TODAY, [[SQUAT, [lifted(TODAY, 100, 5), set({ loadKg: 100, reps: 5 })]]], 'in_progress'), false, now);
    assert.deepEqual([saved.status, saved.completion, saved.completedAt], ['completed', 'partial', now.toISOString()]);
  });
});

describe('resuming without the phone’s note', () => {
  test('a reopened workout resumes as a reopen; its restore point keeps the date, and discarding restores it', () => {
    // Finished with one set never logged, so partial.
    const finished: WorkoutSession = { ...workoutOn('2026-10-08', [[SQUAT, [lifted('2026-10-08', 100, 5), set({ loadKg: 100, reps: 5 })]]]), completion: 'partial' };
    const reopened = { ...sessionForReopen(finished), startedAt: `${TODAY}T09:00:00.000Z` };
    const found = sessionToResume(null, [reopened]);
    assert.equal(found?.session.id, finished.id);
    assert.equal(found?.meta.mode, 'reopen');
    assert.equal(found?.session.completedAt, finished.completedAt, 'Finish keeps the original day');
    const restorePoint = found!.meta.original!;
    assert.equal(restorePoint.status, 'completed');
    assert.equal(restorePoint.completedAt, finished.completedAt);
    assert.equal(restorePoint.completedDate, '2026-10-08');
    assert.equal(restorePoint.completion, 'partial', 'one set was never logged');
    assert.deepEqual(restorePoint, finished, 'as it was before the reopen, without the copy');
    assert.deepEqual(discardPlan(found!.meta, reopened.id), { kind: 'restore', session: restorePoint });
  });

  test('a new workout resumes as new, and discarding it deletes it', () => {
    const fresh = workoutOn(TODAY, [[SQUAT, [lifted(TODAY, 100, 5)]]], 'in_progress');
    const found = sessionToResume(null, [fresh]);
    assert.equal(found?.meta.mode, 'new');
    assert.equal(found?.meta.original, undefined);
    assert.deepEqual(discardPlan(found!.meta, fresh.id), { kind: 'delete', sessionId: fresh.id });
  });
});

describe('an exercise skipped partway (G3.6 review)', () => {
  const partway = () => {
    const w = workoutOn(TODAY, [[SQUAT, [lifted(TODAY, 100, 5, 1), lifted(TODAY, 100, 5, 2), set({ loadKg: 100, reps: 5 })]], [BENCH, [set({ loadKg: 60, reps: 8 })]]], 'in_progress');
    w.blocks[0].exercises[0].skipped = true;
    return w;
  };

  test('its done sets count toward progress, so Finish can save the workout', () => {
    assert.deepEqual(countSets(partway()), { done: 2, total: 3 });
  });

  test('warm-ups alone don’t make it “last time”', () => {
    const earlier = workoutOn('2026-10-01', [[SQUAT, [lifted('2026-10-01', 90, 5)]]]);
    const warmedUp = workoutOn('2026-10-15', [[SQUAT, [lifted('2026-10-15', 60, 5, 1, { kind: 'warmup' }), set({ loadKg: 100, reps: 5 })]]]);
    warmedUp.blocks[0].exercises[0].skipped = true;
    assert.equal(lastEntryFor(SQUAT, [warmedUp, earlier])?.sets[0].loadKg, 90);
  });

  test('it is the last time for PREVIOUS and pre-fill', () => {
    const earlier = workoutOn('2026-10-01', [[SQUAT, [lifted('2026-10-01', 90, 5)]]]);
    const skipped = { ...partway(), status: 'completed' as const, completedDate: '2026-10-15', completedAt: '2026-10-15T11:00:00.000Z' };
    assert.equal(lastEntryFor(SQUAT, [skipped, earlier])?.sets[0].loadKg, 100);
  });
});

describe('continuing a leftover unfinished workout (G3.6 review)', () => {
  test('one that was reopened continues as a reopen, with itself as the restore point', () => {
    const reopened = { ...workoutOn('2026-10-01', [[SQUAT, [lifted('2026-10-01', 100, 5)]]]), status: 'in_progress' as const };
    const how = continueAs(reopened);
    assert.equal(how.mode, 'reopen');
    assert.equal(how.original?.status, 'completed');
    assert.equal(how.original?.completedAt, reopened.completedAt);
  });

  test('a new one continues as new', () => {
    assert.deepEqual(continueAs(workoutOn(TODAY, [[SQUAT, [set()]]], 'in_progress')), { mode: 'new' });
  });
});

describe('bodyweight saved with a completed set (G3.6 review)', () => {
  const weighIns = [
    { id: 'w1', date: '2026-01-01', weightKg: 80, createdAt: '', updatedAt: '' },
    { id: 'w2', date: '2026-10-20', weightKg: 90, createdAt: '', updatedAt: '' },
  ];
  const old = workoutOn('2026-03-01', [[PULL_UP, [lifted('2026-03-01', 0, 8, 1, { loadKg: undefined })]]]);
  const loggedId = old.blocks[0].exercises[0].sets[0].id;

  test('a new workout uses the latest weigh-in', () => {
    assert.equal(bodyweightForSet(open(workoutOn(TODAY, [[PULL_UP, [set()]]], 'in_progress')), undefined, 'x', weighIns), 90);
  });

  test('in a reopen, a set logged the first time keeps what it had, even none', () => {
    assert.equal(bodyweightForSet(open(sessionForReopen(old), 'reopen'), old, loggedId, weighIns), undefined);
  });

  test('in a reopen, a set swapped to another exercise takes the weigh-in from that day', () => {
    const reopened = workoutReducer(open(sessionForReopen(old), 'reopen'), { type: 'swapExercise', entryId: 'e0', exerciseId: 'ex_chin_up' });
    assert.equal(bodyweightForSet(reopened!, old, loggedId, weighIns), 80);
  });

  test('in a reopen, a set first done now uses the weigh-in from that day or before', () => {
    assert.equal(bodyweightForSet(open(sessionForReopen(old), 'reopen'), old, 'added-now', weighIns), 80);
  });
});

describe('tapping PREVIOUS to copy last time’s set', () => {
  const pullUp = exercisesById.get(PULL_UP);
  const squat = exercisesById.get(SQUAT);
  const done = (patch: Partial<LoggedSet>) => set({ completedAt: '2026-10-15T10:00:00.000Z', ...patch });
  /** Taps PREVIOUS on the workout's only set, then checks it at 80 kg bodyweight. */
  const copied = (exerciseId: string, now: LoggedSet, previous: LoggedSet) => {
    const workout = open(workoutOn(TODAY, [[exerciseId, [now]]], 'in_progress'));
    const patch = copyOfPrevious(now, previous, exercisesById.get(exerciseId));
    assert.ok(patch);
    const checked = workoutReducer(edit(workout, now.id, patch), { type: 'completeSet', entryId: 'e0', setId: now.id, completedAt: `${TODAY}T10:00:00.000Z`, bodyweightKg: 80 });
    return setsOf(checked)[0];
  };

  test('the same kind of set copies its weight and reps and keeps its kind', () => {
    assert.deepEqual(copyOfPrevious(set(), done({ loadKg: 100, reps: 5 }), squat), { loadKg: 100, reps: 5 });
    assert.deepEqual(copyOfPrevious(set(), done({ addedLoadKg: 10, reps: 8 }), pullUp), { addedLoadKg: 10, reps: 8 });
    assert.deepEqual(copyOfPrevious(set({ kind: 'assisted' }), done({ kind: 'assisted', assistanceKg: 20, reps: 6 }), pullUp), { assistanceKg: 20, reps: 6 });
    // A drop set against a normal one logs in the same field, so it stays a drop set.
    assert.deepEqual(copyOfPrevious(set({ kind: 'drop' }), done({ addedLoadKg: 5, reps: 6 }), pullUp), { addedLoadKg: 5, reps: 6 });
  });

  test('an assisted set last time makes a normal set assisted, never added weight', () => {
    const now = copied(PULL_UP, set({ id: 'now' }), done({ kind: 'assisted', assistanceKg: 18, reps: 6 }));
    assert.equal(now.kind, 'assisted');
    assert.equal(now.assistanceKg, 18);
    assert.equal(now.addedLoadKg, undefined);
    assert.equal(now.reps, 6);
    assert.equal(effectiveLoadKg(now, pullUp!), 62, 'bodyweight minus the assistance, not plus');
  });

  test('added weight last time makes an assisted set normal, never assistance', () => {
    const now = copied(PULL_UP, set({ id: 'now', kind: 'assisted', assistanceKg: 20 }), done({ addedLoadKg: 10, reps: 8 }));
    assert.equal(now.kind, 'normal');
    assert.equal(now.addedLoadKg, 10);
    assert.equal(now.assistanceKg, undefined);
    assert.equal(effectiveLoadKg(now, pullUp!), 90);
  });

  test('a weighted exercise has one weight field, so the kind never changes', () => {
    assert.deepEqual(copyOfPrevious(set({ kind: 'assisted' }), done({ loadKg: 60, reps: 8 }), squat), { loadKg: 60, reps: 8 });
  });

  test('a timed hold copies its time from a timed hold', () => {
    assert.deepEqual(copyOfPrevious(set({ kind: 'timed_hold' }), done({ kind: 'timed_hold', durationSec: 45 }), pullUp), { durationSec: 45 });
  });

  test('a timed hold and a set of reps have nothing to copy, either way', () => {
    assert.equal(copyOfPrevious(set({ loadKg: 100, reps: 5 }), done({ kind: 'timed_hold', durationSec: 45 }), squat), null);
    assert.equal(copyOfPrevious(set({ kind: 'timed_hold', durationSec: 30 }), done({ loadKg: 100, reps: 5 }), squat), null);
  });
});

describe('what Finish asks (spec 2.6)', () => {
  const skipping = () => {
    const w = workoutOn(TODAY, [[SQUAT, [lifted(TODAY, 100, 5, 1), lifted(TODAY, 100, 5, 2)]], [BENCH, [set({ loadKg: 60, reps: 8 }), set({ loadKg: 60, reps: 8 })]]], 'in_progress');
    w.blocks[1].exercises[0].skipped = true;
    return w;
  };

  test('a skipped exercise makes it partial even when every other set is logged', () => {
    assert.deepEqual(finishPrompt(skipping()), { kind: 'partial', unlogged: 0, skipped: 1 });
    assert.equal(completionOf(skipping()), 'partial');
  });

  test('unlogged sets make it partial', () => {
    const w = workoutOn(TODAY, [[SQUAT, [lifted(TODAY, 100, 5, 1), set({ loadKg: 100, reps: 5 }), set({ loadKg: 100, reps: 5 })]]], 'in_progress');
    assert.deepEqual(finishPrompt(w), { kind: 'partial', unlogged: 2, skipped: 0 });
  });

  test('everything logged is a full workout, and nothing logged can’t be saved', () => {
    assert.deepEqual(finishPrompt(workoutOn(TODAY, [[SQUAT, [lifted(TODAY, 100, 5, 1), lifted(TODAY, 100, 5, 2)]]], 'in_progress')), { kind: 'full', total: 2 });
    assert.deepEqual(finishPrompt(workoutOn(TODAY, [[SQUAT, [set({ loadKg: 100, reps: 5 })]]], 'in_progress')), { kind: 'empty' });
  });
});

describe('tapping PREVIOUS when one set is a drop set and the other assisted', () => {
  const pullUp = exercisesById.get(PULL_UP);
  const done = (patch: Partial<LoggedSet>) => set({ completedAt: '2026-10-15T10:00:00.000Z', ...patch });

  test('a drop set stays a drop set and takes only the reps', () => {
    const drop = set({ kind: 'drop', addedLoadKg: 5 });
    assert.deepEqual(copyOfPrevious(drop, done({ kind: 'assisted', assistanceKg: 20, reps: 6 }), pullUp), { reps: 6 });
  });

  test('an assisted set keeps its kind and its typed assistance when last time was a drop set', () => {
    const assisted = set({ kind: 'assisted', assistanceKg: 20 });
    const patch = copyOfPrevious(assisted, done({ kind: 'drop', reps: 5 }), pullUp);
    assert.deepEqual(patch, { reps: 5 });
    const after = setsOf(edit(open(workoutOn(TODAY, [[PULL_UP, [assisted]]], 'in_progress')), assisted.id, patch!))[0];
    assert.deepEqual([after.kind, after.assistanceKg, after.reps], ['assisted', 20, 5]);
  });

  test('normal and assisted still swap', () => {
    assert.deepEqual(copyOfPrevious(set(), done({ kind: 'assisted', assistanceKg: 20, reps: 6 }), pullUp), { kind: 'assisted', assistanceKg: 20, reps: 6 });
  });
});

describe('a checked set that lost its numbers (spec 2.6)', () => {
  test('a reopened workout’s untouched sets are never asked about, even if the exercise changed since', () => {
    // A reps-only set logged while the exercise counted bodyweight; it no longer does.
    const logged = workoutOn(TODAY, [['custom_dip', [lifted(TODAY, 0, 8, 1, { id: 'old', loadKg: undefined }), lifted(TODAY, 0, 6, 2, { id: 'old2', loadKg: undefined })]]]);
    const reopened = open(sessionForReopen(logged), 'reopen');
    const nowWeighted = new Map([['custom_dip', { isBodyweight: false }]]);
    assert.equal(unfilledDoneSet(reopened.session, nowWeighted), null, 'as logged: Finish goes through');
    // A set edited in this sitting is checked as usual.
    const edited = edit(reopened, 'old2', { reps: 7 });
    assert.deepEqual([unfilledDoneSet(edited!.session, nowWeighted)?.set.id, unfilledDoneSet(edited!.session, nowWeighted)?.missing], ['old2', 'load']);
  });

  const checked = () => open(workoutOn(TODAY, [[SQUAT, [lifted(TODAY, 100, 5, 1, { id: 'a' }), lifted(TODAY, 100, 5, 2, { id: 'b' }), set({ id: 'c' })]], [PULL_UP, [lifted(TODAY, 0, 8, 3, { id: 'p', loadKg: undefined })]]], 'in_progress'));
  const unfilled = (workout: ActiveWorkout | null) => unfilledDoneSet(workout!.session, exercisesById);

  test('sets with what they need, and unchecked empty ones, don’t hold up Finish', () => {
    assert.equal(unfilled(checked()), null);
  });

  test('reps or weight cleared after the check are asked for at Finish', () => {
    const noReps = unfilled(edit(checked(), 'b', { reps: undefined }));
    assert.deepEqual([noReps?.entry.id, noReps?.set.id, noReps?.missing], ['e0', 'b', 'reps']);
    assert.equal(unfilled(edit(checked(), 'a', { loadKg: undefined }))?.missing, 'load');
    // A bodyweight set needs only its reps.
    assert.equal(unfilled(edit(checked(), 'p', { reps: undefined }, 'e1'))?.set.id, 'p');
  });

  test('a checked set changed to a timed hold needs its time', () => {
    assert.equal(unfilled(edit(checked(), 'a', { kind: 'timed_hold' }))?.missing, 'duration');
    assert.equal(unfilled(edit(checked(), 'a', { kind: 'timed_hold', durationSec: 30 })), null);
  });
});

describe('partial reps on a set', () => {
  const withPartials = () => open(workoutOn(TODAY, [[SQUAT, [set({ id: 'x', loadKg: 100, reps: 5, modifiers: ['amrap', 'shortened_partials'], partialReps: 3 })]]], 'in_progress'));

  test('turning the partials modifier off clears the count', () => {
    const off = setsOf(edit(withPartials(), 'x', { modifiers: ['amrap'] }))[0];
    assert.deepEqual(off.modifiers, ['amrap']);
    assert.equal(off.partialReps, undefined);
  });

  test('the count stays while either partials modifier is on, and through other edits', () => {
    assert.equal(setsOf(edit(withPartials(), 'x', { modifiers: ['lengthened_partials'] }))[0].partialReps, 3);
    assert.equal(setsOf(edit(withPartials(), 'x', { reps: 6 }))[0].partialReps, 3);
    assert.equal(setsOf(edit(withPartials(), 'x', { partialReps: 4 }))[0].partialReps, 4);
  });
});

describe('removing an exercise mid-workout', () => {
  const supersetOf = (ids: string[]): ActiveWorkout => {
    const session = workoutOn(TODAY, [[SQUAT, [set()]]], 'in_progress');
    const entries = ids.map((exerciseId, i) => ({ ...session.blocks[0].exercises[0], id: `s${i}`, exerciseId, sets: [set()] }));
    return open({ ...session, blocks: [{ id: 'b0', type: ids.length > 2 ? 'circuit' : 'superset', roundRestSec: 120, transitionRestSec: 15, exercises: entries }] });
  };

  test('a superset left with one exercise becomes a single, without round rests', () => {
    const after = workoutReducer(supersetOf([BENCH, SQUAT]), { type: 'removeExercise', entryId: 's1' });
    const block = after!.session.blocks[0];
    assert.equal(block.type, 'single');
    assert.equal(block.roundRestSec, undefined);
    assert.equal(block.transitionRestSec, undefined);
    assert.deepEqual(block.exercises.map((e) => e.exerciseId), [BENCH]);
  });

  test('a circuit that keeps two exercises stays a group with its rests', () => {
    const after = workoutReducer(supersetOf([BENCH, SQUAT, PULL_UP]), { type: 'removeExercise', entryId: 's0' });
    const block = after!.session.blocks[0];
    assert.equal(block.type, 'circuit');
    assert.equal(block.roundRestSec, 120);
    assert.equal(block.exercises.length, 2);
  });

  test('removing the last exercise of a block removes the block', () => {
    const workout = open(workoutOn(TODAY, [[SQUAT, [set()]], [BENCH, [set()]]], 'in_progress'));
    const after = workoutReducer(workout, { type: 'removeExercise', entryId: workout.session.blocks[0].exercises[0].id });
    assert.equal(after!.session.blocks.length, 1);
    assert.equal(after!.session.blocks[0].exercises[0].exerciseId, BENCH);
  });
});
