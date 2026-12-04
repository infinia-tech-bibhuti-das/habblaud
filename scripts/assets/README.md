# Habblaud assets (AI images + pixel art)

Habblaud's brand, UI illustrations and wall art. OpenRouter image models draw the images, which Python
post-processing turns into real pixel art: a crisp grid, a limited palette, no dithering, binary alpha and
upscaling only with NEAREST. Characters and furniture are **not** here: they are procedural (`client/src/art`).

```
scripts/assets/
  specs.json            recipe for each asset: model, aspect ratio, prompt, styles and post-processing parameters
  generate.mjs          calls OpenRouter (Node 24, no dependencies), with cache, retries, budget and log
  postprocess.py        CLI: processes the raw images and composes brand, icons, frames, og-image and manifest
  pixelops.py           image operations (chroma key, grid detection, mode reduction, palette...)
  pixelart.py           hand-drawn pixel art: 32/16 px mark, bitmap font and the "Habblaud" sign
  test_pixelops.py      tests (stdlib unittest)
  generation-log.json   every request: model, exact prompt, file, cost and chosen takes
  .cache/               (ignored) raw/ = raw image in use, takes/ = all takes, contact-sheet.png
client/public/assets/   final output, served by Vite at /assets/ (manifest.json describes everything)
```

## Usage

