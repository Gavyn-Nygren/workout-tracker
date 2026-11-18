// A goal's title is written from its own numbers in the units in use now, so switching between lb
// and kg never leaves the old number on Home, Completed goals, Recent wins or the summary.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { Goal, UnitSystem } from '../src/data/types';
import { lbToKg } from '../src/data/units';
import { goalTitle, withGoalTitles } from '../src/features/home/goalTitle';
import { goalReachedMessage } from '../src/features/summary/goalsReached';

const exercisesById = new Map([
  ['bench', { name: 'Bench Press', isBodyweight: false }],
  ['pull_up', { name: 'Pull-Up', isBodyweight: true }],
  ['dip', { name: 'Assisted Dip', isBodyweight: true, isAssisted: true }],
  ['squat', { name: 'Back Squat', isBodyweight: false }],
]);
const base = { id: 'g', createdAt: '2026-10-27T09:00:00.000Z', updatedAt: '2026-10-27T09:00:00.000Z' };
const lift = (exerciseId: string, lb: number, reps: number, title = 'saved title'): Goal => ({ ...base, title, type: 'lift', exerciseId, target: { kind: 'load_reps', loadKg: lbToKg(lb), reps } });
const both = (goal: Goal) => (['imperial', 'metric'] as UnitSystem[]).map((units) => goalTitle(goal, exercisesById, units));

describe('goal titles', () => {
  test('a title saved in pounds reads in kilograms after the switch', () => {
    // The stored text is what the goal form wrote when the goal was saved in pounds.
    const bench = lift('bench', 225, 5, 'Bench Press 225 × 5');
    assert.deepEqual(both(bench), ['Bench Press 225 × 5', 'Bench Press 102.1 × 5']);
    const weight: Goal = { ...base, title: 'Reach 180 lb', type: 'bodyweight', targetKg: lbToKg(180) };
    assert.deepEqual(both(weight), ['Reach 180 lb', 'Reach 81.6 kg']);
    const e1rm: Goal = { ...base, title: 'Bench Press e1RM 250 lb', type: 'lift', exerciseId: 'bench', target: { kind: 'e1rm', loadKg: lbToKg(250) } };
    assert.deepEqual(both(e1rm), ['Bench Press e1RM 250 lb', 'Bench Press e1RM 113.4 kg']);
    // And one saved in kilograms reads in pounds.
    const metric: Goal = { ...base, title: 'Bench Press 100 × 5', type: 'lift', exerciseId: 'bench', target: { kind: 'load_reps', loadKg: 100, reps: 5 } };
    assert.deepEqual(both(metric), ['Bench Press 220.5 × 5', 'Bench Press 100 × 5']);
  });

  test('bodyweight lifts say what is added, or the assistance', () => {
    assert.deepEqual(both(lift('pull_up', 45, 8)), ['Pull-Up +45 lb × 8', 'Pull-Up +20.4 kg × 8']);
    assert.deepEqual(both(lift('pull_up', 0, 10)), ['Pull-Up × 10', 'Pull-Up × 10']);
    assert.deepEqual(both(lift('pull_up', -20, 8)), ['Pull-Up −20 lb × 8', 'Pull-Up −9.1 kg × 8']);
    assert.deepEqual(both(lift('dip', -40, 8)), ['Assisted Dip −40 lb × 8', 'Assisted Dip −18.1 kg × 8']);
    assert.deepEqual(both(lift('dip', 0, 8)), ['Assisted Dip × 8, no assistance', 'Assisted Dip × 8, no assistance']);
  });

  test('weekly and form goals have no weight in them', () => {
    assert.deepEqual(both({ ...base, title: 'x', type: 'frequency', workoutsPerWeek: 4 }), ['Train 4× per week', 'Train 4× per week']);
    assert.deepEqual(both({ ...base, title: 'x', type: 'form', exerciseId: 'squat', joint: 'knee', targetDeg: 80 }), ['Back Squat: 80° knee angle', 'Back Squat: 80° knee angle']);
  });

  test('a goal whose exercise is gone keeps the title it was saved with', () => {
    assert.deepEqual(both(lift('deleted', 225, 5, 'Landmine Press 225 × 5')), ['Landmine Press 225 × 5', 'Landmine Press 225 × 5']);
    assert.deepEqual(both({ ...base, title: 'Old Squat: 80° knee angle', type: 'form', exerciseId: 'deleted', joint: 'knee', targetDeg: 80 }), ['Old Squat: 80° knee angle', 'Old Squat: 80° knee angle']);
  });

  test("the goal form's preview shows ? until a weight is typed", () => {
    assert.equal(goalTitle(lift('bench', 0, 5), exercisesById, 'imperial'), 'Bench Press ? × 5');
    assert.equal(goalTitle({ ...base, title: '', type: 'lift', exerciseId: 'bench', target: { kind: 'e1rm', loadKg: 0 } }, exercisesById, 'metric'), 'Bench Press e1RM ? kg');
    assert.equal(goalTitle({ ...base, title: '', type: 'bodyweight', targetKg: 0 }, exercisesById, 'imperial'), 'Reach ? lb');
  });

  test('withGoalTitles changes only the title, and the reached message says it', () => {
    const goals = [lift('bench', 225, 5, 'Bench Press 225 × 5'), { ...base, id: 'w', title: 'Reach 180 lb', type: 'bodyweight' as const, targetKg: lbToKg(180) }];
    const titled = withGoalTitles(goals, exercisesById, 'metric');
    assert.deepEqual(titled, [
      { ...goals[0], title: 'Bench Press 102.1 × 5' },
      { ...goals[1], title: 'Reach 81.6 kg' },
    ]);
    assert.equal(goalReachedMessage(titled), 'Goals reached: Bench Press 102.1 × 5 and Reach 81.6 kg.');
  });
});
