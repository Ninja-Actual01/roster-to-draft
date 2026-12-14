# roster-to-draft

Rebuilds the Madden NFL 27 `CAREERDRAFT-2026DC` class from `ROSTER-Official` plus franchise visual saves.

The target output is:

- **395 records** (257 drafted, 138 undrafted)
- **2,673,650 bytes**
- **SHA-256 `937392946EF616BF3DF9461FC8A21C8B9F84542F10E694C73419AC3D93F96BC4`**

Source saves are opened read-only. The tool never calls a franchise/roster save routine.

## Requirements

- Windows x64
- Node.js 26 or newer (the builder uses the built-in `zstd` support required by `madden-franchise`)
- .NET 10 SDK to build the C# roster extractor from source
- .NET 10 runtime to run the prebuilt extractor from the release zip

The release zip already includes `node_modules` and a compiled `roster-extract.dll`. It does not need `npm install` or `dotnet build`.

## Quick start (release zip)

Download `roster-to-draft-v1.0.0-win-x64.zip` from the GitHub release:

https://github.com/Ninja-Actual01/roster-to-draft/releases/latest

Extract it and run:

```powershell
cd roster-to-draft
.\roster-to-draft.cmd --force
```

The default output is:

```text
out\CAREERDRAFT-2026DC
```

The default source paths target the original author's save layout. To use another layout, pass paths explicitly or use a JSON config:

```powershell
.\roster-to-draft.cmd `
  --roster-save "C:\path\to\ROSTER-Official" `
  --base "C:\path\to\CAREERDRAFT-2027DC" `
  --templates "C:\path\to\CAREERDRAFT-2025WII" `
  --visual "C:\path\to\CAREER-BUNGLES-AUTOSAVE" `
  --visual "C:\path\to\CAREER-BUNGLES" `
  --visual "C:\path\to\CAREER-M27PINKSLIPS" `
  --out "out\CAREERDRAFT-2026DC" `
  --force
```

## Setup from source

```powershell
git clone <this-repo>
cd roster-to-draft
npm ci
```

The C# extractor is built automatically the first time the builder runs.

## Build

From the repository root:

```powershell
.\roster-to-draft.cmd
```

or:

```powershell
npm run build
```

or:

```powershell
node src/build.mjs
```

By default this reads the source saves listed in `src/config.mjs` and writes:

```text
out\CAREERDRAFT-2026DC
```

The output file is written atomically. If it already exists, the command refuses to replace it unless `--force` is supplied.

## Verify

Verify structure and the target hash:

```powershell
node src/verify.mjs --draft "out/CAREERDRAFT-2026DC"
```

Compare byte-for-byte with the delivered reference:

```powershell
node src/verify.mjs `
  --draft "out/CAREERDRAFT-2026DC" `
  --reference "C:\Users\Ninja\Documents\Madden NFL 27\saves\CAREERDRAFT-2026DC"
```

The release zip also contains `verify.cmd` for the same check.

## Command line

```text
node src/build.mjs [options]

--roster-save <path>     ROSTER-Official save
--roster-json <path>     Use an existing extractor JSON instead of running the extractor
--base <path>            Base draft file used for header/container/filler
--templates <path>       Fallback appearance template class
--visual <path>          Franchise visual source; repeat in priority order
--out <path>             Output draft file
--year <number>          Header year (default 2026)
--expected-sha256 <hex>  Expected output hash
--config <path>          JSON config file with any of the above keys
--extractor-dll <path>   Use a specific roster-extract.dll
--work-dir <path>        Work directory for roster.json and build-report.json
--force                  Allow replacing an existing output file
--allow-mismatch         Do not fail when the output hash differs
--verbose                Print more detail
--no-verify              Skip the expected-hash check
```

A JSON config can replace the defaults. Start from `config.example.json`:

```powershell
node src/build.mjs --config config.example.json
```

Example with explicit sources:

```powershell
node src/build.mjs `
  --roster-save "C:\Users\Ninja\Documents\Madden NFL 27\saves\ROSTER-Official" `
  --base "C:\Users\Ninja\Documents\Madden NFL 27\saves\CAREERDRAFT-2027DC" `
  --templates "C:\Users\Ninja\Documents\Madden NFL 27\saves\CAREERDRAFT-2025WII" `
  --visual "C:\Users\Ninja\AppData\Local\Temp\opencode\CAREER-BUNGLES-AUTOSAVE-copy" `
  --visual "C:\Users\Ninja\AppData\Local\Temp\opencode\CAREER-BUNGLES-copy" `
  --visual "C:\Users\Ninja\AppData\Local\Temp\opencode\CAREER-M27PINKSLIPS-copy" `
  --out "out\CAREERDRAFT-2026DC"
