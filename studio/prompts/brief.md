# Brief

## Format
- {{formatName}}, {{width}}x{{height}}, 30 fps, MP4. Set the root composition and every scene to this size. Compose for this frame; never crop another aspect into it.
- Video type: {{recipeLabel}}. Target length {{duration}}.
{{formatSafe}}

## The approved script
- Build the approved SCRIPT.json without questions or stops.
- {{spokenRule}}
- Each scene's `onScreen` is shown verbatim; its `visual`, `motion`, `transition` and `block` are that scene's brief.
- Facts on screen must match SCRIPT.json: add no number, round none differently, derive no new claim.
{{sourceRule}}

## Read before STAGE: voice
The hyperframes skill is in `.claude/skills/hyperframes/`. Read these from it:
{{readList}}

## Look (binding)
- ground `{{ground}}` · ink `{{ink}}` · accent `{{accent}}`
- type: {{type}}
- caption style: {{captionStyle}} · voice tone: {{voiceTone}} · music: {{musicMood}}
- {{paletteRule}}
- SPEC.md's LOOK line uses these hexes. Turn the type direction into a face, weight, px size and tracking (bundled faces, or `@font-face` to a file in `assets/fonts/`), and the look into the rules of one medium with numbers (grain %, shadow offset/blur/opacity, stroke width). The accent is rationed: the keyword, the payoff, the last line.

## Approved concept
- device: {{device}} · form: {{form}}
- Spectacle beat: {{spectacle}}. It happens once, at its scene, at full speed; give it its own frame range in SPEC.md's SHOTS. Everything else stays restrained so it lands.

{{worldSection}}## Film language
{{filmLanguage}}

## Voice
{{voiceRule}}

## Captions
{{captionRule}}

## Sound plan
{{soundPlan}}

## Assets (binding)
- The manifest in "Assets in this video" at the end of this file is binding. `assets/manifest.json` has the full records, and `assets/characters/<id>/rig.json` names the SVG groups and their pivots.
- People and objects come only from manifest files. Never draw a person, face, hand or object from circles and rectangles, not even a small one.
- An asset marked `unavailable` is replaced by typography, a diagram or a registry block, never by improvised shapes.
- Animate a character by swapping pose variants in place (same canvas, same anchor), or by rotating the named SVG groups around the pivots in `rig.json`. Place a variant by its `anchors`.
- Keep each file's licence and credit with the project; show a credit on screen only if the manifest asks for one.

## Ready-made parts
- Before hand-building any named visual (a background, texture, transition, camera move, title or caption style), use the HyperFrames registry: `npx hyperframes catalog --query "<what the beat should do, in English>" --json`, then `npx hyperframes add <name> --json`. Take the largest unit that fits, then restyle it to the look's hexes and the world. `CATALOG.md`, when present, already lists the best fits per scene. Wire items as `.claude/skills/hyperframes-registry/references/wiring-blocks.md` and `wiring-components.md` say.

## Never (put these in SPEC.md's BANNED line)
- a dark void with small things floating in it;
- glow, bloom or particles as decoration;
- three cards in a row (or any row of feature or KPI cards);
- bullets or bullet slides;
- the logo docked in a corner;
- text over a dimmed screenshot;
- a fade out then a fade in between scenes.

## The end
- End on a settled frame: everything has landed and the last line holds at least 2 s. Only the world behind may keep a slow drift; titles stay dead still. Never end on a transition's hand-off frame or cut off mid-move.

## Video type rules: {{recipeLabel}}
{{recipeBuild}}

## Delivery
- Final render: `{{renderPath}}` (relative to this folder). Then check it with `npx hyperframes audio {{renderPath}} --json`.
