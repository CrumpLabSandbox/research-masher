# Scene schema (design pass)

A run can ship an optional `runs/<run-id>/scene.json`. It changes how that run looks and sounds, using reusable feature modules in `src/features/`. If the file is missing, the run renders exactly as before. The browser logs one 404 for the missing file, which is harmless.

Features are named by **mechanism**, like `tip-lure` or `conveyor-plates`, not by topic, so later runs can reuse them. Each feature should grow out of one finding. Put that finding's id in `basedOn`. Clicking the feature's object opens that finding's card, and the tooltip shows `<topic> · <feature label>`.

```jsonc
{
  "version": 1,
  "notes": "free text",
  "environment": {
    "background": "#04040c",                       // scene background (default: blended from topic palettes)
    "fog": { "color": "#05060f", "density": 0.0058 },// FogExp2
    "bloom": { "strength": 0.78, "radius": 0.55, "threshold": 0.8 },
    "camera": { "position": [0, 18, 84], "target": [0, 0, 0] },
    "effects": [                                     // features that belong to the whole scene
      { "type": "particle-weather", "basedOn": "<finding id>", "why": "...", ...params },
      { "type": "meteor-streaks", "target": "<topic slug>", "basedOn": "...", ...params }
    ]
  },
  "topicFeatures": {
    "<topic slug>": [ { "type": "<feature type>", "basedOn": "<finding id>", "why": "...", ...params } ]
  }
}
```

- `basedOn` can be any finding id in the run. Unknown ids produce a console warning and the feature isn't clickable.
- `why` and `notes` are for people; the code ignores them.
- `target` on an environment effect attaches it to a limb (only `meteor-streaks` uses it).
- Unless noted, colours default to the topic palette (`app.accent`, `app.palette[i]`).
- `t` is a position along a limb, from 0 (root) to 1 (tip). Angles are in radians around the limb.
- Every sound starts only after the Enter click and goes through a quiet fx bus, so M mutes it. Most sounds get louder as the camera gets closer.
- A feature that throws an error while building or updating is switched off, with one console warning.

## Hooks into the rest of the app

- **Events:** features can listen with `ctx.on(name, fn)`:
  - `hover`: the pick target under the mouse
  - `open`: `{ finding, app }` whenever a finding card opens
  - `blue-light`: `{ app, time }`, sent by `tip-lure` on each flash
- **`app.phase`:** if set, it replaces `time * speed` as the limb's motion clock. `trigger-envelope` uses it. When it's unset, every motion behaves as before.
- **`app.fx`:** shared per-limb state. `rpm` and `rpm01` come from `trigger-envelope`, and `flash` comes from `periodic-flash`.

## Feature types

### Limb features (`topicFeatures`)

