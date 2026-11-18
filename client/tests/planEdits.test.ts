import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { starterTemplates } from '../src/data/content';
import { estimateMinutes } from '../src/data/content/templates/helpers';
import type { Plan, PlannedBlock, PlannedExercise, PlanSchedule, PlanWorkout, SetPrescription, Weekday } from '../src/data/types';
import { describeSchedule } from '../src/features/plans/describe';
import {
  addExercise,
  addWorkout,
  moveBlock,
  newPlan,
  planFromTemplate,
  removeExercise,
  supersetWithNext,
  swapExercise,
  ungroup,
  updatePlanned,
  updateWorkout,
  withEstimate,
  type ExerciseLookup,
} from '../src/features/plans/planEdits';

const MONDAY = '2026-10-19';
const STAMP = `${MONDAY}T08:00:00.000Z`;

const normal = (): SetPrescription => ({ kind: 'normal', modifiers: [], targetReps: { min: 8, max: 12 }, targetRir: 2 });
const sets = (n: number): SetPrescription[] => Array.from({ length: n }, normal);
const planned = (id: string, exerciseId: string, count = 3): PlannedExercise => ({ id, exerciseId, sets: sets(count) });
const single = (id: string, p: PlannedExercise): PlannedBlock => ({ id, type: 'single', exercises: [p] });
const workout = (blocks: PlannedBlock[], extra: Partial<PlanWorkout> = {}): PlanWorkout => ({ id: 'w', name: 'Workout', blocks, ...extra });
const plan = (w: PlanWorkout): Plan => ({
  id: 'p',
  name: 'Plan',
  version: 1,
  status: 'active',
  startDate: MONDAY,
  schedule: { type: 'weekly', days: [{ weekday: 1, workoutIds: [w.id] }] },
  workouts: [w],
  createdAt: STAMP,
  updatedAt: STAMP,
});
const only = (p: Plan) => p.workouts[0];
const blockRests = (p: Plan) => only(p).blocks.map((b) => [b.type, b.roundRestSec, b.transitionRestSec]);

describe('superset with next keeps a group\'s rests', () => {
  const bench = planned('a', 'ex_bench_press');
  const row = planned('b', 'ex_barbell_row');
  const curl = planned('c', 'ex_barbell_curl');
  const raise = planned('d', 'ex_lateral_raise');

  test('a single exercise above a superset joins it at the superset\'s round rest', () => {
    const p = plan(workout([single('b1', curl), { id: 'b2', type: 'superset', roundRestSec: 120, exercises: [bench, row] }]));
    const merged = supersetWithNext(p, 'w', 0);
    assert.deepEqual(blockRests(merged), [['circuit', 120, undefined]]);
    assert.deepEqual(only(merged).blocks[0].exercises.map((e) => e.id), ['c', 'a', 'b']);
  });

  test('a single exercise above a circuit keeps the circuit\'s transition rest too', () => {
    const p = plan(workout([single('b1', curl), { id: 'b2', type: 'circuit', roundRestSec: 120, transitionRestSec: 15, exercises: [bench, row, raise] }]));
    assert.deepEqual(blockRests(supersetWithNext(p, 'w', 0)), [['circuit', 120, 15]]);
  });

  test('a superset that takes in the next single exercise keeps its own rests', () => {
    const p = plan(workout([{ id: 'b1', type: 'superset', roundRestSec: 75, transitionRestSec: 10, exercises: [bench, row] }, single('b2', curl)]));
    assert.deepEqual(blockRests(supersetWithNext(p, 'w', 0)), [['circuit', 75, 10]]);
  });

  test('two groups keep the first one\'s rests; two singles start at 1:30', () => {
    const two = plan(workout([{ id: 'b1', type: 'superset', roundRestSec: 60, exercises: [bench, row] }, { id: 'b2', type: 'superset', roundRestSec: 120, transitionRestSec: 15, exercises: [curl, raise] }]));
    assert.deepEqual(blockRests(supersetWithNext(two, 'w', 0)), [['circuit', 60, 15]]);
    assert.deepEqual(blockRests(supersetWithNext(plan(workout([single('b1', bench), single('b2', row)])), 'w', 0)), [['superset', 90, undefined]]);
  });

  test('a single block left over from a superset doesn\'t pass its old round rest on', () => {
    // Removing Row leaves Bench Press as a single block that still holds the superset's 60.
    const start = plan(workout([{ id: 'b1', type: 'superset', roundRestSec: 60, exercises: [bench, row] }, { id: 'b2', type: 'superset', roundRestSec: 120, exercises: [curl, raise] }]));
    const left = removeExercise(start, 'w', 'b');
    assert.equal(only(left).blocks[0].type, 'single');
    assert.deepEqual(blockRests(supersetWithNext(left, 'w', 0)), [['circuit', 120, undefined]]);
  });
});