Requirements: Node 24, the `OPENROUTER_KEY` variable exported (only to generate) and Python 3 with Pillow and numpy
(on this machine's macOS, `/usr/bin/python3` already has both in the user site-packages).

```sh
node scripts/assets/generate.mjs models            # models with image output
node scripts/assets/generate.mjs list              # assets and cache status
node scripts/assets/generate.mjs gen               # generates what is missing in .cache/raw/
node scripts/assets/generate.mjs gen poster-cat --force                          # new take
node scripts/assets/generate.mjs gen logo-mark --model openai/gpt-5.4-image-2 --as gpt   # alternative take
node scripts/assets/generate.mjs pick logo-mark gpt                              # adopts the alternative take
python3 -E scripts/assets/postprocess.py           # generates client/public/assets/** + manifest + contact sheet
python3 -E scripts/assets/postprocess.py --only painting-cat --out /tmp/test    # tests a single asset
python3 -E scripts/assets/test_pixelops.py         # tests (grid/downscale, chroma key, mode, font, marks)
```

- `gen` uses up to 2 retries per asset, runs with `--concurrency` (default 3) and refuses to exceed the budget
  (`--budget`, default 45 requests in the log). A lock (`.cache/generate.lock`) prevents two simultaneous runs,
  because one would overwrite the other's log.
- Post-processing is deterministic: run it as many times as you want, at no cost.
- The key only goes in the `Authorization` header: it is never printed, logged or written.
- `python3 -E` (not `-I`): `-I` disables the user site-packages, where Pillow and numpy are. `-E` still ignores
  `PYTHONPATH`. The scripts live in `scripts/assets/` and downloaded data in `.cache/` (another folder), so
  `sys.path` contains only our code.
- QA: open `scripts/assets/.cache/contact-sheet.png` (brand and wall art at 4x, illustration and og-image).

## Art direction (original prompts)

The prompts describe the style with generic words, without naming games, tilesets, artists or brands: a modern,
bright and cozy office, cool neutral grays, light porcelain tile, honey-colored wood, bluish glass, glowing blue
monitors, blue sofas with orange cushions, terracotta pots and colorful folders, a dark blue-gray outline (`#2b3245`)
and light coming from the upper left. The shared `pixel` style (in `specs.json`) also asks for original art, without
copying or imitating existing work.

The first takes of the logo and illustration used an earlier version of that style, which named third-party
commercial works as references. They were discarded and removed from the log; the logo, the hand-drawn marks based on
it, the icons, the og-image and the illustration were redone with the current prompts. Paintings and posters never
used that reference (their style is `wallart`/`poster`).

## Model choice

List from 2026-10-06: 11 models with `image` in `output_modalities`. I compared three strong models with the same
prompt (a "mountains" painting) and, for the logo, Flash and Pro with the same prompt, judging the result **after**
reducing to the native size, which is what appears in the game:

| Model | Raw | Reduced | Time | Cost/img |
|---|---|---|---|---|
| `google/gemini-3.1-flash-image` | bold flat shapes, clean magenta; irregular-sized "pixels" | **the most legible at 26x16 and 12x16** | ~10 s | ~US$ 0.07 |
| `google/gemini-3-pro-image` | rich, coherent pixel art, more regular grid | the best at native logo size and in scenes | ~25–35 s | ~US$ 0.14 |
| `openai/gpt-5.4-image-2` | the most detailed | too much detail: it becomes noise | 75–120 s | higher |

Decision:
- **Gemini 3.1 Flash Image** (default): paintings and posters. Large flat shapes survive 26x16 and 12x16; it is fast
  and cheap, which left budget to redo what came out weak.
- **Gemini 3 Pro Image**: logo and empty-office illustration. For the logo, the Flash takes had "pixels" off the grid
  (downscaling left noise in the windows); the Pro one comes out clean. For the illustration, it reproduces the
  game's own elements: light porcelain tile, white desks with blue monitors, a blue sofa with orange cushions, a water
  cooler, terracotta and colorful folders. That makes it coherent with the world.

## Post-processing pipeline

1. **Chroma key**: the background color is the median of the image border (the AI does not always get `#FF00FF`
   right), plus any clearly magenta tone (fringe). Small islands are removed.
2. **Downscaling** (`kind: native`): the AI draws on a grid of "large pixels" (~10 px per pixel in a 1024 image). A
   periodicity detector (a comb over color edges, on both axes, preferring the smallest divisor of the best period)
   finds the grid, and each block becomes one pixel (mode of the inner area). The result is the AI's native pixel art,
   lossless. That is how `logo-detailed.png` (78x86) is born.
3. **Mode reduction** (`art`, `poster`, `scene`): crop to the aspect ratio and reduce so each cell receives the most
   frequent color from an intermediate palette, without mixing colors. This gives crisp edges, unlike averaging.
   `darkBias` favors dark tones (outlines) or, if negative, light ones (lit windows).
4. **Palette**: median cut + k-means, **no dithering**. The `balance` option resamples by 1/frequency^b, so colors in
   small areas (the green of plants) do not disappear. With it, the scene fit in 32 colors. For the logo, `merge`
   combines nearly equal tones (RGB distance below the value) that k-means sometimes creates in the same flat area;
   one tone per material remains (24 colors).
5. **Finishing**: `despeckle` removes isolated pixels; a 1px `#2b3245` outline on posters; 3px frames (wood, black,
   white, gold) with light on top and left on paintings.

### What was drawn by hand (and why)

- **32x32 mark and 16x16 favicon** (`pixelart.py`). The AI's native art is 78x86 px, and reducing it to 32 or 16
  always scrambles windows and stripes. So the small mark is a "hinting" of the AI drawing: the same building (slab
  with a light edge, pot on the right, wood stripes, two blue screens on the 2nd floor, glass door with an awning),
  the same sampled palette, redrawn pixel by pixel. The AI version appears where there is room
  (`logo-detailed.png`, `icon-512.png`, og-image).
- **og-image sign and text**: reduced AI text becomes illegible, and Pixelify Sans at pixel sizes closes the opening
  of the "C" ("Oode Town"). That is why there is a custom proportional 5x7 bitmap font, with lowercase letters,
  descenders and Portuguese accents (á à â ã é ê í ó ô õ ú ç).

## Deliverables (`client/public/assets/`)

| File | Size | Note |
|---|---|---|
| `brand/logo-mark.png` / `@4x` | 32x32 / 128x128 | transparent, hand-drawn from the AI art |
| `brand/logo-detailed.png` | 78x86 | AI's native art (transparent) |
| `brand/favicon-16.png`, `favicon-32.png` | 16, 32 | transparent |
| `brand/apple-touch-icon.png`, `icon-192.png`, `icon-512.png` | 180, 192, 512 | banded sunset sky + sidewalk; 512 uses the detailed building |
| `brand/signage.png` / `@4x` | 64x16 / 256x64 | reception sign |
| `illustrations/empty-office.png` | 960x540 | 480x270 native, x2 NEAREST, 32 colors |
| `art/painting-*.png` (8) | 26x16 | just the canvas (no frame), for `rects.art` of the `painting` sprite |
| `art/painting-wide-*.png` (3) | 58x24 | lounge |
| `art/framed/painting-*.png` | 32x22 and 64x30 | same art with a 3px frame, occupying exactly 2 or 4 tiles |
| `art/poster-*.png` (6) | 12x16 | with outline; ids match the variants of the `poster` furniture |
| `og-image.png` | 1200x630 | 600x315 native x2 |

### manifest.json

```jsonc
{
  "version": 1,
  "brand": {
    "mark": { "file": "brand/logo-mark.png", "w": 32, "h": 32 },
    "markLarge": { "file": "brand/logo-mark@4x.png", "w": 128, "h": 128 },
    "markDetailed": { "file": "brand/logo-detailed.png", "w": 78, "h": 86 },   // extra
    "signage": { "file": "brand/signage.png", "w": 64, "h": 16 },
    "signageLarge": { "file": "brand/signage@4x.png", "w": 256, "h": 64 },    // extra
    "favicon16": "brand/favicon-16.png", "favicon32": "brand/favicon-32.png",
    "appleTouch": "brand/apple-touch-icon.png", "icon192": "brand/icon-192.png", "icon512": "brand/icon-512.png"
  },
  "illustrations": { "emptyOffice": { "file": "illustrations/empty-office.png", "w": 960, "h": 540, "scale": 2 } },
  "wallArt": [
    { "id": "painting-mountains", "kind": "painting", "file": "art/painting-mountains.png", "w": 26, "h": 16,
      "tiles": 2, "title": "Montanhas ao amanhecer", "framed": { "file": "art/framed/painting-mountains.png", "w": 32, "h": 22 } },
    { "id": "poster-coffee", "kind": "poster", "variant": "coffee", "file": "art/poster-coffee.png", "w": 12, "h": 16, "tiles": 1, "title": "Café" }
  ],
  "og": "og-image.png"
}
```

Paths are relative to `/assets/`. `w`/`h` are the file's. `tiles` is the width of the wall opening in tiles (poster 1,
painting 2, wide painting 4), useful for choosing the right art for each frame. For the illustration, `scale` indicates
the NEAREST upscale already applied (native = w/scale). The posters' `variant` is the variant value of the `poster`
furniture in `client/src/art/api.ts` (`ship_it` included).

## Budget and log

32 requests out of 45 in the log (25 Flash, 6 Pro, 1 GPT 5.4), no failures, ~US$ 2.58 reported by the API. The log
does not include the 10 discarded takes of the logo and illustration (see "Art direction"); the `n` numbers were
renumbered in sequence. The detail is in `generation-log.json`. `picks` records the takes adopted from comparisons
(`logo-mark@v2e`, `empty-office@v2a`, `painting-mountains@gemini31flash`). The entry for the Flash take of
`painting-mountains` was reconstructed (with no reported cost), because two parallel runs overwrote the log; that is
what motivated the lock. `specs.json` is the current recipe; the log keeps the exact prompt of each take (paintings
generated before the "full bleed" reinforcement in the `wallart` style used the previous version of that text, and
takes `logo-mark@v2a` through `@v2c` used previous versions of the logo prompt).
