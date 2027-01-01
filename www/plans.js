// Built-in plans and the exercise library. The live plan is state.plan; these
// plans only seed it (see migrate() in storage.js) and fill the library.
const PLANS = {
  // Machine and cable led, for a full gym. Alternates A/B.
  "gym2": {
    label: "Gym 2 Day",
    desc: "45 min, machines and cables, A/B alternating",
    minutes: 45,
    days: [
      { name:"Gym A", exercises:[
        {name:"Leg Press", target:"3 x 12", muscle:"legs"},
        {name:"Chest Press Machine", target:"3 x 12", muscle:"chest"},
        {name:"Seated Cable Row", target:"3 x 12", muscle:"back"},
        {name:"Cable Lateral Raise", target:"3 x 15", muscle:"shoulders", superset:"S1"},
        {name:"Cable Triceps Pushdown", target:"3 x 15", muscle:"arms", superset:"S1"},
      ]},
      { name:"Gym B", exercises:[
        {name:"Seated Leg Curl", target:"3 x 12", muscle:"legs"},
        {name:"Lat Pulldown", target:"3 x 12", muscle:"back"},
        {name:"Shoulder Press Machine", target:"3 x 12", muscle:"shoulders"},
        {name:"Cable Curl", target:"3 x 12", muscle:"arms", superset:"S1"},
        {name:"Leg Extension", target:"3 x 15", muscle:"legs", superset:"S1"},
      ]},
    ]
  },
  // Fixed dumbbells and a bench. The usual fallback when the gym is out.
  "home2": {
    label: "Home 2 Day",
    desc: "30 min, dumbbells and bench, A/B alternating",
    minutes: 30,
    days: [
      { name:"Home A", exercises:[
        {name:"Goblet Squat", target:"3 x 18", muscle:"legs"},
        {name:"DB Bench Press", target:"3 x 12", muscle:"chest"},
        {name:"Pull-Up", target:"3 x AMRAP", muscle:"back", superset:"S1"},
        {name:"DB Lateral Raise", target:"3 x 15", muscle:"shoulders", superset:"S1"},
      ]},
      { name:"Home B", exercises:[
        {name:"DB Bulgarian Split Squat", target:"3 x 10", muscle:"legs"},
        {name:"DB Shoulder Press", target:"3 x 12", muscle:"shoulders"},
        {name:"One-Arm DB Row", target:"3 x 12", muscle:"back", superset:"S1"},
        {name:"DB Incline Curl", target:"3 x 12", muscle:"arms", superset:"S1"},
      ]},
    ]
  },
  // No equipment at all. Hotel rooms, spare rooms, anywhere.
  "travel1": {
    label: "Travel",
    desc: "20 min, no equipment needed",
    minutes: 20,
    days: [
      { name:"Travel", exercises:[
        {name:"Bodyweight Squat", target:"3 x 20", muscle:"legs"},
        {name:"Push-Up", target:"3 x AMRAP", muscle:"chest"},
        {name:"Australian Row", target:"3 x AMRAP", muscle:"back"},
      ]},
    ]
  },
  // The floor. One movement, done badly, still counts.
  "floor1": {
    label: "5 Minute Floor",
    desc: "One exercise. Anything beats nothing",
    minutes: 5,
    days: [
      { name:"Floor", exercises:[
        {name:"Bodyweight Squat", target:"2 x 20", muscle:"legs"},
      ]},
    ]
  },
  "3x20": {
    label: "3 Day",
    desc: "20 min sessions, full body each day",
    minutes: 20,
    days: [
      { name:"Day 1", exercises:[
        {name:"Goblet Squat", target:"3 x 12", muscle:"legs"},
        {name:"DB Bench Press", target:"3 x 10", muscle:"chest"},
        {name:"Bent-Over DB Row", target:"3 x 10", muscle:"back", superset:"S1"},
        {name:"DB Shoulder Press", target:"2 x 12", muscle:"shoulders", superset:"S1"},
      ]},
      { name:"Day 2", exercises:[
        {name:"DB Romanian Deadlift", target:"3 x 12", muscle:"legs"},
        {name:"Incline DB Press", target:"3 x 10", muscle:"chest"},
        {name:"DB Renegade Row", target:"3 x 10", muscle:"back", superset:"S1"},
        {name:"DB Lunge (per leg)", target:"2 x 12", muscle:"legs", superset:"S1"},
      ]},
      { name:"Day 3", exercises:[
        {name:"DB Step-Up (per leg)", target:"3 x 12", muscle:"legs"},
        {name:"Flat DB Flye", target:"3 x 12", muscle:"chest"},
        {name:"One-Arm DB Row", target:"3 x 10", muscle:"back", superset:"S1"},
        {name:"DB Lateral Raise", target:"2 x 15", muscle:"shoulders", superset:"S1"},
      ]},
    ]
  },
  "4x30": {
    label: "4 Day",
    desc: "30 min sessions, upper/lower split",
    minutes: 30,
    days: [
      { name:"Upper A", exercises:[
        {name:"DB Bench Press", target:"4 x 10", muscle:"chest"},
        {name:"Bent-Over DB Row", target:"4 x 10", muscle:"back"},
        {name:"Incline DB Press", target:"3 x 10", muscle:"chest"},
        {name:"One-Arm DB Row", target:"3 x 10", muscle:"back", superset:"S1"},
        {name:"DB Shoulder Press", target:"3 x 12", muscle:"shoulders", superset:"S1"},
      ]},
      { name:"Lower A", exercises:[
        {name:"Goblet Squat", target:"4 x 12", muscle:"legs"},
        {name:"DB Romanian Deadlift", target:"4 x 10", muscle:"legs"},
        {name:"DB Walking Lunge (per leg)", target:"3 x 12", muscle:"legs"},
        {name:"DB Step-Up (per leg)", target:"3 x 12", muscle:"legs", superset:"S1"},
        {name:"DB Calf Raise", target:"3 x 15", muscle:"legs", superset:"S1"},
      ]},
      { name:"Upper B", exercises:[
        {name:"Flat DB Flye", target:"3 x 12", muscle:"chest"},
        {name:"DB Pullover", target:"3 x 12", muscle:"back"},
        {name:"DB Renegade Row", target:"3 x 10", muscle:"back"},
        {name:"DB Lateral Raise", target:"3 x 15", muscle:"shoulders", superset:"S1"},
        {name:"DB Rear Delt Flye", target:"3 x 15", muscle:"shoulders", superset:"S1"},
      ]},
      { name:"Lower B / Full", exercises:[
        {name:"Goblet Squat", target:"3 x 15", muscle:"legs"},
        {name:"DB Bench Press", target:"3 x 12", muscle:"chest"},
        {name:"Bent-Over DB Row", target:"3 x 12", muscle:"back"},
        {name:"DB Bicep Curl", target:"3 x 12", muscle:"arms", superset:"S1"},
        {name:"DB Overhead Tricep Extension", target:"3 x 12", muscle:"arms", superset:"S1"},
      ]},
    ]
  },
  "5x45": {
    label: "5 Day",
    desc: "45 min sessions, push/pull/legs split",
    minutes: 45,
    days: [
      { name:"Push", exercises:[
        {name:"DB Bench Press", target:"4 x 10", muscle:"chest"},
        {name:"Incline DB Press", target:"4 x 10", muscle:"chest"},
        {name:"DB Shoulder Press", target:"3 x 12", muscle:"shoulders"},
        {name:"Flat DB Flye", target:"3 x 12", muscle:"chest", superset:"S1"},
        {name:"DB Overhead Tricep Extension", target:"3 x 12", muscle:"arms", superset:"S1"},
      ]},
      { name:"Pull", exercises:[
        {name:"Bent-Over DB Row", target:"4 x 10", muscle:"back"},
        {name:"One-Arm DB Row", target:"4 x 10", muscle:"back"},
        {name:"DB Renegade Row", target:"3 x 10", muscle:"back"},
        {name:"DB Rear Delt Flye", target:"3 x 15", muscle:"shoulders", superset:"S1"},
        {name:"DB Bicep Curl", target:"3 x 12", muscle:"arms", superset:"S1"},
      ]},
      { name:"Legs", exercises:[
        {name:"Goblet Squat", target:"4 x 12", muscle:"legs"},
        {name:"DB Romanian Deadlift", target:"4 x 10", muscle:"legs"},
        {name:"DB Walking Lunge (per leg)", target:"3 x 12", muscle:"legs"},
        {name:"DB Step-Up (per leg)", target:"3 x 12", muscle:"legs", superset:"S1"},
        {name:"DB Calf Raise", target:"3 x 20", muscle:"legs", superset:"S1"},
      ]},
      { name:"Upper Accessory", exercises:[
        {name:"Incline DB Press", target:"3 x 12", muscle:"chest"},
        {name:"Bent-Over DB Row", target:"3 x 12", muscle:"back"},
        {name:"DB Lateral Raise", target:"3 x 15", muscle:"shoulders"},
        {name:"DB Bicep Curl", target:"3 x 12", muscle:"arms", superset:"S1"},
        {name:"DB Tricep Kickback", target:"3 x 12", muscle:"arms", superset:"S1"},
      ]},
      { name:"Full Body", exercises:[
        {name:"Goblet Squat", target:"3 x 15", muscle:"legs"},
        {name:"DB Bench Press", target:"3 x 15", muscle:"chest"},
        {name:"DB Renegade Row", target:"3 x 10", muscle:"back"},
        {name:"DB Thruster", target:"3 x 12", muscle:"legs", superset:"S1"},
        {name:"Plank-To-Row", target:"3 x 10", muscle:"core", superset:"S1"},
      ]},
    ]
  }
};