describe('a workout\'s time estimate follows its sets (spec 2.5)', () => {
  // Compound sets take 0:40 + 3:00 and isolation sets 0:40 + 1:30, plus 5 minutes, to the nearest 5.
  const custom: ExerciseLookup = new Map([['ex_my_curl', { category: 'isolation' as const }]]);

  test('a new workout has no estimate until it has sets', () => {
    const blank = newPlan({ name: 'Mine', startDate: MONDAY, type: 'weekly', weekdays: [1, 3], weeks: 4, cycle: [] });
    assert.deepEqual(blank.workouts.map((w) => w.estimatedMinutes), [undefined, undefined]);
    const cycle = newPlan({ name: 'Cycle', startDate: MONDAY, type: 'rotating', weekdays: [], weeks: 4, cycle: ['workout', 'rest'] });
    assert.deepEqual(cycle.workouts.map((w) => 'estimatedMinutes' in w), [false]);
    const added = addWorkout(blank, 'Extra');
    assert.equal(added.plan.workouts.find((w) => w.id === added.workoutId)?.estimatedMinutes, undefined);
  });

  test('adding, removing and swapping exercises moves it', () => {
    const start = plan(workout([]));
    const one = addExercise(start, 'w', 'ex_back_squat');
    assert.equal(only(one).estimatedMinutes, 15, '3 compound sets: 11 min + 5');
    const two = addExercise(one, 'w', 'ex_lateral_raise');
    assert.equal(only(two).estimatedMinutes, 25, '+ 3 isolation sets: 17.5 min + 5');
    const swapped = swapExercise(two, 'w', only(two).blocks[1].exercises[0].id, 'ex_bench_press');
    assert.equal(only(swapped).estimatedMinutes, 25, '6 compound sets: 22 min + 5');
    const back = removeExercise(two, 'w', only(two).blocks[1].exercises[0].id);
    assert.equal(only(back).estimatedMinutes, 15);
    const empty = removeExercise(back, 'w', only(back).blocks[0].exercises[0].id);
    assert.ok(!('estimatedMinutes' in only(empty)), 'no exercises, no estimate');
  });

  test('a stale estimate is replaced by any edit to the blocks, and kept by a rename', () => {
    const stale = plan(workout([single('b1', planned('a', 'ex_back_squat')), single('b2', planned('b', 'ex_bench_press'))], { estimatedMinutes: 45 }));
    assert.equal(only(updateWorkout(stale, 'w', (w) => ({ ...w, name: 'Renamed' }))).estimatedMinutes, 45);
    assert.equal(only(moveBlock(stale, 'w', 0, 1)).estimatedMinutes, 25);
    assert.equal(only(updatePlanned(stale, 'w', 'a', (p) => ({ ...p, sets: sets(6) }))).estimatedMinutes, 40, '9 compound sets: 33 min + 5');
    assert.ok(!('estimatedMinutes' in only(updatePlanned(updatePlanned(stale, 'w', 'a', (p) => ({ ...p, sets: [] })), 'w', 'b', (p) => ({ ...p, sets: [] })))), 'no sets, no estimate');
  });

  test('supersets count their round rest, and splitting one up goes back to each exercise\'s rest', () => {
    const p = plan(workout([single('b1', planned('a', 'ex_back_squat')), single('b2', planned('b', 'ex_bench_press'))]));
    const grouped = supersetWithNext(p, 'w', 0);
    assert.equal(only(grouped).estimatedMinutes, 15, '3 rounds of 0:40 + 0:40 + 1:30: 8.5 min + 5');
    assert.equal(only(ungroup(grouped, 'w', 0)).estimatedMinutes, 25);
  });

  test('a custom exercise rests by its own type when the exercises are passed', () => {
    const start = plan(workout([]));
    assert.equal(only(addExercise(start, 'w', 'ex_my_curl')).estimatedMinutes, 15, 'unknown: counted as compound');
    assert.equal(only(addExercise(start, 'w', 'ex_my_curl', custom)).estimatedMinutes, 10, '3 isolation sets: 6.5 min + 5');
    assert.equal(withEstimate(workout([single('b1', planned('a', 'ex_my_curl', 6))]), custom).estimatedMinutes, 20);
  });

  test('a starter program keeps its minutes until its sets change', () => {
    for (const template of starterTemplates) {
      const started = planFromTemplate(template, MONDAY);
      for (const w of started.workouts) {
        const source = template.workouts.find((t) => t.name === w.name);
        assert.equal(w.estimatedMinutes, source?.estimatedMinutes, `${template.id} ${w.name}`);
        // Reordering and re-saving an exercise as it is change no sets.
        const first = w.blocks[0].exercises[0];
        assert.equal(moveBlock(started, w.id, 0, 1).workouts.find((x) => x.id === w.id)?.estimatedMinutes, w.estimatedMinutes, `${template.id} ${w.name} moved`);
        const resaved = updatePlanned(started, w.id, first.id, (p) => ({ ...p })).workouts.find((x) => x.id === w.id);
        assert.equal(resaved?.estimatedMinutes, w.estimatedMinutes, `${template.id} ${w.name} re-saved`);
        // One more set on the first exercise is what the estimator gives for those blocks.
        const more = updatePlanned(started, w.id, first.id, (p) => ({ ...p, sets: [...p.sets, ...p.sets] })).workouts.find((x) => x.id === w.id);
        assert.equal(more?.estimatedMinutes, estimateMinutes(more?.blocks ?? []));
        assert.ok((more?.estimatedMinutes ?? 0) >= (w.estimatedMinutes ?? 0));
      }
    }
  });
});

describe('program length in words', () => {
  const fixed = (weeks: number): PlanSchedule => ({ type: 'fixed', weeks, days: ([1, 3, 5] as Weekday[]).map((weekday) => ({ week: 1, weekday, workoutIds: ['a'] })) });

  test('a one-week program reads "1 week"', () => {
    assert.equal(describeSchedule(fixed(1)), '1 week · 3 days a week');
    assert.equal(describeSchedule(fixed(2)), '2 weeks · 3 days a week');
  });
});
