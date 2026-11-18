import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';

import { builtinExercises } from '../src/data/content';
import { eraseAllData } from '../src/data/db/sampleData';
import { migrate } from '../src/data/db/schema';
import { createSqliteRepository, type SqliteRepository } from '../src/data/db/sqliteRepository';
import { defaultRounding } from '../src/data/preferences';
import type { ISODate, Plan, PlannedBlock, PlannedExercise, SessionExercise, SetPrescription, WorkoutSession } from '../src/data/types';
import { diffAgainstPlan, planNameFor, planPromptFor } from '../src/features/summary/planDiff';
import { buildAgenda } from '../src/features/today/agenda';
import { sessionFromPlan } from '../src/features/workout/buildSession';
import { completionOf, workoutReducer, type ActiveWorkout, type WorkoutAction } from '../src/features/workout/workoutReducer';
import { openTestDatabase } from './support/nodeSqlite';

// The summary's "Update your plan?" (spec 2.6) compares with the prescription the workout was built
// from (spec 2.5), so a plan edit made since is never shown as a change or undone by saving.

const exercisesById = new Map(builtinExercises.map((e) => [e.id, e]));
const nameOf = (id: string) => exercisesById.get(id)!.name;
const MONDAY = '2026-10-19';
const STAMP = `${MONDAY}T08:00:00.000Z`;
const prefs = { units: 'metric' as const, roundingIncrements: defaultRounding.metric };

const planned = (id: string, exerciseId: string, sets: number): PlannedExercise => ({
  id,
  exerciseId,
  sets: Array.from({ length: sets }, () => ({ kind: 'normal' as const, modifiers: [], targetReps: 5 })),
});

const upperA = (): Plan => ({
  id: 'p1',
  name: 'Upper Lower',
  version: 1,
  status: 'active',
  startDate: MONDAY,
  schedule: { type: 'weekly', days: [{ weekday: 1, workoutIds: ['w1'] }] },
  workouts: [
    {
      id: 'w1',
      name: 'Upper A',
      blocks: [
        { id: 'b1', type: 'single', exercises: [planned('pe_bench', 'ex_bench_press', 3)] },
        { id: 'b2', type: 'single', exercises: [planned('pe_row', 'ex_barbell_row', 3)] },
      ],
    },
  ],
  createdAt: STAMP,
  updatedAt: STAMP,
});

let today: ISODate;
let repo: SqliteRepository;

beforeEach(async () => {
  const db = openTestDatabase();
  migrate(db);
  eraseAllData(db);
  today = MONDAY;
  repo = createSqliteRepository(db, { today: () => today });
  await repo.savePlan(upperA());
});

/** A later day: the repository reads its date again. */
const goTo = (day: ISODate) => {
  today = day;
  repo.forgetCache();
};

/** Starts the plan's workout scheduled on `day`, as Today does, and saves it in progress. */
async function start(day: ISODate): Promise<WorkoutSession> {
  const agenda = buildAgenda({
    occurrences: await repo.listOccurrences({ from: day, to: day }),
    sessions: await repo.listSessions(),
    plans: await repo.listPlans(),
    planVersions: await repo.listPlanVersions(),
    today,
  });
  const item = agenda.get(day)![0];
  const session = sessionFromPlan({ item, history: [], exercisesById, preferences: prefs, today });
  await repo.saveSession(session);
  return session;
}

/** Logs every set and finishes the workout, as Finish does. */
async function finish(session: WorkoutSession): Promise<WorkoutSession> {
  const now = `${today}T18:00:00.000Z`;
  const logged: WorkoutSession = {
    ...session,
    blocks: session.blocks.map((b) => ({ ...b, exercises: b.exercises.map((e) => ({ ...e, sets: e.sets.map((s) => ({ ...s, loadKg: 60, reps: 5, completedAt: now })) })) })),
  };
  const finished: WorkoutSession = { ...logged, status: 'completed', completion: completionOf(logged), completedAt: now, completedDate: today };
  await repo.saveSession(finished);
  return finished;
}

/** What the summary reads for the prompt. */
async function promptFor(session: WorkoutSession) {
  const day = session.scheduledDate ?? today;
  const input = { plans: await repo.listPlans(), planVersions: await repo.listPlanVersions(), occurrences: await repo.listOccurrences({ from: day, to: day }) };
  return planPromptFor(session, input, exercisesById);
}

/** The plan's Upper A edited: bench to 4 sets, and leg curls added. */
async function editUpperA() {
  const plan = (await repo.listPlans())[0];
  const [w] = plan.workouts;
  await repo.savePlan({
    ...plan,
    workouts: [{ ...w, blocks: [{ ...w.blocks[0], exercises: [planned('pe_bench', 'ex_bench_press', 4)] }, w.blocks[1], { id: 'b3', type: 'single', exercises: [planned('pe_curl', 'ex_lying_leg_curl', 3)] }] }],
  });
}

