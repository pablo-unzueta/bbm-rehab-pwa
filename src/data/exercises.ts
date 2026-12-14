import type { ExerciseDef, LoadType, MovementClass, WorkoutLocation } from '../types';

export const LOAD_TYPE_LABELS: Record<LoadType, { short: string; hint: string }> = {
  plates_added: {
    short: 'Plates Added',
    hint: 'Enter total plates loaded (ignore unknown sled weight)',
  },
  db_per_hand: {
    short: 'lb / hand',
    hint: 'Weight of 1 dumbbell (per BBM manual)',
  },
  stack: {
    short: 'Stack / Pin',
    hint: 'Weight shown on machine pin or cable stack',
  },
  bw: {
    short: 'Bodyweight',
    hint: 'Bodyweight only (leave 0 or add optional extra weight)',
  },
  bw_plus: {
    short: 'BW + Plate',
    hint: 'Enter added plate/DB weight (0 = bodyweight only)',
  },
  assisted: {
    short: 'Assist Pin',
    hint: 'Counterweight assistance (lower pin = stronger!)',
  },
};

export const MOVEMENT_CLASS_LABELS: Record<MovementClass, string> = {
  squat: 'Knee-Dominant (Squat)',
  hinge: 'Hip-Hinge (Posterior Chain)',
  horizontal_press: 'Horizontal Press',
  vertical_press: 'Vertical / High-Incline Press',
  upper_back: 'Upper Back Pull',
  spinal_flexion: 'Spinal Flexion (Core)',
  spinal_extension: 'Spinal Extension (Low Back)',
};