PLANS["cali3"] = {
  label: "Calisthenics 3 Day",
  minutes: 30,
  desc: "30 min sessions, bodyweight only, push/pull/legs+core",
  days: [
    { name: "Push", exercises: [
      { name: "Push-Up", target: "4 x 10", muscle: "chest" },
      { name: "Pike Push-Up", target: "3 x 8", muscle: "shoulders" },
      { name: "Bench Dip", target: "3 x 10", muscle: "arms" },
      { name: "Diamond Push-Up", target: "2 x 8", muscle: "arms" },
      { name: "Plank", target: "3 x 45", muscle: "core" }
    ]},
    { name: "Pull", exercises: [
      { name: "Pull-Up", target: "4 x 6", muscle: "back" },
      { name: "Australian Row", target: "3 x 10", muscle: "back" },
      { name: "Chin-Up", target: "2 x 6", muscle: "arms" },
      { name: "Hanging Knee Raise", target: "3 x 10", muscle: "core" }
    ]},
    { name: "Legs + Core", exercises: [
      { name: "Bodyweight Squat", target: "4 x 15", muscle: "legs" },
      { name: "Split Squat", target: "3 x 10", muscle: "legs" },
      { name: "Glute Bridge", target: "3 x 15", muscle: "legs" },
      { name: "Hollow Hold", target: "3 x 30", muscle: "core" },
      { name: "Burpee", target: "3 x 10", muscle: "core" }
    ]}
  ]
};