const blocksOf = (session: WorkoutSession, change: (entries: SessionExercise[]) => SessionExercise[]): WorkoutSession => {
  const entries = change(session.blocks.flatMap((b) => b.exercises));
  return { ...session, blocks: entries.map((e, i) => ({ id: `block${i}`, type: 'single', exercises: [e] })) };
};

describe('summary: update your plan?', () => {
  test('a missed workout done as it was scheduled, after the plan was edited, asks nothing', async () => {
    goTo('2026-10-21');
    await editUpperA();
    // Monday's missed Upper A still opens with the prescription it was scheduled with.
    const session = await start(MONDAY);
    assert.deepEqual(session.blocks.flatMap((b) => b.exercises.map((e) => `${e.exerciseId} ×${e.sets.length}`)), ['ex_bench_press ×3', 'ex_barbell_row ×3']);
    assert.equal(await promptFor(await finish(session)), undefined);
  });

  test('a plan edited while the workout was in progress asks nothing', async () => {
    const session = await start(MONDAY);
    await editUpperA();
    assert.equal((await repo.listPlans())[0].version, 2);
    assert.equal(await promptFor(await finish(session)), undefined);
  });

  test('changes made during the workout ask, with what changed', async () => {
    const session = await start(MONDAY);
    // Row swapped for Pendlay Row, and a fourth bench set added.
    const changed = blocksOf(session, ([bench, row]) => [{ ...bench, sets: [...bench.sets, { ...bench.sets[0], id: 'extra' }] }, { ...row, exerciseId: 'ex_pendlay_row' }]);
    const prompt = await promptFor(await finish(changed));
    assert.deepEqual(prompt?.changes, [`${nameOf('ex_bench_press')}: 3 → 4 sets`, `Swapped ${nameOf('ex_barbell_row')} for ${nameOf('ex_pendlay_row')}`]);
    assert.deepEqual(prompt?.blocks.flatMap((b) => b.exercises.map((e) => `${e.exerciseId} ×${e.sets.length}`)), ['ex_bench_press ×4', 'ex_pendlay_row ×3']);
    assert.deepEqual([prompt?.plan.id, prompt?.workout.id], ['p1', 'w1']);
  });

  test('a plan edit that only moved the days still asks', async () => {
    const session = await start(MONDAY);
    const plan = (await repo.listPlans())[0];
    await repo.savePlan({ ...plan, schedule: { type: 'weekly', days: [{ weekday: 1, workoutIds: ['w1'] }, { weekday: 4, workoutIds: ['w1'] }] } });
    const added = blocksOf(session, (entries) => [...entries, { id: 'curl', exerciseId: 'ex_lying_leg_curl', skipped: false, sets: [{ id: 'c1', kind: 'normal', modifiers: [] }] }]);
    const prompt = await promptFor(await finish(added));
    assert.deepEqual(prompt?.changes, [`Added ${nameOf('ex_lying_leg_curl')}`]);
    // It saves onto the plan as it is now.
    assert.equal(prompt?.plan.version, 2);
  });

  test('a repeat uses the plan version stamped on it; an older one without a stamp, the plan as it is', async () => {
    const session = await start(MONDAY);
    assert.equal(session.planVersion, 1, 'a new workout is stamped with the version it was built from');
    await editUpperA();
    const stamped: WorkoutSession = { ...(await finish(session)), id: 'repeat', occurrenceId: undefined, scheduledDate: undefined };
    assert.equal(await promptFor(stamped), undefined);
    const unstamped: WorkoutSession = { ...stamped, planVersion: undefined };
    assert.deepEqual((await promptFor(unstamped))?.changes, [`${nameOf('ex_bench_press')}: 4 → 3 sets`, `Removed ${nameOf('ex_lying_leg_curl')}`]);
  });
});

// What "Update plan" saves for an exercise the workout kept: the plan's own sets, for the sets that
// are left. Each logged set knows the prescription it was built from, so the one deleted is the one
// that goes.
const WARMUP: SetPrescription = { kind: 'warmup', modifiers: [], targetReps: 10 };
const TOP: SetPrescription = { kind: 'normal', modifiers: [], targetReps: 3, restSec: 180 };
const WORK: SetPrescription = { kind: 'normal', modifiers: [], targetReps: 5 };
const DROP: SetPrescription = { kind: 'drop', modifiers: ['to_failure'], targetReps: 12 };

/** Gives the plan's bench these sets, before the workout starts. */
async function benchSets(sets: SetPrescription[]) {
  const plan = (await repo.listPlans())[0];
  const [w] = plan.workouts;
  await repo.savePlan({ ...plan, workouts: [{ ...w, blocks: [{ ...w.blocks[0], exercises: [{ ...w.blocks[0].exercises[0], sets }] }, w.blocks[1]] }] });
}