```

`bin\roster-to-draft.cmd` is a small Windows wrapper around the same builder.

## Build the release zip

```powershell
powershell -ExecutionPolicy Bypass -File .\build-release.ps1
```

This runs `npm ci`, builds the extractor in Release mode, stages the app, and writes:

```text
release\roster-to-draft-v1.0.0-win-x64.zip
```

The staging folder is removed after the zip is created.

## How it works

1. **Roster extraction** - the C# extractor parses the TDB2 `PLAY` table with the MaddenSaveConverter `RosterFile` reader and emits every player with `PYRP=0`.
2. **Class order** - prospects are sorted by:
   - `PDRO` ascending
   - `PDPI` ascending
   - `POVR` descending
   - `PLNA` ascending
   - `PFNA` ascending
3. **Visual matching** - franchise player records are searched in source priority order:
   1. `CAREER-BUNGLES-AUTOSAVE-copy`
   2. `CAREER-BUNGLES-copy`
   3. `CAREER-M27PINKSLIPS-copy`

   `ContractStatus = Draft` records are skipped; `Deleted` records are included. The first match per prospect wins. An exact `PLYR_ASSETNAME` match to the roster `PEPS` is preferred; if none exists, a normalized first+last name match is used.
4. **Appearance transform** - the matched player's `CharacterVisuals.RawData` JSON is copied, with:
   - `genericHeadName` taken from the player's `GenericHeadAssetName`
   - the Base loadout's `CharacterBodyType` element set to `<CharacterBodyType>_BodyType`
   - a top-level `bodyType` only when the body type is not `Standard`
   - all other loadouts, elements, blends and `skinTone` preserved
5. **Fallback appearances** - unmatched players use `CAREERDRAFT-2025WII`. Same-position templates are scored by `abs(PHGT diff) + abs(PWGT diff)`, then height diff, weight diff, and template record index. The selected record's appearance JSON is copied as-is.
6. **Record layout** - each 5,876-byte record receives names, the 90-byte stat block, asset name, `PSTM`, zeroed gap bytes, and a 5,632-byte zero-padded appearance block.
7. **Appearance shift** - header appearance = prospect 0; record `N` appearance = prospect `N+1`; the final record duplicates the last prospect.
8. **Container** - the base `CAREERDRAFT-2027DC` file supplies the header/version/container and the unused trailing record slots. Only the year, count, header appearance, and first 395 records are replaced.

The run writes `work/build-report.json` with source paths, match counts, fallback mappings, byte size and hash.

## Appearance fallbacks

The current roster produces 17 fallback appearances:

| Prospect | Template record | Slot |
|---|---:|---:|
| Kolbe Katsis | 101 | 102 |
| Robert Henry Jr. | 113 | 114 |
| Malik McClain | 165 | 166 |
| Skyler Thomas | 231 | 232 |
| Harrison Wallace III | 68 | 69 |
| Gregory Desrosiers | 37 | 38 |
| Kenneth Harris | 245 | 246 |
| Rodney McGraw | 301 | 302 |
| Bryson Eason | 287 | 288 |
| Jaden Keller | 221 | 222 |
| Sean Fresch | 99 | 100 |
| Erick Hunter | 160 | 161 |
| CJ Donaldson | 303 | 304 |
| Mason Murphy | 90 | 91 |
| Maximus Pulley | 159 | 160 |
| Bishop Fitzgerald | 95 | 96 |
| Albert Reese IV | 190 | 191 |

## Notes

- The Football Asset Editor installed on this machine exposes plugin CLI interfaces, but the public `0.1.760` and `0.1.890` releases do not ship the `football` CLI host. This project therefore uses the save formats directly and does not depend on the editor.
- The C# extractor source is vendored under `extractor/` from the MaddenSaveConverter TDB2 reader so the app remains reproducible without an external checkout.
- `madden-franchise` is pinned to `4.3.6`. The builder imports its ESM entry point directly because the bundled CJS entry hits a zstd error under Node 26.