const MUSCLE_GROUPS = ["chest", "back", "legs", "shoulders", "arms", "core"];

// Conditioning activities. Names are stored on saved sessions, so do not rename.
const CARDIO_ACTIVITIES = [
  "Concept2 RowErg",
  "Concept2 SkiErg",
  "Concept2 BikeErg",
  "Sled Tow",
  "Sled Push",
  "Assault Bike",
  "Running",
  "Cycling",
  "Spinning Bike",
  "Jump Rope",
  "Stair Climber",
  "Custom",
];

// Exercises logged with reps only. Any weight entered is added load.
const BODYWEIGHT_EXERCISES = new Set([
  "Push-Up","Knee Push-Up","Incline Push-Up","Decline Push-Up","Diamond Push-Up",
  "Archer Push-Up","Pike Push-Up","Wall Handstand Push-Up",
  "Pull-Up","Chin-Up","Negative Pull-Up","Australian Row",
  "Dip","Bench Dip",
  "Bodyweight Squat","Split Squat","Pistol Squat","Shrimp Squat","Glute Bridge","Nordic Curl",
  "Plank","Side Plank","Hollow Hold","L-Sit","Hanging Knee Raise","Hanging Leg Raise","Burpee"
]);

const EXTRA_EXERCISES = [
  // Machines and cables
  { name:"Converging Chest Press", muscle:"chest" },
  { name:"Cable Fly", muscle:"chest" },
  { name:"Angled Leg Press", muscle:"legs" },
  { name:"Inner Thigh", muscle:"legs" },
  { name:"Outer Thigh", muscle:"legs" },
  { name:"Cable Overhead Tricep Extension", muscle:"arms" },
  { name:"Cable Rope Hammer Curl", muscle:"arms" },
  { name:"Cable Face Pull", muscle:"shoulders" },

  // Dumbbells
  { name:"DB Tricep Extension", muscle:"arms" },
  { name:"DB Wrist Curl", muscle:"arms" },
  { name:"DB Grip Curl", muscle:"arms" },
  { name:"DB Hammer Curl", muscle:"arms" },
  { name:"DB Concentration Curl", muscle:"arms" },
  { name:"DB Shoulder Shrug", muscle:"shoulders" },
  { name:"DB Alternating Front Raise", muscle:"shoulders" },
  { name:"DB Side Raise", muscle:"shoulders" },
  { name:"DB Reverse Fly", muscle:"shoulders" },
  { name:"DB Chest Fly", muscle:"chest" },
  { name:"DB Bow Extension", muscle:"core" },
  { name:"DB Russian Twist", muscle:"core" },
  { name:"DB V-Up", muscle:"core" },
  { name:"DB V-Sit Cross Jab", muscle:"core" },
  { name:"DB Side Bend", muscle:"core" },
  { name:"DB Single Arm Row", muscle:"back" },
  { name:"DB Seesaw Row", muscle:"back" },
  { name:"DB Floor T Raise", muscle:"back" },
  { name:"DB Rolls", muscle:"back" },
  { name:"DB Deadlift", muscle:"legs" },
  { name:"DB Squat", muscle:"legs" },
  { name:"DB Sumo Squat", muscle:"legs" },
  { name:"DB Side Lunge", muscle:"legs" },
  { name:"DB Hip Raise", muscle:"legs" },
  { name:"DB Farmer's Walk", muscle:"core" },
  { name:"DB Swing", muscle:"legs" },
  { name:"DB Plank T", muscle:"core" },
  { name:"DB Woodchop", muscle:"core" },

  // Chest
  { name:"DB Decline Press", muscle:"chest" },
  { name:"DB Incline Fly", muscle:"chest" },
  { name:"DB Squeeze Press", muscle:"chest" },
  { name:"DB Single-Arm Press", muscle:"chest" },
  { name:"DB Floor Press", muscle:"chest" },

  // Back
  { name:"DB Chest-Supported Row", muscle:"back" },
  { name:"DB Kroc Row", muscle:"back" },
  { name:"DB Yates Row", muscle:"back" },

  // Legs
  { name:"DB Bulgarian Split Squat", muscle:"legs" },
  { name:"DB Single-Leg Deadlift", muscle:"legs" },
  { name:"DB Curtsy Lunge", muscle:"legs" },
  { name:"DB Reverse Lunge", muscle:"legs" },
  { name:"DB Box Step-Down", muscle:"legs" },
  { name:"DB Glute Bridge", muscle:"legs" },

  // Shoulders
  { name:"DB Arnold Press", muscle:"shoulders" },
  { name:"DB Upright Row", muscle:"shoulders" },
  { name:"DB Cuban Press", muscle:"shoulders" },
  { name:"DB W Raise", muscle:"shoulders" },
  { name:"DB Push Press", muscle:"shoulders" },

  // Arms
  { name:"DB Incline Curl", muscle:"arms" },
  { name:"DB Zottman Curl", muscle:"arms" },
  { name:"DB Skull Crusher", muscle:"arms" },
  { name:"DB Close-Grip Press", muscle:"arms" },
  { name:"DB Preacher Curl", muscle:"arms" },
  { name:"DB Reverse Curl", muscle:"arms" },
  { name:"DB Tricep Dip", muscle:"arms" },

  // Core
  { name:"DB Sit-Up", muscle:"core" },
  { name:"DB Dead Bug", muscle:"core" },
  { name:"DB Overhead Carry", muscle:"core" },
  { name:"DB Suitcase Carry", muscle:"core" },
  { name:"DB Toe Touch", muscle:"core" },
];