/** Edits made during the workout, through the workout's own reducer. */
const during = (session: WorkoutSession, actions: (session: WorkoutSession) => WorkoutAction[]): WorkoutSession =>
  actions(session).reduce<ActiveWorkout>((workout, action) => workoutReducer(workout, action)!, { session, mode: 'new' }).session;

/** Finishes the workout and reads it back, as the summary does. */
const finishAndRead = async (session: WorkoutSession) => (await repo.getSession((await finish(session)).id))!;

const benchOf = (session: WorkoutSession) => session.blocks[0].exercises[0];
const rowOf = (session: WorkoutSession) => session.blocks[1].exercises[0];
const savedBench = (blocks: PlannedBlock[] | undefined) => blocks?.flatMap((b) => b.exercises).find((e) => e.id === 'pe_bench')?.sets;

describe('summary: the sets "Update plan" saves', () => {
  test('deleting the warm-up drops the warm-up, not the last working set', async () => {
    await benchSets([WARMUP, WORK, WORK, WORK]);
    const session = await start(MONDAY);
    const changed = during(session, (s) => [{ type: 'removeSet', entryId: benchOf(s).id, setId: benchOf(s).sets[0].id }]);
    const prompt = await promptFor(await finishAndRead(changed));
    assert.deepEqual(prompt?.changes, [`${nameOf('ex_bench_press')}: 4 → 3 sets`]);
    assert.deepEqual(savedBench(prompt?.blocks), [WORK, WORK, WORK]);
  });

  test('deleting a middle set keeps the sets around it', async () => {
    await benchSets([WARMUP, TOP, WORK, DROP]);
    const session = await start(MONDAY);
    const changed = during(session, (s) => [{ type: 'removeSet', entryId: benchOf(s).id, setId: benchOf(s).sets[1].id }]);
    assert.deepEqual(savedBench((await promptFor(await finishAndRead(changed)))?.blocks), [WARMUP, WORK, DROP]);
  });

  test('a set added after a drop set is a normal set, as it was in the workout', async () => {
    await benchSets([WORK, WORK, DROP]);
    const session = await start(MONDAY);
    const changed = during(session, (s) => [{ type: 'addSet', entryId: benchOf(s).id }]);
    assert.deepEqual(benchOf(changed).sets.map((s) => s.kind), ['normal', 'normal', 'drop', 'normal']);
    const prompt = await promptFor(await finishAndRead(changed));
    assert.deepEqual(prompt?.changes, [`${nameOf('ex_bench_press')}: 3 → 4 sets`]);
    // It copied the drop set's reps, but isn't a drop set or to failure.
    assert.deepEqual(savedBench(prompt?.blocks), [WORK, WORK, DROP, { kind: 'normal', modifiers: [], targetReps: 12 }]);
  });

  test('a set deleted and another added: the added one is not the deleted one', async () => {
    await benchSets([WORK, WORK, DROP]);
    const session = await start(MONDAY);
    const changed = during(session, (s) => [
      { type: 'removeSet', entryId: benchOf(s).id, setId: benchOf(s).sets[2].id },
      { type: 'addSet', entryId: benchOf(s).id },
    ]);
    const workout = (await repo.listPlans())[0].workouts[0];
    const read = await finishAndRead(changed);
    assert.deepEqual(savedBench(diffAgainstPlan(read, workout, exercisesById).blocks), [WORK, WORK, WORK]);
    // The count is the same, so the change is named: the prompt never saves a change it didn't list.
    const prompt = await promptFor(read);
    assert.deepEqual(prompt?.changes, [`${nameOf('ex_bench_press')}: sets changed`]);
    assert.deepEqual(savedBench(prompt?.blocks), [WORK, WORK, WORK]);
  });

  test('a set deleted and the same kind added back is no change', async () => {
    await benchSets([WORK, WORK, WORK]);
    const session = await start(MONDAY);
    const changed = during(session, (s) => [
      { type: 'removeSet', entryId: benchOf(s).id, setId: benchOf(s).sets[1].id },
      { type: 'addSet', entryId: benchOf(s).id },
    ]);
    assert.equal(await promptFor(await finishAndRead(changed)), undefined);
  });

  test('sets that were not touched keep their prescriptions, whatever else changed', async () => {
    await benchSets([WARMUP, TOP, WORK, DROP]);
    const session = await start(MONDAY);
    const changed = during(session, (s) => [{ type: 'swapExercise', entryId: rowOf(s).id, exerciseId: 'ex_pendlay_row' }]);
    const prompt = await promptFor(await finishAndRead(changed));
    assert.deepEqual(prompt?.changes, [`Swapped ${nameOf('ex_barbell_row')} for ${nameOf('ex_pendlay_row')}`]);
    assert.deepEqual(savedBench(prompt?.blocks), [WARMUP, TOP, WORK, DROP]);
  });

  test('a repeat after the plan changed its sets takes the plan as it is, by position', async () => {
    const source = await finishAndRead(await start(MONDAY));
    await benchSets([WARMUP, TOP, DROP, { ...WORK, targetReps: 8 }]);
    const workout = (await repo.listPlans())[0].workouts[0];
    // Three sets were done; none of them was built from these.
    assert.deepEqual(savedBench(diffAgainstPlan(source, workout, exercisesById).blocks), [WARMUP, TOP, DROP]);
    // Sets saved without their prescription go by position too, and an extra one copies the last, not as a drop set.
    const longer = during(source, (s) => [
      { type: 'addSet', entryId: benchOf(s).id },
      { type: 'addSet', entryId: benchOf(s).id },
    ]);
    const bare: WorkoutSession = { ...longer, blocks: longer.blocks.map((b) => ({ ...b, exercises: b.exercises.map((e) => ({ ...e, sets: e.sets.map(({ target: _, ...set }) => set) })) })) };
    await benchSets([WARMUP, TOP, WORK, DROP]);
    const edited = (await repo.listPlans())[0].workouts[0];
    assert.deepEqual(savedBench(diffAgainstPlan(bare, edited, exercisesById).blocks), [WARMUP, TOP, WORK, DROP, { ...DROP, kind: 'normal', modifiers: [] }]);
  });
});

