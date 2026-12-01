# Specimen schema

Each research run lives in `runs/<run-id>/`. Each topic agent writes one folder:

```
runs/<run-id>/topics/<slug>/specimen.json
runs/<run-id>/topics/<slug>/img/<file>.jpg
```

The mash pass writes `runs/<run-id>/mash.json`, and `runs/<run-id>/run.json` lists the topics.
`runs/index.json` lists all runs for the site's run selector.

## specimen.json

```jsonc
{
  "topic": "Lava flow",
  "slug": "lava-flow",
  "tagline": "One weird sentence that captures the topic",
  "summary": "2-3 short paragraphs, plain text",

  // Style DNA: how this topic should LOOK, MOVE and SOUND in the masher.
  "style": {
    "palette": ["#1a0500", "#ff4500", "#ffb300", "#3b3b3b", "#fff3c4"], // 5-7 hex colours drawn from the subject itself
    "materials": ["molten glass", "basalt crust"],          // 2-5
    "textures": ["ropey", "cracked", "glowing seams"],       // 2-6
    "motion": "ooze",          // one of: ooze | stack | branch | scrawl | spin | pulse | swarm | drift | snap | coil
    "motionNotes": "slow viscous creep, crust forms and cracks",
    "primitive": "blobby",     // appendage body: tube | ribbon | segmented | crystalline | blobby | lattice | spiral | panel
    "geometryNotes": "pahoehoe ropes, aa clinker, tubes",
    "speed": 0.2,              // 0-1  how fast it moves
    "roughness": 0.7,          // 0-1  surface noise / jaggedness
    "glow": 0.9,               // 0-1  emissiveness
    "density": 0.6,            // 0-1  how cluttered its findings cluster
    "sound": {
      "character": "deep rumble, crackle, hiss of steam",
      "baseFreqHz": 55,        // 30-880
      "waveform": "sawtooth",  // sine | triangle | sawtooth | square
      "noise": 0.6,            // 0-1 amount of noise/crackle
      "rhythm": "sparse",      // steady | sparse | pulsing | chaotic
      "tempoBpm": 40
    },
    "keywords": ["viscosity", "basalt", "pahoehoe"],         // 8-15 evocative words
    // Free-text ideas for the design pass: visual or sonic features unique to this topic
    // that the existing motions/primitives can't express (e.g. "bioluminescent lures that
    // pulse along the limb", "stacked roof racks", "nigiri laid on a lacquer board").
    // 3-6 concrete ideas, each grounded in a specific finding id.
    "wishlist": [ { "idea": "...", "basedOn": "lava-flow-07" } ]
  },

  "findings": [
    {
      "id": "lava-flow-01",    // <slug>-NN
      "kind": "fact",          // fact | stat | quote | image | timeline | oddity | word | object
      "title": "Short title",
      "text": "1-3 sentences, specific and surprising",
      "value": 1170, "unit": "°C",   // optional, for stat
      "year": 1783,                   // optional, for timeline (negative = BCE; use millions-of-years as negative years too, e.g. -66000000)
      "image": "img/pahoehoe.jpg",    // optional, must exist in img/
      "source": { "title": "USGS Volcano Hazards", "url": "https://..." },
      "weirdness": 0.4               // 0-1 how strange/delightful
    }
  ],

  "datasets": [
    {
      "id": "lava-flow-ds1",
      "title": "Eruption temperatures by lava type",
      "unit": "°C",
      "points": [ { "label": "Basalt", "value": 1150 } ],
      "source": { "title": "...", "url": "https://..." }
    }
  ],

  "images": [
    {
      "file": "img/pahoehoe.jpg",
      "caption": "Pahoehoe lava, Kilauea",
      "author": "USGS / J.D. Griggs",
      "license": "Public domain",     // only PD, CC0, CC BY, CC BY-SA
      "sourceUrl": "https://commons.wikimedia.org/wiki/File:..."
    }
  ]
}
```

Targets per topic: 20-30 findings, 2-4 datasets (5-20 points each), 6-10 images.