| type | what it does | params (defaults) |
| --- | --- | --- |
| `tip-lure` | A glowing bulb on a curved stalk at the limb tip, pulsing with an additive halo, plus a few tiny "fused" buds stuck to the limb. Sends `blue-light` on each pulse. | `color` (accent), `period` 2.6 s, `stalk` 3.2, `size` 0.42, `stalkColor`, `buds` 3, `budRatio` 0.13 (bud size relative to limb radius), `budColor`, `budsBasedOn` |
| `chromatophore-skin` | Up to 600 instanced pigment discs on the surface. They dilate in a slow travelling ripple that gets stronger as the camera nears, and a wave runs from tip to root on each `blue-light`. On a ribbon limb they sit on the two broad faces. | `count` 320, `from` 0.06, `to` 0.97, `colors` [3 from palette], `waveSpeed` 0.3 |
| `window-bands` | Rows of lit square windows (instanced, warm HDR colour, flickering on and off) on both sides of each bay of a segmented limb, with two dark rub-rail strips per side. | `bays` 20, `perBay` 2, `from` 0.04, `to` 0.9, `sides` [π/2, −π/2], `litColor` #ffcf7a, `litBoost` 1.6, `darkColor`, `litFraction` 0.75, `railColor` |
| `repaint-bands` | Rewrites the limb's vertex colours: uniform `base` near the root, then patterned candy bands further out. The boundary between them slowly creeps back and forth. | `base`, `colors`, `from` 0.4, `to` 0.7, `bands` 14, `creep` 0.12 (0 = static) |
| `absorb-redden` | When a card opens for a finding from another topic, a bead in that topic's colour flies into this limb and sinks halfway in, with a squelch. The limb reddens step by step, and old beads drop out once `max` is reached. Clicking a bead shows "swallowed: <title>" and opens `basedOn`. | `color` #c2213a, `fullAt` 10, `max` 12, `duration` 2.4 s |
| `periodic-flash` | The limb's emissive glow (and faintly the body's) spikes on a fixed period, with a tiny click. | `period` 1.3373 s, `amount` 1.1, `decay` 7, `bodyAmount` 0.18, `click` true |
| `ridge-plot` | A stacked ridge-line plot on a dark backing card that hovers beside the limb, faces the camera and scrolls. Its peaks swell with `periodic-flash` if that's present. | `t` 0.5, `offset` 7, `angle` 1.2, `lines` 22, `points` 72, `width` 6, `height` 5.4, `scroll` 1.5, `color` |
| `conveyor-plates` | Instanced plates, each carrying rice and a topping, ride a closed helical belt (drawn as a line) around the limb. Plate and topping colours are drawn by weight. Each plate shrinks away after a random number of laps and a new one pops in. There's a soft rattle on the half beat. | `count` 32 (max 80), `from` 0.1, `to` 0.85, `turns` 5, `lift` 0.9, `speed` 0.018 laps/s, `maxLaps` 3, `plates` [{color, weight}], `toppings` [{color, weight}], `beltColor` |
| `cross-section-discs` | Roll slices with canvas-drawn pictures (`flower`, `panda`, `face`, `letter`, `butterfly`, `blossom`, `bird`) lean outward from the limb. Every `cutEvery` beats one slice lifts off with a pull-cut "shhk" and a wooden knock. `mode: "threaded"` threads the slices onto the spine as collars instead. | `designs`, `count`, `from` 0.16, `to` 0.86, `size` 1.15, `lean` 0.75, `angle` 0.6, `cutEvery` 4, `glow` 0.12, `noriColor`, `sound` true, `mode` |
| `flip-out-arms` | Octagonal signs, readable from both sides, sit folded flat against the limb. At each "stop" they snap out with an ease-out-back, hold, then fold back. Each stop also plays an air-brake hiss and a clack. A stop comes every 4 beats unless `period` is set. | `at` [0.22, 0.46, 0.7], `angle` π/2, `size` 1.2, `period`, `hold` 0.45, `color` #c8161e, `text` STOP |
| `roof-rack` | Dark rack plates sit on the topside of the limb (the side facing world-up). Each stop adds one cargo item (crate, sack, suitcase or chicken) to the lowest pile. The piles wobble as they grow, and when every rack is full the cargo tips off and the piles restart. | `stations` [0.25, 0.4, 0.55, 0.7], `max` 7 per station, `period`, `colors` |
| `trigger-envelope` | An RPM cycle: idle, a squeeze up to full, a hard brake, a short reverse snap, then rest. It drives the limb's motion clock (`app.phase`), spins a fluted twist-drill bit at the tip, and runs a band-passed sawtooth whine whose pitch tracks RPM. It also publishes `app.fx.rpm`. | `idle` 0.3, `full` 3.2, `reverse` −0.8, `segments` {idle, ramp, full, brake, reverse, rest} (seconds), `bit` true, `bitLength` 3.4, `bitRadius` 0.38, `bitColor`, `whine` true |
| `chain-loop` | A guide bar with a housing sticks out of the limb. Instanced links run around the bar at a speed set by `app.fx.rpm`, and sawdust chips (up to 400 points, with gravity) are thrown from the nose, more at high RPM. | `t` 0.7, `angle` 0, `lift` 0.4, `barLength` 5, `barRadius` 0.55, `links` 40, `chainSpeed` 6, `chips` 220, `barColor`, `housingColor`, `linkColor`, `chipColor` |
| `spark-emitter` | Spinning abrasive discs stand on the limb. Above about 35% RPM they throw additive spark streaks (line tails plus glowing heads) tangent to the rim, with gravity and a short life. A high-pass hiss follows the emission rate. | `at` [0.42, 0.6], `angle` 0, `discRadius` 0.9, `rate` 160/s, `max` 520 (cap 900), `tail` 0.05, `sparkSize` 0.14, `colors`, `discColor`, `sound` true |
| `cavitation-snap` | Every 9 to 22 s there's a strike flash beside the limb, then 70 ms later a second white flash and an expanding ring, with two matching clicks. | `minGap` 9, `maxGap` 22, `color`, `flashColor` |
| `theremin-glide` | A sine voice with about 5.6 Hz vibrato. Its pitch glides from `lowHz` (far) to `highHz` (close) with the camera's distance to the limb, and it swells in slow phrases. | `lowHz` 196, `highHz` 784, `near` 8, `far` 140, `vibratoHz` 5.6, `gain` 0.022 |
| `sonar-ping` | A soft ping and its echo when you hover this topic's objects (`scope: "all"` makes it fire on every object). | `freq` 1250, `gain` 0.035, `scope` |

### Environment effects (`environment.effects`)

| type | what it does | params (defaults) |
| --- | --- | --- |
| `particle-weather` | Slow falling (or rising) motes around the creature that wrap top to bottom and sway. | `count` 1400 (max 4000), `radius` 110, `height` 130, `fall` 0.7, `sway` 0.4, `size` 0.35, `color`, `opacity` 0.6, `additive` false, `rise` false |
| `meteor-streaks` | Additive streaks fall onto random points of the `target` limb (or the body if there's no target). On impact they leave quivering, translucent, flattened jelly puddles that fade, with a wet thud. | `target`, `rate` 0.22/s, `travel` 1.4 s, `colors`, `jellyColor`, `maxPuddles` 14, `puddleLife` 12 s |
| `bloop-sweep` | A rare, minute-long rising sine (with a soft octave) panned to one side. A faint ring expands far away while it plays. The first one comes `first` seconds after Enter. | `first` 45, `every` 200, `duration` 60, `fromHz` 70, `toHz` 230, `gain` 0.03, `pan` −0.75, `direction` [x, y, z], `distance` 160, `color` |

## Adding a feature

1. Write `export function myThing(app, params, ctx)` in a file in `src/features/` grouped by mechanism. It should return `{ update(time, dt, camera), startAudio(audio) }`; both are optional.
2. Register it in `FEATURES` in `src/features/index.js`. If it needs a limb, add it to `NEEDS_LIMB`.
3. Use the helpers in `kit.js`:
   - `surfaceAt` gives a point and outward normal on the limb and handles ribbon cross-sections.
   - `basisMatrix` orients an instance.
   - `pickable` links an object to a finding.
   - `tone` and `noise` play quiet one-shots, and `nearness` or `limbNearness` give a distance falloff.
4. Rules learned the hard way:
   - No lights: use emissive or HDR colours and let bloom do the glow.
   - Guard zero-length vectors before normalising.
   - Use InstancedMesh or Points for anything numerous, with capped pools and no per-frame allocation in hot loops.
   - No DoubleSide transparency on geometry that can collapse.