const CALISTHENICS_EXERCISES = [
  { name:"Push-Up", muscle:"chest" }, { name:"Knee Push-Up", muscle:"chest" },
  { name:"Incline Push-Up", muscle:"chest" }, { name:"Decline Push-Up", muscle:"chest" },
  { name:"Diamond Push-Up", muscle:"arms" }, { name:"Archer Push-Up", muscle:"chest" },
  { name:"Pike Push-Up", muscle:"shoulders" }, { name:"Wall Handstand Push-Up", muscle:"shoulders" },
  { name:"Pull-Up", muscle:"back" }, { name:"Chin-Up", muscle:"arms" },
  { name:"Negative Pull-Up", muscle:"back" }, { name:"Australian Row", muscle:"back" },
  { name:"Dip", muscle:"chest" }, { name:"Bench Dip", muscle:"arms" },
  { name:"Bodyweight Squat", muscle:"legs" }, { name:"Split Squat", muscle:"legs" },
  { name:"Shrimp Squat", muscle:"legs" }, { name:"Pistol Squat", muscle:"legs" },
  { name:"Glute Bridge", muscle:"legs" }, { name:"Nordic Curl", muscle:"legs" },
  { name:"Plank", muscle:"core" }, { name:"Side Plank", muscle:"core" },
  { name:"Hollow Hold", muscle:"core" }, { name:"L-Sit", muscle:"core" },
  { name:"Hanging Knee Raise", muscle:"core" }, { name:"Hanging Leg Raise", muscle:"core" },
  { name:"Burpee", muscle:"core" }
];

function exerciseLibrary(){
  const seen = new Map();
  Object.values(PLANS).forEach(p => p.days.forEach(d => d.exercises.forEach(e => {
    if(!seen.has(e.name)) seen.set(e.name, { name: e.name, muscle: e.muscle });
  })));
  EXTRA_EXERCISES.concat(CALISTHENICS_EXERCISES).forEach(e => {
    if(!seen.has(e.name)) seen.set(e.name, e);
  });
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
}
