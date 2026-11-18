# Exercise Tracker - Product Requirements Draft

This is the handoff record of the product discussion to date (last updated 2026-10-22, after the second discovery round). It separates firm decisions from the work that is still open. Most of the gaps listed in the first draft now have a decision; the ones that remain are listed in Section 6.

**Sections**

1. Release scope
2. Locked-in decisions
3. Data model and lifecycle rules
4. Direction and preferences (needs fleshing out)
5. Rejected and deferred ideas
6. Unresolved gaps and edge cases
7. Acceptance criteria

---

## 1. Release Scope

### Builder and release target

- A solo developer, working with AI assistance, is building the app for public release on the app stores.
- **iOS ships first.** Android follows in a later release. The code should stay cross-platform (React Native), but V1 testing, polish, and store submission are iOS-only.

### Feature matrix

| Capability | V1 (iOS launch) | Later release |
| --- | --- | --- |
| Email/password + Sign in with Apple | Yes | |
| Google sign-in | | Yes (ships with Android) |
| Face ID / biometric unlock | Yes (opt-in) | |
| Optional onboarding + optional tutorial | Yes | |
| Rule-based plan recommendation from onboarding | Yes | |
| Starter templates, custom plans | Yes | |
| Weekly, fixed-length, and rotating-cycle plans | Yes | |
| Multiple active plans | Yes | |
| Rule-based progression | Yes | |
| Workout logging, timers, supersets/circuits | Yes | |
| Live Activity rest timer (lock screen / Dynamic Island) | Yes | |
| iPad layout | Yes | |
| On-device form analysis (lower body) | Yes | |
| Form reports + comparisons | Yes | |
| Home dashboard, goals, badges, streaks | Yes | |
| Progress analytics + custom graphs | Yes | |
| Notifications | Yes | |
| Data export (CSV + JSON) | Yes | |
| Account deletion | Yes | |
| Crash reporting + minimal anonymous events | Yes | |
| Home AI chatbot | | Yes (first follow-up release) |
| AI plan generation/assistance | | Yes (with chat) |
| Contextual AI in Plans/Progress | | Yes |
| Web companion | | Yes (V1.1+) |
| Import history from Strong/Hevy | | Yes |
| Apple Watch app | | Not planned yet |
| Home screen widget | | Not planned yet |
| Cloud backup of raw video | | Not planned (export only) |
| Subscriptions / paywall | | Second iteration |
| Nutrition, sleep, recovery, photos, body measurements | | Future |
| Apple Health / Google Health sync | | Future |

---

## 2. Locked-In Decisions

### 2.1 Product, audience, and release emphasis

- The app is a **mobile-first exercise tracker for independent lifters**, optimized for **strength and hypertrophy** training.
- The defining V1 experience is an **optional form-analysis workflow**. Routine planning, fast workout logging, post-workout analysis, and progress tracking support it.
- V1 covers workouts, form, and manually recorded bodyweight only.
- The output of discovery is a detailed product/requirements specification, which this document is becoming.

### 2.2 Technical architecture

The repository is still a scaffold: an Expo starter client and an empty Flask entry point.

**Client**

- React Native with **Expo using custom development builds** (`expo-dev-client` with prebuild/Continuous Native Generation). **Expo Go is not supported**, because Vision Camera, MediaPipe, Skia, and the Live Activity extension all need native code.
- Server state: TanStack Query.
- **Local persistence uses an on-device SQLite database through expo-sqlite** (chosen in G3.1). It holds workouts, plans, history, and the sync outbox.
  - Every synced row has a client-generated id, an `updated_at`, and a `deleted_at` tombstone.
  - Logged sets are stored one row per set, so sync can merge per set.
  - Every change is also written to an outbox table for the sync worker.
  - Personal records, streaks, and badges are calculated from the stored history rather than stored, so edits never leave them stale.
  - Small on-device UI state (the Progress range, theme, sign-in state) lives in expo-sqlite's key-value store. Progress's pinned exercises and saved graphs are saved with the preferences, so they're exported, reset, and synced with them.