describe('summary: the blocks "Update plan" saves', () => {
  /** Upper A as a bench and row superset, then curls. */
  async function supersetPlan() {
    const plan = (await repo.listPlans())[0];
    const [w] = plan.workouts;
    await repo.savePlan({
      ...plan,
      workouts: [
        {
          ...w,
          blocks: [
            { id: 'b1', type: 'superset', roundRestSec: 90, transitionRestSec: 15, exercises: [planned('pe_bench', 'ex_bench_press', 3), planned('pe_row', 'ex_barbell_row', 3)] },
            { id: 'b3', type: 'single', exercises: [planned('pe_curl', 'ex_lying_leg_curl', 3)] },
          ],
        },
      ],
    });
  }
  /** Each block without its new id, and with undefined keys dropped as saving does. */
  const shape = (blocks: PlannedBlock[] | undefined) =>
    blocks?.map(({ id: _, exercises, ...block }) => JSON.parse(JSON.stringify({ ...block, exercises: exercises.map((e) => e.id) })));

  test('a superset left with one exercise is saved as a single, without the round rests', async () => {
    await supersetPlan();
    const session = await start(MONDAY);
    const changed = during(session, (s) => [{ type: 'removeExercise', entryId: s.blocks[0].exercises[1].id }]);
    const prompt = await promptFor(await finishAndRead(changed));
    assert.deepEqual(prompt?.changes, [`Removed ${nameOf('ex_barbell_row')}`]);
    assert.deepEqual(shape(prompt?.blocks), [
      { type: 'single', exercises: ['pe_bench'] },
      { type: 'single', exercises: ['pe_curl'] },
    ]);
  });

  test('a superset that kept both exercises stays one', async () => {
    await supersetPlan();
    const session = await start(MONDAY);
    const changed = during(session, (s) => [{ type: 'removeExercise', entryId: s.blocks[1].exercises[0].id }]);
    const prompt = await promptFor(await finishAndRead(changed));
    assert.deepEqual(shape(prompt?.blocks), [{ type: 'superset', roundRestSec: 90, transitionRestSec: 15, exercises: ['pe_bench', 'pe_row'] }]);
  });
});

describe('summary: the plan name', () => {
  test("a deleted plan's workout keeps the name from the saved version it was built from", async () => {
    const session = await finishAndRead(await start(MONDAY));
    const read = async () => planNameFor(session, await repo.listPlans(), await repo.listPlanVersions());
    assert.equal(await read(), 'Upper Lower');
    await repo.savePlan({ ...(await repo.listPlans())[0], name: 'Upper Lower 2' });
    assert.equal(await read(), 'Upper Lower 2', "a plan that's still there shows its name as it is");
    await repo.deletePlan('p1');
    assert.equal(await read(), 'Upper Lower');
    // Without a stamped version (an older save), the latest saved one.
    assert.equal(planNameFor({ planId: 'p1' }, await repo.listPlans(), await repo.listPlanVersions()), 'Upper Lower 2');
    assert.equal(planNameFor({ planId: 'gone' }, [], []), undefined);
    assert.equal(planNameFor({}, await repo.listPlans(), await repo.listPlanVersions()), undefined);
  });
});
