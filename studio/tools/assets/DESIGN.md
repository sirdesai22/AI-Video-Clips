# Asset forge

Run from a video project folder: `npx tsx <studio>/tools/assets/cli.ts <command> ...`. Every command prints one JSON object on stdout and returns a non-zero exit code on failure.

| Command | Does | Owner |
| --- | --- | --- |
| `character <spec.json> [--out assets/characters]` | Renders every pose × expression of a `CharacterSpec` as SVG, writes `rig.json`, prints a `CharacterAsset`. | `character/` |
| `sheet <character-id> \| --all` | Writes a PNG contact sheet to `assets/_qa/` for visual QA. | `character/` |
| `icon <name> [--color #hex] [--size n]` | Copies a Lucide icon to `assets/icons/`. | `cli.ts`, `providers/` |
| `background <theme> [--colors a,b] [--width n --height n]` | Procedural SVG background to `assets/backgrounds/`. | `providers/` |
| `logo <domain>` | Logo through media-use's cascade; never redrawn. | `providers/` |
| `find <kind> "<query>"` | HeyGen asset search. Needs a HeyGen sign-in. | `providers/` |
| `generate <kind> "<prompt>"` | HeyGen image generation. Refuses unless `ASSET_AI=1`. | `providers/` |
| `manifest add <json> \| validate \| show` | Maintains `assets/manifest.json` (`AssetManifestSchema`). | `manifest.ts` |

Rules: a request nothing can serve is recorded with `status: "unavailable"` and a `reason`. The builder must not fake it with shapes. Characters come only from the kit or an AI provider, never from improvised code.
