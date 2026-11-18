// A goal's title, as Home, Completed goals, Recent wins and the workout summary show it. Pure, so
// it's unit-tested in tests/goalTitle.test.ts.
import { liftGoalAddsToBodyweight } from '@/data/goals';
import type { Exercise, Goal, ID, UnitSystem } from '@/data/types';
import { formatAddedLoad, formatLoadValue, showsAsZero, unitLabel } from '@/lib/format';

/**
 * The title, built from the goal's own numbers in the units in use now: "Bench Press 225 × 5",
 * "Bench Press e1RM 250 lb", "Pull-Up +25 lb × 8", "Assisted Dip × 8, no assistance", "Train 4× per
 * week", "Reach 180 lb", "Back Squat: 80° knee angle". The stored `title` is this text as it was
 * when the goal was saved, so it would keep the old number after a change of units: it's only used
 * when the goal's exercise is gone. A weight that isn't set yet (the goal form's preview) is "?".
 */
export function goalTitle(goal: Goal, exercisesById: ReadonlyMap<ID, Pick<Exercise, 'name' | 'isBodyweight' | 'isAssisted'>>, units: UnitSystem): string {
  const u = unitLabel(units);
  const value = (kg: number) => (kg > 0 ? formatLoadValue(kg, units) : '?');
  switch (goal.type) {
    case 'lift': {
      const exercise = exercisesById.get(goal.exerciseId);
      if (!exercise) return goal.title;
      const { target } = goal;
      if (target.kind === 'e1rm') return `${exercise.name} e1RM ${value(target.loadKg)} ${u}`;
      if (!liftGoalAddsToBodyweight(target, exercise)) return `${exercise.name} ${value(target.loadKg)} × ${target.reps}`;
      // Weight added to bodyweight, or assistance when it's negative.
      if (showsAsZero(target.loadKg, units)) return `${exercise.name} × ${target.reps}${exercise.isAssisted ? ', no assistance' : ''}`;
      return `${exercise.name} ${formatAddedLoad(target.loadKg, units)} × ${target.reps}`;
    }
    case 'frequency':
      return `Train ${goal.workoutsPerWeek}× per week`;
    case 'bodyweight':
      return `Reach ${value(goal.targetKg)} ${u}`;
    case 'form': {
      const exercise = exercisesById.get(goal.exerciseId);
      return exercise ? `${exercise.name}: ${goal.targetDeg}° ${goal.joint} angle` : goal.title;
    }
  }
}

/** The same goals with their titles as they read now. */
export function withGoalTitles<G extends Goal>(goals: readonly G[], exercisesById: ReadonlyMap<ID, Pick<Exercise, 'name' | 'isBodyweight' | 'isAssisted'>>, units: UnitSystem): G[] {
  return goals.map((goal) => ({ ...goal, title: goalTitle(goal, exercisesById, units) }));
}
