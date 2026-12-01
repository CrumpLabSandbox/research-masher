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