export const BUILTIN_EXERCISES: ExerciseDef[] = [
  // === KNEE-DOMINANT / SQUAT LADDER (least -> greatest threat) ===
  {
    id: 'plyo_box_squat_bw',
    name: 'Plyo Box Squat (BW)',
    movementClass: 'squat',
    threatRank: 1,
    loadType: 'bw',
    homeCompatible: true,
    setupCues: [
      'Stand in front of a sturdy plyo box (knee-height or slightly higher for less back flexion) with feet shoulder-width.',
      'Reach arms forward, sit hips back to tap the box lightly without plopping or bouncing.',
      'Pause 1 count with a braced trunk, then stand smoothly through mid-foot.',
    ],
    youtubeQuery: 'bodyweight box squat proper form low back friendly',
  },
  {
    id: 'bw_squat',
    name: 'Bodyweight Squat',
    movementClass: 'squat',
    threatRank: 2,
    loadType: 'bw',
    homeCompatible: true,
    setupCues: [
      'Feet shoulder-width, toes turned slightly out; reach arms forward for balance.',
      'Sit hips down to a pain-free depth without rushing the bottom.',
      'Smooth 2-second lowering, stand tall with controlled breath.',
    ],
    youtubeQuery: 'bodyweight squat proper form low back friendly',
  },
  {
    id: 'leg_extension',
    name: 'Seated Leg Extension',
    movementClass: 'squat',
    threatRank: 3,
    loadType: 'stack',
    setupCues: [
      'Align knee joint with the machine pivot; shin pad rests just above ankles.',
      'Hold side handles to keep hips and low back anchored into the back pad.',
      'Lift smoothly to full extension, pause 1 count, lower under control (2s).',
    ],
    youtubeQuery: 'seated leg extension machine proper setup form',
  },
  {
    id: 'horiz_leg_press',
    name: 'Horizontal / Seated Leg Press',
    movementClass: 'squat',
    threatRank: 4,
    loadType: 'stack',
    setupCues: [
      'Set seat so knees start around 90° without your tailbone peeling off the pad.',
      'Feet mid-plate, shoulder-width; press evenly through full foot.',
      'Stop lowering right before your low back rounds off the seat pad.',
    ],
    youtubeQuery: 'horizontal seated leg press machine form low back',
  },
  {
    id: 'leg_press_45',
    name: '45° Leg Press',
    movementClass: 'squat',
    threatRank: 5,
    loadType: 'plates_added',
    setupCues: [
      'Keep your tailbone and low back glued flat to the pad for the entire rep.',
      'Place feet mid-to-slightly-high on the sled, shoulder-width, toes slightly out.',
      'Lower smoothly (2s) to comfortable depth—never bounce or lock knees hard.',
    ],
    youtubeQuery: '45 degree leg press proper form keep lower back flat',
  },
  {
    id: 'single_leg_press',
    name: 'Single-Leg Leg Press',
    movementClass: 'squat',
    threatRank: 6,
    loadType: 'plates_added',
    setupCues: [
      'Start much lighter than two-leg press; set non-working foot safely on floor or frame.',
      'Align working knee over mid-foot and keep both hips pressed squarely into pad.',
      'Complete all prescribed reps per leg with a smooth 2-second eccentric.',
    ],
    youtubeQuery: 'single leg press machine proper form',
  },
  {
    id: 'goblet_box_squat',
    name: 'Goblet Box Squat (1 DB)',
    movementClass: 'squat',
    threatRank: 7,
    loadType: 'bw_plus',
    homeCompatible: true,
    setupCues: [
      'Hold 1 dumbbell vertically tight against your chest (enter 1 DB weight, or 0 for bodyweight).',
      'Sit hips back under control (2s) until glutes gently tap the plyo box—never bounce or round low back.',
      'Keep chest tall and elbows tucked as you drive smoothly back to standing.',
    ],
    youtubeQuery: 'goblet box squat dumbbell proper form neutral spine',
  },
  {
    id: 'bw_split_squat',
    name: 'Bodyweight Split Squat',
    movementClass: 'squat',
    threatRank: 8,
    loadType: 'bw_plus',
    homeCompatible: true,
    setupCues: [
      'Take a comfortable split stance holding a rack/wall for light balance if needed.',
      'Drop back knee smoothly toward the floor while keeping torso tall and braced.',
      'Drive through front mid-foot; do equal reps per side.',
    ],
    youtubeQuery: 'bodyweight split squat proper form tutorial',
  },
  {
    id: 'plyo_box_step_up',
    name: 'Plyo Box Step-Up',
    movementClass: 'squat',
    threatRank: 9,
    loadType: 'bw_plus',
    homeCompatible: true,
    setupCues: [
      'Use a knee-or-lower box height (12–16 in) and hold optional dumbbells at your sides (enter added load or 0).',
      'Plant whole top foot flat on the box, lean torso slightly forward, and drive up without pushing off the back foot.',
      'Lower back down smoothly for 2 seconds; complete equal reps per leg.',
    ],
    youtubeQuery: 'dumbbell box step up proper form knee and back safe',
  },
  {
    id: 'bench_split_squat',
    name: 'Bench Split Squat',
    movementClass: 'squat',
    threatRank: 10,
    loadType: 'bw_plus',
    homeCompatible: true,
    setupCues: [
      'Rest back laces/toes on a flat bench behind you; keep front shin mostly vertical with a slight forward torso lean.',
      'Hold optional dumbbells at your sides (enter added load or 0 for BW) and brace abs to prevent low-back arching.',
      'Lower back knee smoothly toward a pad/floor (2s), drive through front mid-foot; do equal reps per side.',
    ],
    youtubeQuery: 'rear foot elevated split squat bench proper form',
  },

  // === HIP-HINGE / POSTERIOR-CHAIN LADDER (least -> greatest threat) ===
  {
    id: 'bw_hip_hinge',
    name: 'Bodyweight Hip Hinge',
    movementClass: 'hinge',
    threatRank: 1,
    loadType: 'bw',
    homeCompatible: true,
    setupCues: [
      'Stand tall with soft knees and hands sliding down the front of your thighs.',
      'Push hips straight back toward the wall behind you until you feel a light hamstring stretch.',
      'Squeeze glutes to stand tall—keep movements smooth and within pain tolerance.',
    ],
    youtubeQuery: 'hip hinge exercise proper form physical therapy',
  },
  {
    id: 'seated_leg_curl',
    name: 'Seated Leg Curl',
    movementClass: 'hinge',
    threatRank: 2,
    loadType: 'stack',
    setupCues: [
      'Align knee joint with machine pivot and secure thigh pad snugly over thighs.',
      'Keep low back supported against back pad; avoid arching as you curl.',
      'Pull heels smoothly all the way back, pause briefly, return in 2 seconds.',
    ],
    youtubeQuery: 'seated leg curl machine proper setup form',
  },
  {
    id: 'lying_leg_curl',
    name: 'Lying Leg Curl',
    movementClass: 'hinge',
    threatRank: 3,
    loadType: 'stack',
    setupCues: [
      'Position knee crease just off the edge of the bench, ankle pad above heels.',
      'Keep hips pressed gently into the bench so your low back does not arch up.',
      'Curl smoothly without jerking; control the lowering phase for 2 seconds.',
    ],
    youtubeQuery: 'lying leg curl machine form hips down',
  },
  {
    id: 'seated_back_ext',
    name: 'Seated Back Extension Machine',
    movementClass: 'hinge',
    threatRank: 4,
    loadType: 'stack',
    setupCues: [
      'Fasten lap belt/pad securely and align the pivot with your hip crease.',
      'Start light with a smooth, controlled range—avoid slamming into hyperextension.',
      'Lean smoothly back until torso is upright, pause 1s, return slowly.',
    ],
    youtubeQuery: 'seated back extension machine proper form',
  },
  {
    id: 'cable_pull_through',
    name: 'Cable Pull-Through',
    movementClass: 'hinge',
    threatRank: 5,
    loadType: 'stack',
    setupCues: [
      'Set rope at lowest cable notch, face away, straddle rope and take 2 steps forward.',
      'Keep arms straight & knees softly bent; let the cable pull your hips straight back.',
      'Drive hips forward to stand tall and squeeze glutes—do not lean far backward.',
    ],
    youtubeQuery: 'cable pull through exercise proper form hip hinge',
  },
  {
    id: 'bench_glute_bridge',
    name: 'Bench Glute Bridge / Hip Thrust',
    movementClass: 'hinge',
    threatRank: 6,
    loadType: 'bw_plus',
    homeCompatible: true,
    setupCues: [
      'Rest lower shoulder blades across a flat bench with feet planted so shins are vertical at the top.',
      'For added load, rest 1 dumbbell across your hip crease over a folded towel (enter DB weight or 0 for BW).',
      'Keep chin tucked and ribs stacked over pelvis—squeeze glutes to lockout without over-arching low back.',
    ],
    youtubeQuery: 'dumbbell bench hip thrust glute bridge proper form',
  },
  {
    id: 'hip_thrust_machine',
    name: 'Hip Thrust / Glute Drive Machine',
    movementClass: 'hinge',
    threatRank: 7,
    loadType: 'plates_added',
    setupCues: [
      'Upper back rests across the pad, lap belt snug across hip crease, shins vertical at top.',
      'Tuck chin slightly (look forward) so ribs stay stacked over pelvis—do not over-arch low back.',
      'Drive through heels to full hip lockout, pause 1s at top, lower smoothly.',
    ],
    youtubeQuery: 'glute drive hip thrust machine proper setup form',
  },
  {
    id: 'back_ext_45_bw',
    name: '45° Back Extension (BW)',
    movementClass: 'hinge',
    threatRank: 8,
    loadType: 'bw',
    homeCompatible: true,
    setupCues: [
      'Set thigh pad just below your hip crease so you can hinge freely from the hips.',
      'Cross arms over chest, lower torso smoothly with control, then rise to a straight line.',
      'Stop once torso aligns with legs—no need to hyperextend past straight.',
    ],
    youtubeQuery: '45 degree back extension proper form low back rehab',
  },
  {
    id: 'back_ext_45_weighted',
    name: '45° Back Extension (Weighted)',
    movementClass: 'hinge',
    threatRank: 9,
    loadType: 'bw_plus',
    homeCompatible: true,
    setupCues: [
      'Set pad just below hip crease; hug a weight plate or single DB tight against chest.',
      'Log the added plate/DB weight (0 for BW). Lower with a smooth 2-second tempo.',
      'Squeeze glutes & erectors to rise to neutral alignment—keep reps crisp.',
    ],
    youtubeQuery: 'weighted 45 degree back extension proper form',
  },

  // === HORIZONTAL PRESS LADDER (Machine-first + Upper DB) ===
  {
    id: 'incline_pushup',
    name: 'Incline Push-Up / Push-Up',
    movementClass: 'horizontal_press',
    threatRank: 1,
    loadType: 'bw',
    homeCompatible: true,
    setupCues: [
      'Place hands on a sturdy bench (easier) or floor, slightly wider than shoulders.',
      'Brace abs and glutes so hips stay level—avoid letting low back sag.',
      'Lower chest smoothly toward hands with elbows ~45° from torso, press back up.',
    ],
    youtubeQuery: 'incline push up proper form braced core',
  },
  {
    id: 'machine_chest_press',
    name: 'Seated Machine Chest Press',
    movementClass: 'horizontal_press',
    threatRank: 2,
    loadType: 'stack',
    setupCues: [
      'Adjust seat so handles line up with mid-chest (nipple line) and feet sit flat.',
      'Keep low back comfortably supported against the pad (no exaggerated arch).',
      'Press smoothly to soft lockout, lower in 2 seconds with gentle pause at back.',
    ],
    youtubeQuery: 'seated chest press machine proper seat height form',
  },
  {
    id: 'incline_machine_press',
    name: 'Incline Machine Chest Press',
    movementClass: 'horizontal_press',
    threatRank: 3,
    loadType: 'stack',
    setupCues: [
      'Set seat so handles start near upper chest / front of shoulders.',
      'Keep head, upper back, and hips glued to the pad; plant feet solidly.',
      'Press smoothly up and forward, control the descent for 2 seconds.',
    ],
    youtubeQuery: 'incline chest press machine proper form',
  },
  {
    id: 'cable_chest_press',
    name: 'Seated / Standing Cable Chest Press',
    movementClass: 'horizontal_press',
    threatRank: 4,
    loadType: 'stack',
    setupCues: [
      'Set dual cables at chest height; use a split stance or seated bench for stability.',
      'Brace core gently so low back stays neutral as you press handles forward.',
      'Control the return until elbows reach torso plane—avoid letting shoulders roll.',
    ],
    youtubeQuery: 'cable chest press proper form',
  },
  {
    id: 'db_flat_bench',
    name: 'DB Flat Bench Press',
    movementClass: 'horizontal_press',
    threatRank: 5,
    loadType: 'db_per_hand',
    homeCompatible: true,
    setupCues: [
      'Log the weight of 1 dumbbell. Kick DBs up with thighs as you lie back smoothly.',
      'Plant feet flat (or on low footrests if back prefers flat lumbar); neutral arch.',
      'Lower DBs with elbows ~45° until near chest, press smoothly back up.',
    ],
    youtubeQuery: 'dumbbell flat bench press proper form neutral back',
  },
  {
    id: 'db_incline_15',
    name: 'DB 15° Incline Bench Press',
    movementClass: 'horizontal_press',
    threatRank: 6,
    loadType: 'db_per_hand',
    homeCompatible: true,
    setupCues: [
      'Set adjustable bench to the lowest incline notch (~15–30°); log 1 dumbbell weight.',
      'Keep glutes and upper back flat on the pad, feet planted firmly.',
      'Lower dumbbells smoothly with elbows ~45°, touch outer chest depth, press up.',
    ],
    youtubeQuery: 'low incline dumbbell bench press proper form',
  },
  {
    id: 'assisted_dip',
    name: 'Assisted Dip Machine',
    movementClass: 'horizontal_press',
    threatRank: 7,
    loadType: 'assisted',
    setupCues: [
      'Note: Higher pin weight = MORE assistance (easier). Keep assistance consistent to progress.',
      'Lean torso slightly forward, shoulders down away from ears.',
      'Lower smoothly until upper arms are parallel to floor, press back up.',
    ],
    youtubeQuery: 'assisted dip machine proper form',
  },

  // === VERTICAL / HIGH-INCLINE PRESS LADDER ===
  {
    id: 'machine_shoulder_press',
    name: 'Seated Machine Shoulder Press',
    movementClass: 'vertical_press',
    threatRank: 1,
    loadType: 'stack',
    setupCues: [
      'Adjust seat so handles start right around ear/chin level.',
      'Keep low back pressed flat into the back pad—brace abs so ribs do not flare.',
      'Press smoothly overhead without shrugging, lower slowly for 2 seconds.',
    ],
    youtubeQuery: 'seated shoulder press machine proper form',
  },
  {
    id: 'high_incline_machine',
    name: 'High-Incline Machine Press',
    movementClass: 'vertical_press',
    threatRank: 2,
    loadType: 'stack',
    setupCues: [
      'Keep back flat on the pad and feet planted to avoid hyperextending your lumbar.',
      'Grip handles evenly; forearms stay stacked vertically under wrists.',
      'Press to smooth lockout and control the 2-second lowering phase.',
    ],
    youtubeQuery: 'incline press machine shoulder focus form',
  },
  {
    id: 'db_seated_ohp',
    name: 'DB Seated Overhead Press',
    movementClass: 'vertical_press',
    threatRank: 3,
    loadType: 'db_per_hand',
    homeCompatible: true,
    setupCues: [
      'Set bench nearly upright (~75–85°) with full back support; log 1 dumbbell weight.',
      'Keep elbows slightly forward of your torso (scapular plane) to protect shoulders.',
      'Brace core to prevent low-back arching as you press dumbbells overhead.',
    ],
    youtubeQuery: 'seated dumbbell shoulder press proper form back support',
  },
  {
    id: 'db_high_incline',
    name: 'DB High-Incline Press',
    movementClass: 'vertical_press',
    threatRank: 4,
    loadType: 'db_per_hand',
    homeCompatible: true,
    setupCues: [
      'Set bench to ~45–60° incline; log weight of 1 dumbbell.',
      'Keep tailbone and upper back firmly against the bench throughout each rep.',
      'Lower elbows slightly in front of shoulders, press smoothly up.',
    ],
    youtubeQuery: 'high incline dumbbell press proper form',
  },

  // === UPPER BACK PULL LADDER ===
  {
    id: 'chest_supported_row',
    name: 'Chest-Supported Machine Row',
    movementClass: 'upper_back',
    threatRank: 1,
    loadType: 'stack',
    setupCues: [
      'Adjust chest pad so you reach handles with straight arms; chest stays glued to pad.',
      'Zero low-back strain—pull handles toward lower ribs by squeezing shoulder blades back.',
      'Pause 1 second at peak squeeze, let shoulder blades protract smoothly forward.',
    ],
    youtubeQuery: 'chest supported row machine proper setup form',
  },
  {
    id: 'lat_pulldown',
    name: 'Lat Pulldown',
    movementClass: 'upper_back',
    threatRank: 2,
    loadType: 'stack',
    setupCues: [
      'Lock thigh pad snugly over thighs; grip just outside shoulder width (or neutral handle).',
      'Sit tall with a slight lean back; pull bar smoothly down toward upper chest.',
      'Control the bar back up to a full overhead stretch without jerking torso.',
    ],
    youtubeQuery: 'lat pulldown proper form tutorial',
  },
  {
    id: 'seated_cable_row',
    name: 'Seated Cable Row',
    movementClass: 'upper_back',
    threatRank: 3,
    loadType: 'stack',
    setupCues: [
      'Sit tall on bench with knees slightly bent; keep torso mostly upright and steady.',
      'Pull handle smoothly to lower ribcage/belly button without swinging your low back.',
      'Control the return forward while maintaining a tall, comfortable posture.',
    ],
    youtubeQuery: 'seated cable row proper form neutral spine',
  },
  {
    id: 'assisted_pullup',
    name: 'Assisted Pull-Up Machine',
    movementClass: 'upper_back',
    threatRank: 4,
    loadType: 'assisted',
    setupCues: [
      'Note: Higher pin weight = MORE assistance (easier).',
      'Start from a controlled hang, pull chest toward handles by driving elbows down.',
      'Lower under control (2s) without swinging legs.',
    ],
    youtubeQuery: 'assisted pull up machine proper form',
  },
  {
    id: 'db_row_supported',
    name: '1-Arm DB Row (Bench Supported)',
    movementClass: 'upper_back',
    threatRank: 5,
    loadType: 'db_per_hand',
    homeCompatible: true,
    setupCues: [
      'Support one hand and same-side knee firmly on a flat bench to offload your low back.',
      'Keep spine level; pull dumbbell smoothly back toward your hip pocket.',
      'Lower under control without twisting; do equal reps each side.',
    ],
    youtubeQuery: 'one arm dumbbell row bench supported form',
  },

  // === SPINAL FLEXION LADDER ===
  {
    id: 'crunch',
    name: 'Crunch',
    movementClass: 'spinal_flexion',
    threatRank: 1,
    loadType: 'bw',
    homeCompatible: true,
    setupCues: [
      'Lie on floor/mat with knees bent, feet flat, hands across chest or lightly behind ears.',
      'Gently curl shoulder blades off the mat while exhaling—smooth, controlled motion.',
      'Lower back down slowly without yanking your neck.',
    ],
    youtubeQuery: 'abdominal crunch proper form physical therapy',
  },
  {
    id: 'ab_mat_situp',
    name: 'Ab Mat Sit-Up (Lumbar Support)',
    movementClass: 'spinal_flexion',
    threatRank: 2,
    loadType: 'bw',
    homeCompatible: true,
    setupCues: [
      'Place a rolled towel or AbMat under your lower back curve, knees bent or butterfly.',
      'Curl smoothly up through your trunk to seated, then roll back down under control.',
      'Move only within comfortable, tolerable range.',
    ],
    youtubeQuery: 'ab mat sit up proper form',
  },
  {
    id: 'seated_ab_machine',
    name: 'Seated Ab Crunch Machine',
    movementClass: 'spinal_flexion',
    threatRank: 3,
    loadType: 'stack',
    setupCues: [
      'Align seat height so the pivot sits near your mid-back/waist.',
      'Exhale and curl ribs gently toward pelvis using abs (not pulling hard with arms).',
      'Control the return back to upright smoothly.',
    ],
    youtubeQuery: 'seated ab crunch machine proper form',
  },
  {
    id: 'cable_crunch',
    name: 'Kneeling / Seated Cable Crunch',
    movementClass: 'spinal_flexion',
    threatRank: 4,
    loadType: 'stack',
    setupCues: [
      'Hold rope handles beside temples; keep hips stationary.',
      'Curl upper spine smoothly downward as if bringing ribs toward pockets.',
      'Pause 1s at bottom, return under control—use light-to-moderate weight.',
    ],
    youtubeQuery: 'cable crunch proper form',
  },
  {
    id: 'situp_no_mat',
    name: 'Sit-Up (No Ab Mat)',
    movementClass: 'spinal_flexion',
    threatRank: 5,
    loadType: 'bw',
    homeCompatible: true,
    setupCues: [
      'Lie flat with knees bent and feet flat on mat.',
      'Roll smoothly up to seated without jerking; control the descent vertebra by vertebra.',
      'Keep RPE submaximal (4–7) per Phase 1 rehab tolerance.',
    ],
    youtubeQuery: 'controlled floor sit up form',
  },

  // === SPINAL EXTENSION LADDER ===
  {
    id: 'sphinx_cobra',
    name: 'Sphinx or Cobra',
    movementClass: 'spinal_extension',
    threatRank: 1,
    loadType: 'bw',
    homeCompatible: true,
    setupCues: [
      'Lie face down; prop gently onto elbows (Sphinx) or press softly through hands (Cobra).',
      'Keep hips relaxed on the mat and move smoothly into gentle, comfortable extension.',
      'Pause 1–2 seconds at top, lower smoothly back down for each rep.',
    ],
    youtubeQuery: 'prone press up cobra sphinx low back rehab',
  },
  {
    id: 'superman',
    name: 'Superman',
    movementClass: 'spinal_extension',
    threatRank: 2,
    loadType: 'bw',
    homeCompatible: true,
    setupCues: [
      'Lie face down with arms extended forward (or elbows bent in a "W" if shoulders prefer).',
      'Gently lift chest and legs a few inches off the floor, squeeze glutes & back for 1s.',
      'Lower smoothly with zero jerking—move strictly to comfortable tolerance.',
    ],
    youtubeQuery: 'superman exercise proper form low back',
  },
  {
    id: 'seated_back_ext_light',
    name: 'Seated Back Extension (Light)',
    movementClass: 'spinal_extension',
    threatRank: 3,
    loadType: 'stack',
    setupCues: [
      'Select a light pin weight focused on smooth motion rather than strain.',
      'Align hip crease with machine pivot, move smoothly through comfortable ROM.',
      'Return slowly to starting position under full control.',
    ],
    youtubeQuery: 'seated back extension machine light rehab',
  },
  {
    id: 'back_ext_45_supp',
    name: '45° Back Extension (BW)',
    movementClass: 'spinal_extension',
    threatRank: 4,
    loadType: 'bw',
    homeCompatible: true,
    setupCues: [
      'Pad sits just below hip crease so hips hinge smoothly.',
      'Lower gently and rise to a neutral straight body line (do not over-arch).',
      'Keep pace smooth and submaximal for rehab desensitization.',
    ],
    youtubeQuery: '45 degree back extension bodyweight form',
  },
];

export function getAllExercises(customExercises: ExerciseDef[] = []): ExerciseDef[] {
  return [...BUILTIN_EXERCISES, ...customExercises];
}

export function getExerciseById(
  id: string,
  customExercises: ExerciseDef[] = []
): ExerciseDef {
  const found = getAllExercises(customExercises).find((e) => e.id === id);
  if (found) return found;
  return {
    id,
    name: id,
    movementClass: 'squat',
    threatRank: 99,
    loadType: 'stack',
    setupCues: [
      'Adjust machine/seat for a comfortable, supported posture.',
      'Move smoothly through a pain-tolerable range of motion.',
    ],
    youtubeQuery: `${id} proper form`,
  };
}

export function getThreatLadder(
  movementClass: MovementClass,
  customExercises: ExerciseDef[] = [],
  location?: WorkoutLocation
): ExerciseDef[] {
  const customIds = new Set(customExercises.map((e) => e.id));
  return getAllExercises(customExercises)
    .filter((e) => {
      if (e.movementClass !== movementClass) return false;
      if (location === 'home') {
        if (customIds.has(e.id)) return e.homeCompatible !== false;
        return Boolean(e.homeCompatible);
      }
      return true;
    })
    .sort((a, b) => a.threatRank - b.threatRank);
}