- Charts: **custom react-native-svg charts** for now. Victory Native XL was the plan, but its current release needs Skia 2.15+ while Expo SDK 58 / Expo Go ships Skia 2.14. The charts follow the dataviz rules (one axis, hairline grid, 2px lines, ringed markers, labelled endpoints, drag-to-read crosshair). Revisit Victory once an Expo SDK supports Skia 2.15+ (a development build still uses the SDK's Skia version).
- Form analysis: Vision Camera, MediaPipe Pose Landmarker, and Skia overlays, **all running on-device**. Chosen in the G4.2 spike: VisionCamera 5 (on Nitro Modules), the app's own frame-processor plugin (`client/modules/form-pose`) running MediaPipe Pose Landmarker 1.0.0 from CocoaPods, with Apple Vision's body pose as a fallback engine (it has no foot points, so it can't give calf-raise ankle angles), and a Skia overlay drawn over the camera preview.
- Live Activity rest timer: a native iOS widget extension.
- React Native Web stays possible but is not built or tested for V1.

**Server**

- Python 3.13, Flask, SQLAlchemy.
- **Authentication is handled by Supabase Auth.** Flask verifies Supabase-issued JWTs and does not hash passwords or issue tokens itself. This replaces the earlier hand-built JWT + bcrypt plan.

**Data and hosting**

- **Supabase Postgres** is the primary database. pgvector is available there for the later AI release.
- The Flask API is hosted on a **managed platform** (for example Render, Railway, or Fly.io).
- AI (later release): LangChain with OpenAI or Google Gemini.

**Telemetry**

- Crash and error reporting (for example Sentry).
- A minimal set of anonymous product events, such as workout finished, recording started, and recording failed.
- Users can opt out in Settings.
- Video, pose data, and health values are never sent.

**Devices**

- **iOS 17+** is required (the build's minimum, set in `app.json`).
- Form analysis requires an **iPhone 12 (A14 chip) or newer**. On older devices it shows as unavailable, with an explanation, and everything else works normally.
- iPad is supported with a proper layout.

### 2.3 Accounts, security, and privacy

- An account is required; there is no guest or local-only mode.
- **Minimum age is 16.** The age requirement is shown at sign-up.
- Launch sign-in methods are **email/password and Sign in with Apple**. Google arrives with Android, and Apple's rules require Sign in with Apple whenever Google is offered.
- Email verification and password reset are handled by Supabase Auth.
- Users stay signed in and can use device credential autofill.

**Biometric unlock**

- It is opt-in and off by default.
- When enabled, Face ID is required after the app has been in the background for a chosen time: immediately, 5 minutes, or 1 hour.
- If Face ID fails or is unavailable, the device passcode is the fallback. A phone with a passcode but no usable Face ID (not set up, or turned off for the app in iOS Settings) can still turn the lock on, and the row says the passcode unlocks it. With no passcode, the lock can't be turned on. A lock that's on can always be turned off.
- iOS asks once before the app uses Face ID, with the line "Face ID unlocks the app when the app lock is on. The app never sees your face."
- Biometric lock never interrupts an active workout or a running rest timer.
- The app never stores or processes a face scan itself.

**Account deletion** (from Settings)

- The account is deactivated immediately. Signing in within **7 days** restores it.
- After 7 days, all cloud data is permanently deleted. Database backups expire within 30 days.
- Videos stored on the device are deleted from that device immediately.

**Data export**

- Users can export a **CSV** of workouts and sets and a **full JSON** export from Settings.
- The export also satisfies data-access requests, so the JSON includes the onboarding answers kept on the phone (height, limitations and their note).

### 2.4 Onboarding and preferences

- Onboarding is optional. It may collect experience level, goals, available equipment, training days, body measurements, and injuries/limitations.
- **Plan recommendation in V1 is rule-based.** Experience, goal, days per week, and equipment map to the best 1-3 starter templates, adjusted to the days available: a program can have versions for different numbers of days, and each recommendation starts the version that fits. AI plan assistance arrives with the chat release.
- The tutorial is independently optional: a user can take the tutorial without a recommendation, or get a recommendation without the tutorial.
- Units default to lb/in, with kg/cm selectable in Settings. Weights may be decimals.
- Users choose RPE or RIR display in Settings (see 2.6).
- The theme is chosen explicitly in Settings (light or dark) and can be changed at any time. The app does not simply follow the system theme.

**Sign-in and first-run screens**

- **Welcome** (user's pick: dark hero):
  - The app name, a one-line pitch, and the animated skeleton lifter.
  - **Apple's official Sign in with Apple button** (white style) to keep within Apple's design rules, then **Continue with email** and **Create an account**.
  - The 16+ age requirement and the Terms/Privacy line.
- **Email:**
  - Sign in with iOS password autofill.
  - Create account (optional first name, email, password with iOS strong-password suggestions, and a required "I'm 16 or older" toggle).
  - **Verify email** ("Check your inbox", Open Mail, resend with a 30-second cooldown).
  - **Reset password**: the reply is the same whether or not the account exists, so it doesn't reveal which emails are registered.
- **Access rules** (navigation guards): signed out, only the welcome and sign-in screens exist. New accounts see onboarding first; skipping it counts as finishing it.
- **Onboarding** (user's pick: one question per screen):
  - A progress bar, Skip on every question, and "Skip setup" at any time.
  - Questions: experience, main goal, equipment, days per week, height and bodyweight (bodyweight becomes the first weigh-in), and limitations with notes. The limitations step states that the app doesn't give medical advice. Height follows the units setting (in or cm).
  - Every question starts empty. Skip, or Continue on equipment with nothing chosen, leaves it unanswered, and an unanswered question doesn't affect the picks.
  - Then **1–3 recommended templates**. Each card has check-mark lines for what fits and plain info lines for what doesn't, for example "Needs 4 days a week", or the gear a home setup needs ("Also needs a squat rack and a bench"). "Start this plan" (today or next Monday) starts the version shown, or build your own.
  - Then the optional tour. "Skip setup" still offers it.
- **Recommendation rules (V1):** the rules table is data in `client/src/features/onboarding/rules.ts`, tested against every answer combination; the review page (`CONTENT_REVIEW.md`) shows the best match for each answer.
  - Filters, in order: **equipment** (every item a program needs; bodyweight always counts), **experience** (**beginners only see programs that suit beginners, all of them 2-3 days a week**, user's pick; others see programs whose lowest level is at or below theirs), the **day version** (the most days that still fit, else the fewest; a program needing 2 or more extra days is left out), then the **goal** (only programs that list it, when any fit; otherwise the closest, and the subtitle says so).
  - The rest are scored by goal (main or secondary), experience, days, and whether weights are used, then sorted by score, main goal, the smaller day gap, and catalog order.
  - The heading is "Plans that fit you", "Closest plans" (the goal fallback, or no check line on the best match), or "A few good places to start" when every question was skipped.
  - Height and limitations never change a pick (section 5).
- **Tour** (user's pick: swipeable cards): five cards (Today, logging and rest, form recording, progress, goals and streaks), illustrated with the app's own components and a real starter program, with weights in the user's units. Skip any time, and replay from Profile → About. The last button reads "Start training" from onboarding and "Done" from Profile. While form analysis is simulated (until Phase 4), the form card says so, and phones older than the iPhone 12 get their own wording. The copy is in `client/src/data/content/tutorial.ts`.
- **Notification permission:** the first time a notification type is turned on, an explainer screen lists the benefits before iOS asks. If permission was denied earlier, it links to iOS Settings instead. The first rest and the first plan scheduled also offer it once (2.6, 2.11). When iOS has notifications off, Profile → Notifications says so, with a link to iOS Settings, and the toggles keep their values.

### 2.5 Plans, calendar, and workout lifecycle

**Plan types**

| Type | How it schedules |
| --- | --- |
| **Weekly** | Workouts are assigned to weekdays and repeat. |
| **Fixed-length program** | For example 12 weeks. Every week repeats the same days, and the progression rules move the weights from week to week. |
| **Rotating cycle** | A day-based sequence (for example A, B, rest, C, rest) that repeats regardless of weekday. A cycle day can hold several workouts (for example Push + Cardio, Legs, rest). |

**Plans and templates**

- **Several plans can be active at once.** Their workouts merge on the calendar, which is one way a day ends up with multiple workouts. The others are a weekday or a cycle day that holds several, and a push onto a day that already has one.
- Templates are **copied** into the user's plans. Later changes to a template never rewrite a user's plan or history.
- **Editing a plan changes unstarted future workouts only.** Completed history and any workout in progress keep their original prescription. Every saved version of a plan is kept, so a missed workout still opens with the prescription it was scheduled with.
- Pausing or archiving a plan clears its upcoming workouts; resuming schedules them again from today. Deleting a plan removes every workout of it that wasn't started, missed ones included. A logged workout of a deleted plan keeps its name, plan, and prescription from the plan's saved version. Deleting or unskipping one never brings back a workout the plan no longer schedules: for a deleted plan, or a paused or archived one from today on, its day just empties.
- Users can start from curated starter templates or build custom plans.
- Starter templates cover bodybuilding, powerlifting, full range of motion, conditioning (rep-based strength circuits), athletic development, bodyweight, and gym/weighted training. They are **AI-drafted original programs reviewed by the developer**; branded programs and trademarked names are not reproduced. The style labels are Bodybuilding, Powerlifting, **Full range** (user's pick; "ATG" is a trademark), Conditioning, Athletic, Bodyweight, and Gym.
- **The starter catalog** (G3.13, user's pick: 12 programs). Each lives in `client/src/data/content/templates/`, and `CONTENT_REVIEW.md` lists every one in full. All are drafts until the developer approves them (`templates/review.ts`), which is required before release (G6.4).

  | Program | Style | Made for | Days a week | Length | Equipment |
  | --- | --- | --- | --- | --- | --- |
  | Full-Body Foundations | Gym | Beginner | 3 or 2 | Ongoing | Dumbbells, machines, cables |
  | Dumbbell Full Body | Gym | Beginner | 3 or 2 | Ongoing | Dumbbells |
  | Home Bodyweight Starter | Bodyweight | Beginner | 3 or 2 | Ongoing | None |
  | Barbell Strength Base | Powerlifting | Beginner | 3 | 12 weeks | Barbell |
  | Full-Range Strength | Full range | Beginner | 3 or 2 | 8 weeks | Dumbbells |
  | Upper / Lower Builder | Gym | Intermediate | 4 | Ongoing | Full gym |
  | Five-Day Muscle Builder | Bodybuilding | Intermediate | 5 | Ongoing | Full gym |
  | Big Three Block | Powerlifting | Intermediate | 4 or 3 | 6 weeks | Barbell, dumbbells |
  | Calisthenics Strength | Bodyweight | Intermediate | 4 or 3 | Ongoing | None (bars) |
  | Strength and Circuits | Conditioning | Intermediate | 3 or 2 | Ongoing | Barbell, kettlebell, dumbbells |
  | Athletic Base | Athletic | Intermediate | 3 or 2 | 10 weeks | Barbell, dumbbells |
  | Push Pull Legs | Bodybuilding | Advanced | 6 | Ongoing | Full gym |

  - Weighted lifts use the rep-range rule (add weight when every set reaches the top; compound lifts deload 10% after 3 misses in a row, isolation lifts repeat). Big Three Block's three main lifts add 2.5% a week. Bodyweight moves and holds have no rule; their notes say when to move to a harder version.
  - Rests are left on Auto; supersets and circuits rest after each round. At most 2 warm-up sets per lift, with no typed load. Time estimates are worked out from the sets and the default rests. A workout the user builds or edits is estimated the same way after each change to its exercises or sets, and a workout with no sets shows no estimate.
  - Conditioning is rep-based circuits only: no timed formats, distance, or calories in V1.

**Plans tab layout**

- A segmented control at the top switches between **My plans / Templates / Exercises**.
- **My plans:**
  - Each plan is a card with its type, training days, a mini week grid, and the next workout. A rotating plan counts its workouts instead: "Rotating · 3 workouts in a 3-day cycle" for Push + Cardio, Legs, rest (user's pick).
  - Active plans come first, then paused or archived ones.
- **Plan detail:**
  - A status card, then the **week grid** for the schedule.
    - Weekly and fixed-length plans show seven day columns with workout chips.
    - Rotating plans show the cycle as a row of steps, each listing its workouts one per line (or Rest), with today's step ringed.
    - Fixed-length plans also show "Week N of M".
  - Below the grid, the plan's workouts.
  - The menu offers rename, pause/resume, and delete. Deleting removes upcoming workouts; logged history stays.
- **New plan:** a short three-step setup, then the plan editor:
  1. Plan type.
  2. Name and start date (today or next Monday).
  3. Training days and program length, or the rotating cycle.

  Each training day starts as an empty workout to fill in. To put more workouts on a cycle day, add a workout to the plan, then put it on that day in the schedule editor.
- **Schedule editor** (Edit on the plan's schedule):
  - Weekly and fixed-length plans list the weekdays, each with its workouts as removable chips and a round "+" that adds one; fixed-length plans also set the program length.
  - Rotating plans list the cycle the same way (user's pick): a row per day ("Day 1", "Day 2"…) with removable chips and a "+" that adds a workout the day doesn't already have. "+" on a rest day makes it a workout day, and removing a day's last workout leaves it "Rest". Add workout day and Add rest day add a day at the end. Once the cycle has gone round, a longer cycle can change today and the days after it, so adding then asks first, like a delete (owner's pick). It doesn't ask when today lands on the same day either way.
  - **Reorder** turns the cycle into a drag list where each day can also be deleted, after a confirmation (every later date then runs a different day). Done returns to the rows.
  - Deleting a workout from the plan takes it off every cycle day it was on. A day left with none becomes a rest day, so the cycle keeps its length and later dates don't move (user's pick).
- **Workout editor:**
  - Exercises show their sets × reps, rest, and progression.
  - The ⋯ menu offers edit sets & reps, swap, superset with next / split up, move up or down, and remove.
- **Sets & reps editor:**
  - A per-set table of reps (a number or a range), effort, and rest, where you can change each set's type and add sets or warm-ups. Rest starts on **Auto** (blank): the set uses the exercise's own rest (below). A rest typed here always wins (user's pick).
  - A shared target weight (Auto by default), applied to every working set, and a shared tempo.
  - The progression rule (none, rep range, or weekly %) and what to do on a miss (repeat, or deload after N misses).
  - It saves with a Save button and warns before you discard unsaved edits.
- **Templates:** category filter chips, then a card per template showing level, days per week, length, and equipment. A template's detail shows its schedule and workouts. **Use this template** copies it into a new plan starting today or next Monday.
  - A program with versions for different numbers of days has a **Days a week** switch above its schedule (user's pick). The week grid and the workouts follow it, and Use this template starts that version.
  - The detail lists the equipment ("Bodyweight" when none is needed) and an "Also needs" line for gear such as a squat rack, a bench, or a pull-up bar.
  - Progression rules read in the user's units, with the step the app actually takes for that equipment ("+5 lb", "+2.5 kg", or "+2 kg" on dumbbells).
- **Exercises:**
  - The library has search and muscle filters, with your custom exercises listed first.
  - Each exercise's detail shows its muscles, when you last did it (with your best set), and which plans use it.
  - The custom exercise form needs only a name. Linking it to a built-in movement groups its stats and inherits form analysis.

**Today screen**

- Today shows the scheduled workout(s) for the selected date, with a calendar wheel at the top for browsing past and future dates.
- When a date has several workouts, Today shows the position and count (for example `Start Workout 1/3`), provides controls to move between them, and allows them to be completed in any order.
- **Layout:**
  - **Calendar:** a **week strip**: seven days, swipe for other weeks, with a Today shortcut. Dots under each day show its workouts:
    - filled green: done
    - filled amber: partial
    - blue ring: planned
    - amber ring: missed
    - gray ring: skipped
  - **Workout cards:** **dark hero cards**, near-black in both themes, with white text and the baby-blue Start button.
  - **Several workouts on one day:** swipe sideways between the cards; page dots and the button label show the position.
  - **Header:** reads **"THURSDAY · UPPER B"**, with "+1" when more workouts are scheduled that day. On rest days it reads "THURSDAY · REST DAY".
  - **Below the cards:** a "Coming up" list of the next few planned workouts. From a past day, it starts with today's.
- **Each card shows** the plan name, a status pill, the workout name, and the estimated time and number of working sets. It lists the exercises with their planned sets × reps; for finished workouts, the top set instead.
- **Buttons by state:**
  - **Planned, missed, or in progress:** Start or Resume. Future workouts get "Start early" instead.
  - **Skipped:** Start anyway.
  - **Done or partial:** volume, time, and PR count, plus View summary, Reopen, and Repeat.

**Missed workouts**

- A missed workout **stays on its original date** and can still be opened and completed from there.
- The app then **asks** whether to push the plan forward, on Today, for the latest missed workout of the past week in an active plan. If the user accepts, the missed workout moves to today and the plan's later workouts move forward by the same number of days, keeping the original spacing and rest days. The plan's other workouts missed that same day are asked about and move with it. Workouts already started or done never move.
  - **Weekly plans** move only within the week the missed workout lands in (user's pick). A workout that would be pushed past the end of the week stays on its day, so the next week is exactly as usual.
  - **Fixed-length programs and rotating cycles** move everything later, so a program ends that many days later.
  - "Keep schedule" hides the question for that workout, and the choice is remembered. The missed workout still opens from its date.
- The shift can be undone in one tap: after a push, the banner reads "Moved… **Undo**" until the end of that day, or until the moved workout is started (user's pick). Undoing puts the unstarted workouts back on their dates. It never leaves a workout on a day that had already passed before the plan had it (one added by an edit after the push is removed instead).
- Pushes are stored with the plan, so they survive plan edits and the calendar filling in ahead. Editing the plan never deletes a missed workout that was pushed, even if its original weekday is no longer in the schedule. The later workouts a push moved weren't missed, so edits rebuild them like any other. Deleting the plan removes them.
- Nothing is ever rescheduled automatically.

**Dates and streaks**

- **History, volume, PRs, and streaks use the date a workout was actually completed.** The scheduled date is kept as metadata for adherence.
- **Weeks start on Monday** by default. Profile → Units & logging switches to Sunday (user's pick), and the weekly streak, Home's week, the Today calendar strip, and the plan week grids all follow it. New plans start "today or at the start of next week".

**Dates and time zones** (G3.7)

- **Two kinds of time.** Calendar dates are local "floating" dates, `YYYY-MM-DD`, with no time zone: scheduled dates, completion dates, weigh-ins, deadlines, plan starts, and push-forward ranges. A Tuesday workout stays on Tuesday wherever you are. Moments (started, completed, created) are UTC timestamps, used for ordering and durations.
- **The completion date is set when you tap Finish:** the phone's local date at that moment, stored with the workout. A workout that runs past midnight counts on the day it finished. Reopening keeps both the moment and the date. Travel never moves a finished workout.
- **Dates from timestamps.** A date taken from a timestamp is always the local date of that moment, never the timestamp's first ten characters (the UTC date, which is a day late on an evening in the Americas).
- **Weeks** are runs of local dates. They start on Monday or Sunday, per the setting. Changing the setting regroups past weeks too.
- **Daylight saving.** Day math works on calendar dates and never adds 24 hours, so a 23- or 25-hour day can't move a date.
- **"Today"** is the phone's current local date. It's checked again at midnight and whenever the app comes back to the foreground. After a trip it follows the new time zone. Nothing is rescheduled automatically.
- **The streak counts consecutive weeks** in which the user hit the week's target. Rest days never break it, and the current week doesn't break it until it ends. A **partial workout counts if it has at least one completed working set**; summaries and adherence stats still mark it as partial.
  - **Week target** (G3.10, user's pick: what's planned that week): the active weekly goal's workouts per week. Without one, the number of workouts the plans scheduled that week, after pushes, whether done, missed or upcoming. With nothing planned (no plan, or between programs), 1.
  - **A finished week keeps its target.** It's stored when the week ends, and before any change that could alter it (goals, plans, pushes, workouts, the week-start setting), so later edits never rewrite a past streak. A reopened workout counts as it was until it's finished or discarded.
  - **Switching the week start** regroups past weeks: each takes the target of the old week it shares most days with, and stays met or not met.
  - Weeks that ended before G3.10 keep the earlier rule: the weekly goal at the time of the update, else 4.

**Session lifecycle**

- Active workouts auto-save and resume where the user left off. Changes are saved half a second after each edit and immediately when the app goes to the background. Reopening the app resumes the workout, including a running rest timer.
- **Skip** lives in a ⋯ menu on the workout card for planned and missed workouts. The same menu offers **Unskip** (user's pick), except when the plan wouldn't put the workout back: a deleted plan, or a paused or archived one from today on. An unskipped workout ahead comes back as the plan has it now, or not at all if the plan has dropped it since. "Start anyway" on a skipped workout turns the skip into the workout.
- **Delete** lives in the workout summary's ⋯ menu, with a confirmation (user's pick). Deleting removes the workout's sets and form recordings, stats recalculate, and its scheduled day goes back to planned or missed.
- **Discarding** an unfinished workout deletes it. Discarding a *reopened* workout restores it exactly as it was.
- Exercises can be skipped, and a workout can be completed as partial.
- **Reopen** resumes the *same* session, for example after an accidental finish or to fix a log. Volume, PRs, and badges recalculate. Until it's finished again, the workout keeps a copy of itself as it was, which every other screen shows. Finish drops the copy, and Discard restores it. Its clock shows how long it took, frozen.
- **Repeat** creates a *new* session with the same exercises, as the original did them: with its swaps and added exercises, without the ones it removed. Planned exercises keep the plan's targets and progression; added ones start from what was done. It is linked to the original and counted separately.
- When a workout finishes, a quick summary appears immediately, including total volume and new PRs.
- **Summary layout:**
  - A **dark hero card** shows "WORKOUT COMPLETE" or "PARTIAL WORKOUT", the name, the date, and the plan, with time, volume, sets, and PR count.
  - Below it, in order:
    1. The "update your plan?" prompt, when the workout differed from the plan. It's offered only while the plan's workout still matches the version the workout was built from, so a missed or in-progress workout done after a plan edit never undoes the edit. An edit that only moved the days still asks.
    2. New PRs, grouped by exercise, each showing its previous value.
    3. A **comparison with the last time** the same workout was done: volume, time, and sets.
    4. Each exercise's best set and how it changed. A change that rounds to zero in the user's unit shows as no change, as on Progress. An exercise done more than once is compared by position with last time's entries, like the PREVIOUS column.
  - Increases show in green. Decreases are neutral, never red. Time changes are always neutral.
- **Celebration:** workouts with new PRs get a 2-second burst of **baby-blue, gold, and white confetti** and a success haptic. It's skipped when celebrations are off or Reduce Motion is on.
- **Viewing later:** the same summary opens from Today's "View summary" for any past workout. Past summaries don't show confetti or the plan prompt.

### 2.6 Workout composition and logging

**Planned workouts**

- A planned workout can include target sets/reps, suggested weight, RPE/RIR, rest duration, tempo, notes, and warm-up guidance. Sets and reps are the primary fields.
- **Warm-up sets can be planned** as well as logged.
- Supersets and circuits are supported. Warm-ups are planned as warm-up sets; a separate warm-up block type isn't used yet.
- **Tempo** uses 4-digit eccentric-pause-concentric-pause notation (for example `3-1-1-0`), with `X` meaning explosive. A tooltip explains the format. Typing "3110" or "3 1 1 0" saves "3-1-1-0"; anything else isn't saved and the field explains why.

**Set model**

Every set has exactly one **kind** and any number of **modifiers**.

| | Values |
| --- | --- |
| Kind | normal, warm-up, drop, timed hold, assisted |
| Modifiers | AMRAP, to failure, shortened partials, lengthened partials |

- Every set requires weight and reps. A timed hold records duration instead of reps. Bodyweight sets only need reps (added weight defaults to none).
- Assisted sets log **assistance** (shown as "−LB"), and assisted machines (pull-up, dip) start their sets as assisted, as does a custom exercise linked to one.
- Optional fields: effort, rest time, tempo, notes, and partial-rep count.
- **Effort** is stored as one internal value (RIR = 10 − RPE) and shown as RPE or RIR according to the user's Settings choice.

**Logging behaviour**

- **Pre-fill:** weight and reps start filled with the plan target, or the progression rule's suggestion. Last session's values appear alongside in muted text. One tap confirms. For a plan workout, "last session" is the last time that same plan workout was done (see Progression).
- **Changes during a workout:** users can add or remove exercises and sets, reorder exercises by dragging, and swap an exercise for an alternative (suggested from the same base movement or muscle group). When the workout finishes, the app offers to **save those changes back to the plan**.
- **Active workout screen layout:**
  - **Opening and minimizing:** it opens as a **full-height sheet**. Swiping it down minimizes it to a **mini bar above the tab bar** showing the name, elapsed time, sets done, and rest remaining; tapping the bar brings the workout back.
  - **Header:** a dark header with minimize, the workout name, elapsed time, sets done out of the total, a thin progress bar, and Finish.
  - **Sets table:** each exercise is a card with a dense set table: SET / PREVIOUS / weight / REPS / check. Tapping a PREVIOUS value copies it into the set. On a bodyweight exercise the copy keeps last time's kind, so assistance stays assistance and added weight stays added weight; a timed hold and a reps set don't copy into each other.
  - **Completed sets:** the row turns **soft green** and the check fills green.
  - **Set detail sheet:** tapping the set number opens a sheet for set type, modifiers, **RPE/RIR**, tempo, partial reps, notes, and deleting the set. Logged extras show as small tags under the row.
  - **Supersets and circuits:** they share one card, with a header explaining the rest and labels such as A1 and A2.
  - **Exercise menu:** the ⋯ menu offers swap, note, skip, reorder, and remove. Exercises with form analysis also get a camera button.
  - **Finishing:** finishing with unlogged sets, or with an exercise skipped, asks before saving the workout as partial. A set can't be completed without weight and reps, and Finish stops at a checked set that has since lost them.
- **New PRs:** a set that beats the exercise's previous best weight or e1RM shows the gold PR badge with a success haptic as soon as it's completed.
  - "Previous best" means everything before the set: earlier workouts and the sets already done in this one. Ramping up 120, then 125, badges both; 115 after 120 badges neither.
  - An exercise's first-ever workout shows no badges, because it sets the baselines (2.7).
  - The badge follows the set's current values: correcting a set's weight or kind adds or removes it.
  - In a reopened workout, only workouts finished before it count as earlier.

**Rest timer**

- Marking a set complete starts its rest timer automatically. The user can pause, extend, skip, or adjust it.
- **In the app:** a **bar docked at the bottom** of the workout shows the countdown with −15 s, +15 s, and Skip, plus a draining progress line. Tapping the bar opens a larger timer sheet with pause/resume and presets. When rest ends, there's a strong haptic and a brief "Rest over" bar. The bar rides above the number pad when it's open.
- **Accurate in the background:** the countdown runs on the clock, so it's right after the app was in the background, the phone was locked, or the app was closed. A rest that ended while the app was away clears quietly on return, with no late buzz (the alarm below already went off).
- **Rest-over alarm** (user's pick: ask at the first rest): a local notification, "Rest over" with what's next, for example "Squat, set 3", or "That was your last set" after the last one. It follows every change to the rest (adjust, pause, skip, finish) and never doubles up. With the app open, only the haptic plays. The first time a rest starts after a completed set, a short sheet offers the alarm once; Allow asks iOS for permission and turns it on. It can be turned off in Profile → Notifications.
- The timer runs as a **Live Activity** on the lock screen and Dynamic Island.
- **Default rest when the plan sets none:** compound 3:00, isolation 1:30, warm-up 1:00. Defaults can be edited in Settings and per exercise, and the app remembers the last value used for each exercise.
  - **Order:** a rest typed in the plan, then the exercise's own rest, then the default for its type. Warm-ups use the warm-up default.
  - **Memory** (user's pick: adjusting teaches it): changing a rest with −15 s, +15 s, or a preset after an exercise's set makes that the exercise's rest, for the rest of this workout and future ones. The exercise's page shows it, lets you set it directly, and has a Reset back to the type default.
- **Supersets and circuits** (user's pick: jump to the next exercise): completing one exercise moves straight to the next with no timer (an optional short transition is allowed). The workout scrolls to that exercise's set and the bar briefly says "Next: Bench Press, set 2".
  - A round is each exercise's set at the same position (warm-ups come before the rounds). The round's rest timer starts once every exercise that has a set in that round has done it, so uneven set counts and doing them out of order both work.

**Progression**

- Each exercise in a plan can have an optional rule, such as "add X lb when all sets hit the top of the rep range" or a fixed weekly percentage for fixed-length programs.
- **What happens after missed target reps is set per rule.** Options include repeating the weight, or suggesting a deload of about 10% after N consecutive misses.
- Progression only ever produces suggestions; the user can always override them.
- **What it builds on** (user's pick: the same plan workout): the last time this plan workout was done, so a heavy day and a light day progress separately. If it hasn't been done yet, the exercise's last time anywhere. The PREVIOUS column shows the same workout.
- **Which sets count:** completed working sets (normal and assisted), each judged against the plan's rep target for that set. Warm-ups, drop sets, and timed holds never count.
  - **Top:** every working set done, each at the top of its range.
  - **Miss** (user's pick: below the bottom): any set below the bottom of its range, for example fewer than 8 reps for 8–12. Getting 9–11 isn't a miss: the weight stays and you push for reps. When the last time came from another workout, a miss is judged against that workout's own targets.
- **Rep range:** hitting the top adds the rule's weight. Anything else keeps the weight, and a miss follows the miss setting.
- **Weekly %** (user's pick: what you lifted): the first workout of a new week adds the percent to last time's weight, when every set was done with no miss. Weeks are the program's weeks in a fixed-length plan, otherwise calendar weeks. A program workout from the calendar is in the week the plan first put it in, so one pushed or done late keeps its week. A gap of several weeks still adds only one step.
- **Misses:** "Repeat weight" keeps it. "Deload" counts misses in a row at the same weight, and after N it drops the weight by its percent. A new weight starts a fresh count.
- **Rounding:** suggestions round to the exercise's increment (below) and always move at least one increment from the weight lifted, so light dumbbells still progress and a deload always drops. Never below zero.
- **Assisted exercises** progress by taking off assistance, and a deload adds assistance; percentages apply to the assistance. Bodyweight exercises progress the added weight.
- **A typed target weight** in the plan turns the rule's suggestions off; Auto uses them.
- **Reps** start at the bottom of the range after the rule moves the weight. Otherwise they start at last time's reps, kept inside the range.
- **Reason line** (user's pick): when the rule moved the weight, or held it after a miss, a short line under the exercise's target says why, for example "+5 lb · every set hit 12 last time", "−10% · 3 misses in a row at 205", or "Same weight · 2 of 3 misses before a deload". Increases are green; deloads and holds are neutral. Tapping an increase or a deload offers **Use last time's weight**, which puts back the sets you haven't done or changed yourself.

**Rounding**

- Suggested weights round to **per-equipment increments**. Defaults: barbell 5 lb / 2.5 kg, dumbbell 5 lb / 2 kg, machine 5 lb / 2.5 kg, cable 5 lb / 2.5 kg, kettlebell 5 lb / 4 kg. Equipment without its own increment (added bodyweight load, bands, other implements) uses the barbell increment.
- Users can set **custom increments**, for example for microplates.
- Logged weights accept decimals.

**Exercise library**

- **278 built-in exercises** (user's pick: the full gym plus Olympic lifts and strongman), each with a stable ID. G3.13 added 8 for the starter programs: Bulgarian Split Squat (bodyweight), Cossack Squat, Deep Squat Hold, Burpee, Thruster (Dumbbell), Box Jump, Broad Jump, and Lateral Bound. They live in `client/src/data/content/exercises.ts`.
- Names read **"Movement (Equipment)"**, for example "Bench Press (Dumbbell)", so variations sort together (user's pick). Search matches words in any order, plus nicknames ("RDL", "OHP") and gym shorthand ("db", "kb").
- Variations link to their family's main movement (for example Pause Squat → Back Squat), which drives swap suggestions.
- Form analysis is flagged only on the verified variations in 2.8.
- How-to instructions are added later, together with demonstration media (user's pick).
- Custom exercises are available from day one. Only the name is required; equipment, muscle groups, instructions, and demonstration media/link are optional.
- A custom exercise can **link to a built-in base movement** (for example "My Safety Bar Squat" → Squat). Linking makes it eligible for form analysis, and its history lists the other logged exercises of that movement. Each keeps its own numbers: a safety-bar squat's e1RM isn't a back squat's (user's pick).
- History is tied to exercise IDs, so **renaming never breaks history**.

**Bodyweight and effective load**

- Bodyweight is entered manually.
- The set sheet's **Counted load** shows what a bodyweight set counts as and lets the user override it.
- For bodyweight movements, the user logs reps plus any added load.
- Effective load = the most recent bodyweight + added load. Assisted sets use bodyweight − assistance. Users can override the calculated load.
- The **bodyweight value used is saved with each set** when it is completed, so later bodyweight edits never rewrite history.
- The app **asks for bodyweight right away on first sign-in** (the first screen, before the optional setup questions) and **never asks again** (user's call). Bodyweight can always be added from **Profile → Bodyweight** or Progress. Without a weigh-in, a bodyweight set records reps + added load only and is left out of effective-load volume. It is **not back-filled** later.

### 2.7 Calculations and records

**Which sets count**

| Set type | Volume | PRs | e1RM |
| --- | --- | --- | --- |
| Warm-up | No | No | No |
| Working set | Yes | Yes | Yes |
| Partial-rep set (shortened/lengthened) | Yes | No | No |
| Timed hold | No | Own "longest hold" PR | No |

- Only **completed** sets count. Skipping an exercise skips what's left of it: sets already completed in it still count (G3.6 decision).
- A **working set** is any set that isn't a warm-up, timed holds included. A finished workout counts toward streaks and workout totals only if it has at least one completed working set.
- "Sets" on the summary and Today cards counts working sets.
- **Volume** = reps × effective load. It's never negative: assistance above bodyweight counts as zero.
- **e1RM** uses **Epley**, weight × (1 + reps/30), and is calculated only for sets of **12 reps or fewer**. A single rep is its own 1RM.
- Effective load is read from what was logged with the set, so changing a custom exercise's "Counts bodyweight" setting later never rewrites its history. A counted-load override only applies to bodyweight sets.

**PR types**

- Heaviest weight
- Most reps at a given weight
- Estimated 1RM
- Highest volume
- Longest weekly streak
- Longest timed hold

**How records are set** (G3.6 decisions)

- An exercise's **first workout sets its baselines**. Records come from beating them later.
- A workout makes **at most one record per exercise and type** (per weight, for most reps), with its best set compared against the best from *before* the workout. Ramping 102.5 → 105 → 107.5 past a best of 100 is one "heaviest weight: 107.5 (was 100)".
- PR counts (summary, Today, Profile) count these records.
- **Highest volume** is the exercise's total for the whole workout, across every block it appears in. It uses PR-eligible sets, so partial-rep sets are left out, following the table. Session volume stats still include partial-rep sets.
- **Bodyweight lifts:** heaviest weight and most reps at a weight compare the **added weight**, and less assistance counts as heavier. A weigh-in alone therefore never makes a record. They show as "+20 lb", "Bodyweight", or "−20 lb". e1RM and volume use effective load.
- Weights within 0.05 kg of each other are the same weight, so switching between kg and lb never makes a record.
- **Longest weekly streak** is account-wide. The first streak is the baseline. A later streak that outlasts the longest before it is a record. The record grows week by week as that streak continues, and it shows in Recent wins and on Profile.
- Badges are dated by when they were reached. For example, the 4-week streak badge is dated by the workout that completed the 4th week, so later workouts don't move it. The badge catalog is in 2.9.

Editing, deleting, or reopening a workout recalculates the affected PRs, volume, badges, and goals.
- Finishing a **reopened** workout celebrates only records the edit actually created, and never shows the "update your plan?" prompt.
- Data refreshes after every change that affects it: workouts, goals, custom exercises, and the date changing while the app is open.

### 2.8 Form analysis

**Scope**

- Camera analysis is always optional and can be used for as many or as few sets as the user chooses.
- Analysis runs **entirely on-device**: video and pose data never leave the phone.
- **Recording is in-app only.** Importing video from the camera roll is not supported in V1.
- Recordings have **no sound**, so the app asks only for the camera (owner's pick). The camera prompt reads: "The camera records your sets so the app can check your form. Videos stay on this phone."

**V1 verified movement families** (lower body only)

| Family | Variations | Angles measured |
| --- | --- | --- |
| Squats | back, front, goblet, deep | hip, knee, ankle/shin |
| Lunges / split squats | split squat, Bulgarian split squat, forward/reverse lunge | hip, knee, ankle/shin |
| Deadlifts / RDLs | conventional, trap-bar, RDL, stiff-leg | hip, knee, shin |
| Calf raises | standing, seated | ankle |

Sumo deadlifts are excluded because they are hard to read from a side view.

**Capture flow**

1. The user chooses to record a specific set.
2. A setup guide helps place the phone side-on and suggests portrait or landscape per movement; **both orientations are supported**.
3. If the side angle, lighting, distance, or body visibility is poor, the app **warns but still allows recording**. Low-confidence reps and angles are flagged in the report and left out of trends.
4. Recording starts after a **countdown** (5-10 seconds, configurable). It **stops automatically** after the user stays out of the start position for a few seconds or leaves the frame. A manual Stop is always available.
5. During the set, the screen shows framing guidance and a **live rep count** only. There are no corrective cues mid-set.
6. The detected rep count **pre-fills the set's reps**, and the user confirms or corrects them before completing the set.

**Report**

- The report attaches to both the set/workout and the exercise.
- It includes:
  - annotated replay
  - joint angles
  - a rep-by-rep breakdown
  - angle and range-of-motion trends
  - comparisons with earlier recordings
  - technique observations
- **Comparisons** default to the two most recent earlier recordings of the same exercise. A "choose another" list offers any earlier recording that still has metrics.
- **Self-comparison over scoring.** A standard movement model defines what is measured, and reports focus on the user's own change over time, especially week to week. Changes smaller than about 5° are reported as "no meaningful change."
- **Suggestions are observations plus neutral, educational cues** drawn from a fixed rule library the developer reviews. Example: "Depth on reps 4-6 was 12° shallower than reps 1-3 and last week. Some lifters find a slower descent helps keep depth consistent."
- Reports **contain no pain or injury language in V1.** A static notice reads: "Educational, not medical advice. Stop if you feel pain."
- Reports never diagnose injuries or prescribe treatment or rehabilitation.

**Form screens layout**

- **Setup** (user's pick: live preview + checklist):
  - The full-screen camera view has a dashed body outline to stand inside, and live check pills for side view, full body, and lighting.
  - A movement-specific orientation tip (for example, landscape for deadlifts and lunges).
  - A 5 s or 10 s countdown, then **Start recording**.
  - Warnings explain that recording still works and unclear reps get flagged.
  - The **?** button opens placement tips: side-on at hip height, about 3 m back, face the light, nobody else in frame.
- **Recording:**
  - A big countdown, then REC with elapsed time, a framing status pill, and a **large live rep counter** with a tap per rep.
  - There are no corrective cues during the set.
  - It stops automatically about 2 seconds after the last rep, or with the Stop button.
- **Analyzing:** an on-device analysis progress list, with "Your video never leaves this device."
- **Review:** confirm or correct the rep count, which fills in the set's reps. Shows the quality summary and the comparison used, plus **Save reps to set**, **View report**, and **Discard**.
- **Report** (user's pick: summary first):
  1. A summary card: average bottom angle of the primary joint, the change vs the comparison (under 5° shows as "no meaningful change"), range of motion, reps (and how many were unclear), time per rep, and framing quality.
  2. The comparison picker: the last two recordings, **Older…**, or None.
  3. The **annotated replay**: the skeleton with the live angle and rep markers, or a "Video deleted, metrics kept" state.
  4. **Dots per rep vs comparison** (user's pick): newest shade strongest, unclear reps as hollow rings, tap a rep to compare.
  5. Depth over time.
  6. A rep-by-rep table.
  7. "What changed": observations with neutral cues.
  8. The educational notice.

  The ⋯ menu offers Export video, Delete video (keep metrics), and Delete report.
- **Where reports open from:** Home form wins, and exercise history (Progress → exercise → Form recordings).
- **Older phones:** below iPhone 12, the camera button is hidden and setup explains why.

**Video lifecycle**

- Raw video is recorded only when the user starts a recording and is stored on the device.
- Videos can be **exported to Photos/Files** per set. There is **no app-cloud video backup**.
- **Deleting a video keeps the metrics** (angles, rep breakdown, and trend points, which sync), but removes the video and annotated replay.
- A separate **Delete report** action removes everything.
- Workout data, plans, analytics, and form metrics sync across devices; raw video does not.

### 2.9 Home, goals, and achievements

**Navigation:** `Today | Plans | Home | Progress | Profile` (five tabs, Home in the center).

- **Home** is a personal dashboard, not a dense analytics view. Top to bottom:
  1. **Weekly snapshot:** workouts done vs planned, plus the current week streak.
  2. Active goals.
  3. Recent PRs and form improvements.
  4. Badges.

  The AI chat entry point is added to Home in the chat release.
- **Home layout:**
  - **Weekly snapshot:** a **dark hero card** with a ring for workouts done against the weekly target and the 🔥 week streak.
    - A message says how many workouts remain this week to keep or start the streak.
    - A small caption says where the week's target comes from: "Weekly goal: 4", "3 planned this week", or "Nothing planned this week".
    - A Mon–Sun row of status dots shows the week, with today underlined.
    - Tapping the card opens Today.
  - **Goals:** each goal has a **progress bar**, current vs target, and days left.
    - Goals with a deadline also get an **On track / Behind pace** tag. Pace is compared with a straight line from the goal's progress when the deadline was set to 100% at the deadline, with 5% slack. A goal with no starting value yet (no lift logged, no weigh-in or recording since it was set) shows no pace until it has one.
    - Past its deadline without being reached, the tag reads **Deadline passed** (neutral) and days left are hidden. Reaching it later still counts.
    - **Reached goals** (G3.10, user's pick: celebrate, then archive) show a check and "Reached Oct 27" for 7 days, then move to **Completed goals**, a row at the bottom of the Goals card that opens the list. Tapping a completed goal offers Delete. A goal stays reached even if you dip later.
    - Tapping a goal offers Edit or Delete.
  - **Recent wins:** **one mixed feed** from the last 3 weeks of PRs (one line per exercise per workout), form improvements of 5° or more, badges earned, and goals reached. Goals reached, form wins and badges always make the list (goals first); minor PRs are dropped first.
  - **Badges:** a row of **earned** gold medallions, plus **"Next up"** badges shown dimmed with progress rings. Next up shows the lowest unearned step of each ladder that has some progress (so never a lift you haven't logged), nearest to done first. Tapping a badge opens its detail sheet: how to earn it, progress or the date earned, and the ladder's next step.
- **Goal form:**
  - Type: Lift, Frequency, Weight, or Form, each with its own fields and an optional deadline of 4, 8, or 12 weeks.
  - The goal title is generated automatically.
  - A frequency (weekly) goal also sets the weekly streak target, until it moves to Completed goals.
  - Lift goals show the best in the last 12 weeks, and say when the target is already within it.
  - On a bodyweight exercise the field is **Added weight** (0 means bodyweight only), or **Assistance** on an assisted machine, and there's no e1RM option for a new goal.
  - Changing a goal's type, exercise or joint starts it over today; changing only the target keeps its date. Giving a weekly goal a new deadline starts it over today, and the form says so. Adding or changing a deadline on another goal starts its pace line today.
- **Goal types** (rules as of G3.10):
  - **Lift target** (X × Y reps, or an e1RM target): measured from when the goal was set. The start is the best in the 12 weeks before, else the first value after, and only a workout finished after the goal was set can reach it. Bodyweight exercises compare the added weight, like records.
  - **Frequency** (N workouts per week): without a deadline it shows this week. With one (user's pick: total by the deadline), "4× a week for 8 weeks" means 32 workouts counted from when it was set, so an extra workout makes up for a short week. It's reached at the total.
  - **Bodyweight target:** the start is the weigh-in when the goal was set, else the first one after; until then there's no progress. Lose or gain comes from start vs target.
  - **Form / range of motion** (for example reaching a squat depth angle): read from the newest recording with a trusted angle for that joint. Knee and hip goals aim deeper (smaller), ankle goals higher (larger). Without a recording when it was set, the first recording after is the start.

  Each goal has an **optional deadline** with a pace indicator. A goal is reached the first time its target is met after it was set; the workout summary, the weigh-in, or the form report then says "Goal reached".
- **Badges** (G3.10, user's pick: full ladders, 50 badges). They're worked out from history, never stored, and dated by the workout, record or report that reached them. Where lb and kg differ, kg is in brackets.
  - **Milestones:** First Rep (first workout); 10, 25, 50, 100, 250 and 500 Workouts; volume: 100K Club, Quarter Million, Half a Million, Millionaire and 2.5 Million lb (50K Club, 100K Club, Quarter Million, Half a Million and Millionaire kg).
  - **Strength:**
    - Plates, for one working set of that exact lift: 1, 2 and 3-Plate Bench; 1 to 4-Plate Squat; 2 to 5-Plate Deadlift; 1-Plate Press. The steps are 135, 225, 315, 405 and 495 lb (60, 100, 140, 180 and 220 kg).
    - Bodyweight ratio: Bodyweight Bench and 1.5× Bodyweight Bench, 1.5× and 2× Bodyweight Squat, 2× and 2.5× Bodyweight Deadlift. Bodyweight is the set's own, else the latest weigh-in by that day.
    - PRs set: 10, 50, 100 and 250 PRs (records; streak records don't count).
  - **Consistency:** 4, 8, 12, 26 and 52-Week Streak. Perfect Week: every workout scheduled in a week done (a workout pushed out, or deleted with its plan after its day had passed, still counts as missed). Program Complete: a fixed-length program with at least 3 in 4 of its workouts done, earned from its final week.
  - **Form:** Camera Ready (first analysis), Film Study (10 recordings), Director's Cut (50); Squat, Deadlift, Lunge and Calf Raise Study (10 recordings of one movement); 5° and 10° More Range than your first recording of a lift and joint (deeper for knees and hips, higher for ankles).
  - Thresholds are round numbers in each unit, so switching units can move a badge across one. The artwork is the category medallion.
- **Profile** owns account, settings, data export, deletion, and (later) subscriptions.
- **Profile layout** (user's picks):
  - An **account card** with an initial avatar, name, sign-in method, and **lifetime stats**: workouts, current streak, and PRs set.
  - Then Appearance (System / Light / Dark), and **grouped settings pages** like iOS Settings:
    - **Units & logging:** lb/kg, which also resets rounding to that unit's defaults; RPE or RIR; per-equipment rounding increments, decimals allowed.
    - **Workout defaults:** rest for compound, isolation, and warm-up sets, in 15-second steps; the haptics and PR-celebration toggles.
    - **Notifications:** five opt-in categories, a reminder time, the weekly summary day and time, and quiet hours with start and end times. A rest timer still alerts during quiet hours. Captions say which week the summary covers and when the reminder time falls in quiet hours, and See latest summary opens Your week (2.11). Form analysis ready reads "Comes with form analysis in a later update" and isn't counted in the row's "N on".
    - **Privacy & security:**
      - The Face ID lock confirms with a real Face ID prompt when you turn it on, and locks after Immediately, 5 min, or 1 hour.
      - The anonymous usage data toggle.
      - A note that videos never leave the phone.
    - **Data & account:**
      - **Workouts as CSV** (one row per logged set) and **Everything as JSON**, both through the iOS share sheet.
      - Sign-in method and sign out.
      - Delete account, with a timeline of what happens when (right away, 7-day restore window, permanent deletion, backups within 30 days) and typing DELETE to confirm.
    - **About:** version, legal links, and the not-medical-advice line.

### 2.10 Progress analytics

- **Key exercises (automatic analytics):** pinned exercises first, then automatic picks, up to 6 cards in total. Pins are never dropped to make room.
  - Squat, Bench, and Deadlift are pinned by default but **show only once they're logged** (user's pick). An exercise the user pins always shows, with "Not logged yet" until it's logged.
  - **Automatic picks need an e1RM** (user's pick): lifts with e1RM data in the last 8 weeks, compound lifts first, then by how often they're logged, ties to the most recently logged. A lift with nothing in the selected range is left out.
  - Each card shows the latest e1RM of all time, its change, and a sparkline for the range. A pinned exercise without e1RM data shows its own best metric instead, labelled ("Top set", "Longest hold").
  - Long-press a card to pin or unpin it, or to open its history. A pinned exercise that's deleted drops out of the pins.
  - With no cards, one "Nothing to chart yet" empty state shows.
- **The change line** (Key cards and the graph readout) compares the latest value with the most recent session at least 28 days before it: "+5 kg since Oct 1". A change that rounds to zero reads "No change", in neutral.
  - "Last logged <date>" when the exercise was last logged more than 28 days before today. "First logged <date>" when nothing is 28 days older.
  - When the exercise is recent but the metric isn't (for example, only sets over 12 reps lately): "Last e1RM <date>". When the exercise was logged before the metric's first value: "First e1RM <date>".
- **Custom graphs (Your graphs):** the user picks an exercise and a metric. The list starts empty. Several graphs show as compact sparkline cards; tapping one opens the full graph, and swiping left or right moves between them. Removing a graph asks first. A graph whose exercise was deleted reads "Deleted exercise", with Remove.
- **Metrics:** e1RM, Top set, Volume, Reps, Sets, and Longest hold. Only metrics that fit the exercise are offered: rep sets give e1RM, Top set, Volume, and Reps; timed holds give Longest hold; Sets always fits. A metric that fits but has no data says why: "Logged without a weigh-in", "Only sets of 12 reps or fewer", "Partial-rep sets don't count", or "Warm-ups don't count".
  - Values are counted by the 2.7 rules. e1RM uses working sets of 12 reps or fewer on effective load. Top set is the heaviest working set as records compare it. Volume is reps × effective load. Partial-rep sets don't count toward e1RM or Top set.
  - **Top set on bodyweight and assisted lifts is the added weight** ("+20 lb", "Bodyweight", "−20 lb"), as records show it, so a weigh-in never moves it.
  - Top set shows one decimal, dropping a trailing ".0". e1RM and volume are whole numbers.
- **One point per finished workout**, in the order they were finished; two workouts on the same day are two points. A reopened workout shows as it was before the reopen until it's finished again.
- **Dates** show the year when it isn't the current year, in text and for VoiceOver.
- **Progress layout:** **one scrolling page**. A row of range chips at the top (1M / 3M / 6M / 1Y / All, default 3M) scopes everything below it. Then, in order:
  1. **Key exercises:** **full-width cards** (above).
  2. **Your graphs:** custom exercise × metric graphs. "New" opens the builder. It lists logged exercises first ("12 workouts · last Oct 20") and offers only metrics that fit; for a graph that already exists it offers "Open graph".
  3. **Bodyweight:** a card with the 7-day trend at the latest weigh-in and its change in the range, in neutral grey. It reads "Last weigh-in <date>" when the latest is more than 7 days old.
  4. **All exercises:** every exercise logged, all time, last logged first. The page shows the 8 most recent, and "Show all" opens the full list.
  - Each section loads on its own, so one failed read doesn't blank the page.
- **Graph screen:**
  - A big readout of the latest value (all time) and its change. A horizontal drag across the chart scrubs it, and the readout follows; a vertical drag scrolls the page.
  - Gaps of more than 28 days between points draw as a dashed, faded line. 1Y and All label months and years. Axis labels never repeat.
  - "Nothing in this range", with **Show all time**, when the range has no points.
  - A table of every session underneath, which also serves as the chart's accessible view. Tapping a row opens that workout's summary.
  - From Key exercises: chips to switch the metric, and **Add to Your graphs**.
  - From Your graphs: swipe between graphs, or remove one.
  - The header's pin button pins or unpins the exercise.
- **Exercise history:**
  - A records card: heaviest weight, most reps at the heaviest weight, e1RM, best session volume, and longest hold. When partial-rep sets were logged, a note says they don't count toward records.
  - Every finished session with a working set of the exercise, grouped by month. Every set is listed, with warm-ups dimmed and markers for drop sets, partial-rep sets, and AMRAP sets. Each session shows its top set (or longest hold), and a star when it set a record the card lists.
  - Tapping a session opens its workout summary.
  - **Variations stay separate** (user's pick): the history lists the other logged exercises of the same base movement, each with its own numbers and its own history.
- **Bodyweight screen:**
  - **Weigh-ins as dots plus a 7-day trend line**, with a legend. **The trend line breaks where weigh-ins are more than 7 days apart** (user's pick) instead of drawing through the gap. No value is labelled "Best".
  - Lowest, highest, and average for the range.
  - The full log. Tapping an entry opens it to fix its weight or date; a long press deletes it.
- **Log weight:** **Today, Yesterday, or any earlier date** (user's pick). There's one entry per day: logging on a day that has one replaces it, and moving a weigh-in onto such a day asks first. Fixing a weigh-in dated after today (after a time-zone change) keeps its date unless the user picks another.
  - **Typo guard** (user's pick): Save is off outside 25–350 kg (55–770 lb), and the reason shows under the field. A weight more than 10% from the nearest earlier weigh-in asks "Save anyway?". The onboarding weigh-in uses the same range.
- **Storage:** pinned exercises and saved graphs are saved with the preferences, so they're in the JSON export and reset with the data. The selected range is on-device UI state.

### 2.11 Notifications

**Types**

- planned-workout reminders
- rest-timer alarms
- missed-workout prompts
- weekly summary
- form-analysis-complete alerts (with form analysis, G4.5; the setting is saved but nothing is sent yet)

**Behaviour**

- **All are opt-in** (off until turned on) and set in Profile → Notifications: one reminder time, the weekly summary's day and time, and quiet hours.
- **Permission timing:** the app asks the first time it's relevant (the first rest timer, the first plan scheduled, or turning a type on in Settings), after a short explanation screen. It never asks at launch.
  - **First plan scheduled** (user's pick): once per phone, after the first active plan is saved (Start this plan in onboarding, Use this template, Create, or Resume plan), a sheet offers three switches, Workout reminders, Missed workout, and Weekly summary, all on, and one "Turn on notifications" button. It waits until onboarding and the tour are finished, and never shows during a workout or at launch. It's skipped when iOS already said no or one of the three is already on.
  - Saying no at the iOS prompt shows a message. When iOS has notifications off, Profile → Notifications says so with Open Settings, and the Profile row reads "Off in iOS".
- **Workout reminders** (user's pick: follow my plans): one at the reminder time (default 5:00 PM) on every day with an unstarted workout from an active plan, for the next 14 days. "Lower A today" / "Upper / Lower Strength · about 60 min"; the minutes are left out when any workout has no estimate.
  - **Several workouts on one day** get one reminder naming them: "Upper A and Calves & Core today", or "Upper A +2 today" when that's long, with "2 workouts · about 85 min". Once one is done, it names only the rest.
  - Workouts have dates, not times of day, so there's no "starts in 30 min".
- **Missed-workout prompt** (user's pick): at 9:00 AM the morning after a training day whose workouts weren't started. "You missed Lower A yesterday" / "Move it to today or keep your schedule. Tap to choose." The time is fixed, not a setting.
  - Tapping it opens Today, where the push-forward question shows. Nothing moves by itself (2.5).
  - Only one is pending at a time: the earliest unanswered miss whose prompt is still ahead. It's cancelled once that miss is answered on Today (pushed, kept with Keep schedule, started, or skipped).
- **Weekly summary:** Sunday 7:00 PM by default. The day can be Sunday or Monday, at any time. It covers the week that ends on that day, so far, or else the week before, and Settings says which ("Covers Mon–Sun, this week so far"). It's computed on-device, and the next two are scheduled.
  - The text: "4 of 5 workouts · 38,450 lb · 3 PRs. 6-week streak." With a streak at risk: "One more today keeps your 5-week streak." The wording stays neutral when the target is missed, with no emoji. It isn't sent when nothing was planned, nothing was done, and no streak is at stake.
  - **Tapping it opens Your week** (user's pick: a dark top card like the workout summary's): the done/target ring, the streak, and four tiles (Workouts, Volume, Working sets, PRs); then the week's day dots, the workouts, PRs, and form highlights (hidden when empty). It's worked out when opened, so it's never stale. It also opens from Profile → Notifications → See latest summary.
  - The counting matches Home (2.7, 2.9).
- **Kept up to date:** reminders and prompts are planned again after every change: starting, finishing, skipping, or pushing a workout; editing, pausing, or deleting a plan; Erase all data and Load sample data; a setting; a new day; every return to the app; and sign-out, which cancels and clears them. Delivered reminders for workouts that are settled, or for a day that's passed, are cleared from Notification Center.
- **Quiet hours** apply to everything except the rest alarm. Notifications wait until quiet hours end. A reminder or missed prompt that would wait into the next day is dropped instead ("Lower A today" would be wrong), and Settings says so under the reminder time.
- **While the app is open:** reminders and missed prompts show as a banner with sound, except on Today or during a workout, where they go to Notification Center silently. The summary shows as a banner without sound. The rest alarm only plays the haptic (2.6). No notification sets a badge.
- **Lock-screen content shows workout details**, for example "Leg Day today" or "Rest over - Set 3 of Squat". On the lock screen, reminders and missed prompts play the default sound and the summary is silent. The iOS "Show Previews" setting is respected.
- **Times and time zones:** each notification is set for a moment worked out from the phone's local date and time, so daylight saving time is handled. After a trip to another time zone, they follow the old one until the app is opened.
- **All local in V1.** Push needs the Phase 4 build and the Phase 5 server.

### 2.12 Offline and sync

**What works offline**

A **whole gym session** works without signal:

- today's and upcoming workouts
- active logging and the rest timer
- camera recording and analysis
- the workout summary
- recent history for "last time" values

Plan editing and full Progress graphs may need a connection.

**Sync design**

- Client-generated IDs.
- A local outbox; changes sync when the connection returns.
- **Conflicts: the most recent write wins per set or field record**, and sets added on different devices are all kept.
- Performance and ease of use take priority over exhaustive offline support.

### 2.13 Visual design system

| Token | Value |
| --- | --- |
| Primary accent | **#89CFF0** (classic baby blue); buttons use dark text **#0B1520** on accent fills |
| Light theme | background **#F2F4F7**, **white #FFFFFF cards**, dark header and tab bar **#0B0F14** |
| Dark theme | background **#0B0D10**, cards **#171A1F**, primary text **#F5F7FA**, secondary text **#9AA4AF** |
| Typography | **SF Pro** (system font), with full Dynamic Type support |
| Icons | **SF Symbols** (an Android/web fallback set is needed later) |
| Shape | **Rounded, 12-16px** corners, pill buttons |
| Accent text | Baby blue is too pale for text on light surfaces (1.7:1), so accent-colored text uses **#1A6FA3** in the light theme and #89CFF0 in the dark theme |
| Status colors | **Classic set**. Fills: success **#0CA30C**, warning **#FAB219**, error **#D03B3B** (light) / #E66767 (dark). Light-theme text shades: #006300, #8A5A00, #B02A2A. Always shown with an icon and a label |
| Destructive buttons | **#D03B3B** with white text |
| Personal records | **Gold #F5B400** with dark text #0B1520 |
| Chart main color | **Sky blue**: #1E86C1 (light), #3A9AD6 (dark) |
| Recording comparisons | **Shades of one blue**, newest strongest: #155E8C / #1E86C1 / #72B3DC (light), #89CFF0 / #3A9AD6 / #1A6FA3 (dark) |
| Disabled controls | 40% opacity of the normal control |
| Component styles | Secondary buttons: **pale baby-blue fill with blue text**. Steppers: **round − and + buttons either side of the value**. Selected chips: **solid baby blue**. Text fields: **light gray fill, border only on focus or error** |

All token values live in `client/src/theme/tokens.ts`. Every text and background pair passes WCAG AA in both themes, and the chart palettes pass colorblind-separation checks against the app's card colors.

- **Active workout layout:** **dense table rows** in the Strong/Hevy style. Each set row shows set, previous, weight, reps, and a complete check. A camera button and a menu sit in the exercise header.
- **Feedback:** a light haptic on set complete and a stronger one when the timer ends. A brief animated badge appears on a PR, and confetti only when a workout with PRs finishes. Both can be toggled off in Settings; with PR celebrations off, the badge still shows, without the animation or the success haptic.
- **Overall style:** athletic and high-contrast, with dark persistent header and navigation, baby-blue primary buttons and active navigation, and high-energy exercise cards.
- **Voice and copy:** plain and short. No emoji, no hype, no guilt, and neutral wording on misses. No pain, injury, or medical claims, and no brand or trademarked names. Units follow Settings. Content and explanatory text use no "!"; the rest-over bar and a new personal record are the only exclamations. `validateTemplates` checks the starter content against these rules.
- **iPad layout:** the user picked **two-column dashboards**. A screen counts as wide at **700 pt** or more, which covers every iPad including the iPad mini in portrait.
  - **Dashboards** (Today, Home, Progress, Plans, Profile) use two columns, up to 1120 pt wide:
    - **Today:** the week strip spans the top; the day's workouts are on the left, with Coming up beside them.
    - **Home:** this week and goals on the left; recent wins and badges on the right.
    - **Progress:** key exercises on the left; your graphs, bodyweight, and all exercises on the right.
    - **Plans:** plan and template cards two per row. The exercise library stays one readable column.
    - **Profile:** account and appearance on the left; settings on the right.
  - **Detail screens and forms** (plan editor, history, graphs, settings pages, sign-in, the active workout, the summary, the form report) stay one centered column, up to 720 pt wide.
  - **Sheets** become iPad's centered cards automatically.
  - On iPhone nothing changes: the right column's sections follow the left column's.
- **Large text (Dynamic Type):** the user picked **scale fully, reflow rows**.
  - Text grows with the iOS setting, up to how far iOS's own text styles grow: body text fully, big titles less.
  - At accessibility sizes, rows such as "title … value" and "label + stepper" stack, segmented controls become a vertical list, and sheets open full height.
  - Dense spots grow only to **1.5×**: set-table numbers, the week strip, badges, and camera overlays.
  - The workout set table stays **one row per set**. From about 1.3×, "previous" moves to a second line under the inputs.
- **Motion:** the user picked:
  - When a set completes, **the check pops and the row's green tint fades in**.
  - Tappable cards **shrink slightly (97%)** while pressed; list rows keep the iOS gray highlight.
  - The rest timer and the in-progress workout bar slide in.
  - With Reduce Motion on, cards dim instead and nothing moves.
- **Contrast fixes (user's picks):**
  - Light-mode inputs, chips and segmented controls use a **slightly darker gray** (#E4E7EC), so they show on the gray page. The "border only on focus or error" style stays.
  - Dark-mode hero cards get a **thin blue edge** (#2E4A5C).
  - Selected chips and segments get a **darker blue outline** in light mode.
  - Dark success text is #2DBE2D.
  - Text people need to read never uses the tertiary gray.
- **Screen states:** every screen checks them in the same order: error, then loading, then not found, then empty, then content.
  - **Load error:** "Couldn't load {thing}" / "Your data is still saved on this phone." / Try again.
  - **Not found:** "{Thing} not found" / "It may have been deleted." / Back (or Close in sheets).
  - **Loading:** skeletons shaped like the content.
  - **Failed save:** an error toast, "Couldn't save {thing}. Try again." The screen stays open with the user's input.
  - **Testing:** Profile → Developer → Component gallery has switches that make loads slow or fail, and saves fail.
- **App icon:** the user picked a **black rubber weight plate with a blue color-code stripe** (blue is the competition color for 20 kg plates). It has these details:
  - "45 LB" and "20 KG" stamped into the face, two cut-out grips, and a bolted steel hub.
  - Stopwatch-style ticks around the rim light up in blue for progress.
  - A gold hand points at the latest PR.
  - iOS 18 dark and tinted versions are included.
  - The source art is `client/assets/source/app-icon.svg`.
- **Splash screen:** the user picked **follows the theme**: the plate centered on #F2F4F7 in light mode and #0B0D10 in dark mode, the same as the page background, so nothing flashes on launch. The window behind the app follows the theme too.
- **VoiceOver:**
  - Every control has a spoken label, and steppers, timers and charts are adjustable (swipe up or down).
  - Set completion, rest ending, PRs and form-recording progress are announced.
  - Screen and section titles are headings.

---

## 3. Data Model and Lifecycle Rules

### 3.1 Core entities

All entities below are versioned and use client-generated IDs. Deletions are stored as tombstones so they can sync.

| Area | Entities |
| --- | --- |
| Account | user (via Supabase Auth), preferences (units, effort scale, theme, rounding increments, rest defaults, notification settings), devices, push tokens (only once a server feature needs them; every V1 notification is local), consents, onboarding/tutorial state |
| Exercises | built-in exercise (stable ID), custom exercise (optional base-movement link), aliases |
| Plans | template, user plan (copied from a template, with type weekly/fixed/rotating; a rotating plan's cycle is a list of days, each with its workouts, none on a rest day), plan version, scheduled occurrence |
| Workouts | session, block (single/superset/circuit/warm-up), prescription (target values), logged set (kind + modifiers + actual values + bodyweight snapshot) |
| Body | bodyweight entries |
| Progress | goals, PR records, badges earned, streak state |
| Form | recording (on-device video reference), analysis report (metrics, rep breakdown, confidence, model/rule version), comparisons |

### 3.2 Session states

```
scheduled ──start──▶ in_progress ──finish──▶ completed (full | partial)
    │                    │  ▲                     │
    │                    │  └──────reopen─────────┘   (same session; stats recalculate)
    │                    └─auto-save / resume
    ├──skip──▶ skipped
    └──missed (date passes) ──▶ still openable on original date; app offers plan shift
completed ──repeat──▶ new session (linked to original, counted separately)
any ──delete──▶ tombstone (stats recalculate)
```

### 3.3 Calculation rules

- History, volume, PRs, and streaks use the **completion date**; adherence also uses the **scheduled date**.
- Each set keeps the bodyweight snapshot taken at completion.
- Any edit, delete, or reopen triggers recalculation of the affected PRs, goals, badges, and streak weeks.

---

## 4. Direction & Preferences (Needs Fleshing Out)

- **AI (later release):** contextual assistance is preferred over an isolated chatbot. The first AI release adds the Home chatbot, which covers workout-history questions, form-report explanations, exercise definitions, and general fitness education. It also adds AI plan assistance. Later releases may add swaps in Plans, insight explanations in Progress, load suggestions, weekly AI summaries, recovery-aware guidance, and camera setup coaching.
- **Pain-related language:** the user is fine with wording that movement may help reduce pain when done correctly and without pain. It is **excluded from V1** and needs a bounded content policy and safety review before appearing anywhere (chat or reports).
- **Subscriptions:** planned for the second iteration. The tentative direction is a lower-priced logging/templates tier and a higher-priced AI tier. Nothing about entitlements, pricing, or trials has been decided.
- **Form-calibration test profile:** an athletic test profile (5'10", 6-foot wingspan, 34-inch inseam, 40-inch chest) is for testing and calibration only. It is never a standard for users or movements.

---

## 5. Explicitly Rejected or Deferred Ideas

**Rejected**

- **Guest-first or no-account access:** sign-in is required.
- **Mandatory onboarding or mandatory plan recommendations:** both onboarding and the tutorial are independently optional.
- **Camera analysis for every working set, or video as a requirement:** camera analysis is always opt-in.
- **Live corrective coaching that interrupts a set:** live behavior is framing guidance and rep counting only.
- **A launch catalog that promises verified analysis for every exercise:** V1 offers broad logging plus a tiered, lower-body-first analysis catalog.
- **Cloud video processing:** analysis is fully on-device.
- **Cloud storage of raw videos, default or opt-in:** videos are exported to Photos/Files only.
- **Importing pre-recorded videos for analysis:** not in V1.
- **Medical diagnosis, injury diagnosis, rehabilitation prescriptions, and pain language in V1 reports.**
- **Automatic rescheduling of any kind:** the user always decides whether to shift the plan.
- **One workout per day, or a fixed daily order.**
- **Discarding interrupted workouts, blocking skips, or blocking partial completion.**
- **Permanently locking a completed workout.**
- **Requiring several charts on screen at once on a phone.**
- **System-theme-only behavior.**
- **Treating exhaustive offline operation as more important than responsiveness.**
- **Hand-built password/JWT auth in Flask:** replaced by Supabase Auth.
- **Expo Go / pure managed workflow:** custom development builds are required.
- **MMKV as the primary offline data store:** SQLite is used instead.
- **Branded or licensed third-party programs as templates:** templates are original.

**Deferred**

- Web companion (V1.1+).
- Google sign-in (ships with Android).
- Android release.
- Home AI chatbot and AI plan assistance (first follow-up release); other AI features later still.
- Importing history from Strong/Hevy.
- Apple Watch and home screen widget.
- Subscriptions and paywall (second iteration).
- Nutrition, sleep, recovery, progress photos, and broad body measurements.
- Apple Health / Google Health sync.

---

## 6. Unresolved Gaps & Edge Cases

### Content still to be produced

- ~~**Template catalog**~~: 12 programs drafted in G3.13 (see 2.5 and `CONTENT_REVIEW.md`). Still to do: the developer's approval of each program (`templates/review.ts`), required before release (G6.4).
- ~~**Badge catalog**~~: thresholds and names done in G3.10 (see 2.9). Still to do: artwork beyond the category medallions.
- ~~**Tutorial content**~~: done in G3.13 (see 2.4).
- ~~**Onboarding recommendation rules**~~: done in G3.13 (`rules.ts`, see 2.4).
- **Form rule library:** the full set of observation and cue templates per movement, with reviewed wording.
- ~~**Built-in exercise list**~~: done in G3.2 (270 exercises; 278 since G3.13). Still to do: how-to instructions and demonstration media (G6.3).

### Technical decisions still open

- Local database library: expo-sqlite, op-sqlite, or WatermelonDB.
- Flask hosting vendor, email delivery through Supabase or a custom SMTP provider, environments, CI/CD (for example EAS Build/Submit), secrets management, and the release process.
- Validate the integration of Vision Camera + MediaPipe + Skia + the Live Activity extension in an Expo development build **before building features on top of it** (spike first). The camera half is the G4.2 spike: built, and waiting for the owner's runs. The Live Activity is validated on its own in G4.7 (owner's pick).
- MediaPipe's releases after 1.0.0 are only on Swift Package Manager, since CocoaPods trunk goes read-only in December 2026. Revisit when Expo moves iOS builds to SwiftPM (React Native 0.89 plans it).
- An App Store build may need a microphone purpose string even with no sound recorded, if Apple's check finds VisionCamera's audio code in the binary. Check at G6.3.
- The context mentions a June 2026 full architecture specification that is not in the repository. Confirm that this document now supersedes it.

### Form-analysis engineering

- For each V1 variation, define:
  - landmarks
  - joint and angle definitions
  - rep segmentation
  - range-of-motion rules
  - partial-rep detection
  - confidence thresholds
  - which observation rules apply
- Choose 2D or 3D landmarks, the smoothing method, and how body proportions are handled. The test profile must not become a standard.
- Define the auto-stop details: the timeout length and how the start position is detected.
- Define analysis states (queued, processing, done, failed), retry behaviour, and how report and model versions are tracked.
- Decide how long pose data and annotated replays are kept locally, and how they move to a new device.
- Define behaviour for multiple people in frame, interrupted recordings, low storage, and thermal throttling.

### Sync, notifications, and edge cases

- ~~Time zones and daylight saving time for quiet hours and reminders~~: decided in 2.11 (G3.12). Calendar dates, the week boundary, and DST for the calendar are decided in 2.5 (G3.7).
- ~~Which notifications are local and which are remote~~: all V1 notifications are local (2.11).
- ~~Cancelling and rescheduling reminders when a workout is completed, shifted, or skipped~~: decided in 2.11 (G3.12).
- ~~Notification behaviour on days with several workouts~~: one reminder names them all (2.11).
- Behaviour on logout: what local data is cleared and what happens to unsynced outbox items. (Notifications are cancelled and cleared on sign-out, G3.12.)
- The sync-status UX.
- Behaviour when the user disables or changes biometrics, and when reauthentication is needed for deletion or export.
- Phase 5 sync must skip the outbox while the database holds sample data: Load sample data clears it, but filling the calendar and freezing weeks write sample rows to it again.
- Found in the 2026-11-07 code review and left for now (rare, and they existed before it):
  - Pausing and then resuming a plan drops a pushed missed workout if the plan no longer has its original slot. Two rules meet here: pausing clears upcoming workouts, and edits never delete a pushed workout. Which one wins is still to be decided.
  - A push that kept a done workout whose log is deleted later, followed by another push, can move that workout from one past day to another and leave a later day empty.

### Design system remainder

- Usability guidance for the camera screen (with the real camera in Phase 4).

*Settled in G1.1 and G2.11 (see 2.13): the full color token set, spacing, motion, empty/loading/error states, and the accessibility targets (WCAG AA contrast, VoiceOver, and Dynamic Type at large sizes).*

---

## 7. Acceptance Criteria (V1 Launch Bars)

**Rep counting**

- On a test library of recordings that pass the framing check, **at least 95% of sets are counted exactly right, and none are off by more than 1 rep**.
- Low-confidence sets show a warning instead of a confident wrong number.

**Angle consistency**

- Re-analyzing the same rep, or near-identical reps, gives joint angles **within ±5°**.

**Low-quality video**

- Poor framing, lighting, or visibility always produces a visible warning, and the affected reps are excluded from trends.

**Device support**

- Form analysis is enabled on iPhone 12+ and shows a clear "unavailable" state on older devices.
- Analysis latency, battery, and storage-impact targets are still **to be set** once the technical spike has produced measurements.

**Calculations**

- Automated tests cover volume, e1RM, PR detection, bodyweight snapshots, effective load (added, assisted, overridden), rounding, unit conversion, and recalculation after an edit, delete, or reopen.

**Calendar**

- Tests cover all three plan types, multiple active plans, multi-workout days (cycle days with several workouts too), the missed-workout shift and its undo, completion-date attribution, weekly streaks including partial sessions, and the one-time upgrade of plans stored with the old one-workout-a-day cycle.

**Timers**

- The rest timer and the Live Activity stay accurate when the app is backgrounded or the phone is locked. Superset transition and round rest behave as specified.

**Offline and sync**

- A complete workout session, including recording and analysis, works in airplane mode and syncs correctly afterward.
- Conflicting edits from two devices resolve by the last-write-wins-per-set rule without losing added sets.

**Notifications**

- Permission is requested only at the first relevant moment.
- Quiet hours are respected.
- Reminders cancel or reschedule when a workout is completed or shifted.

**Accessibility**

- WCAG AA contrast in both themes.
- VoiceOver labels on all interactive elements.
- Layouts hold up at large Dynamic Type sizes.

**Safety**

- Form-report text never diagnoses, prescribes, mentions pain or injury, or presents low-confidence inferences as fact.
- Every observation rule is reviewed before launch.
