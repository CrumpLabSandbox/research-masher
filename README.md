# research-masher

Parallel research agents dig into a batch of unrelated topics. A 3D web app then mashes everything they find into a single creature you can fly through. Each topic becomes a limb whose shape, motion, colour and sound come from that topic's research.

Live at https://crumplabsandbox.github.io/research-masher/.

## How a run works

1. **Research:** each topic gets its own agent, all running in parallel. Each agent writes `runs/<run-id>/topics/<slug>/specimen.json` plus openly licensed images in `img/`. The format is in [docs/specimen-schema.md](docs/specimen-schema.md). The `style` block is the topic's "style DNA": palette, materials, motion, body primitive and sound.
2. **Mash:** a synthesis pass reads every specimen and writes `runs/<run-id>/mash.json`, which holds:
   - the creature's name and a blurb
   - **collisions**: links between findings from different topics
   - **chimeras**: hybrid ideas that span three or more topics
3. **Register:** `runs/<run-id>/run.json` lists the topics, and `runs/index.json` lists every run for the run selector.

## The masher (static site, Three.js)

- `src/creature.js`: the breathing body with eyes, and one limb per topic, animated by that topic's motion type (ooze, stack, branch, scrawl, spin, pulse, swarm, drift, snap, coil) and body primitive.
- `src/nodes.js` builds what hangs on and around the limbs:
  - findings on stalks (image cards, stat columns, timeline rings, quotes, words, oddities)
  - data flowers for the datasets
  - collision bridges and chimera pods
  - keyword confetti
- `src/audio.js`: Web Audio. Each topic plays a voice built from its sound DNA, mixed by how close you are. You hear a blip when you hover, and datasets can be played as arpeggios.
- `src/main.js`: loading, camera flight, picking, cards and the tour.

## Design pass: scene.json

A run can also ship `runs/<run-id>/scene.json`, which lets that run's research change how the creature looks and sounds beyond the shared motions and primitives. The file has two parts:

- `environment` sets the background, fog, bloom and camera start, plus scene-wide effects such as marine snow, meteor streaks and the Bloop.
- `topicFeatures` lists features for each topic's limb.

Features are reusable modules in `src/features/`, named by mechanism. Examples:

- `tip-lure`, `chromatophore-skin`, `cavitation-snap`
- `conveyor-plates`, `cross-section-discs`
- `window-bands`, `roof-rack`, `flip-out-arms`, `repaint-bands`
- `trigger-envelope`, `spark-emitter`, `chain-loop`
- `periodic-flash`, `ridge-plot`, `absorb-redden`, `theremin-glide`

Each feature names the finding it came from (`basedOn`), and clicking it opens that finding's card. Run 2 uses all of them, and the 1.3373 s pulsar, the kaiten belt (its topping odds come from the 2020 survey) and the grinder sparks all come from its findings. If a run has no scene.json, it looks as it always did. The contract and every feature's params are in [docs/scene-schema.md](docs/scene-schema.md).

**Controls:**

| Action | Input |
| --- | --- |
| Orbit | drag |
| Zoom | scroll |
| Fly | WASD, Q/E (Shift to go faster) |
| Open a card | click anything |
| Discover something random | Space |
| Auto-tour | T |
| Mute | M |
| Home view | R |

To run it locally, start a server and open http://localhost:8779:

```bash
python3 -m http.server 8779
```
