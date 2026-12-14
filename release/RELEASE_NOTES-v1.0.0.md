# roster-to-draft v1.0.0

Rebuilds the Madden NFL 27 `CAREERDRAFT-2026DC` class from `ROSTER-Official` plus franchise visual saves.

## Output

- 395 records (257 drafted, 138 undrafted)
- 2,673,650 bytes
- SHA-256 `937392946EF616BF3DF9461FC8A21C8B9F84542F10E694C73419AC3D93F96BC4`

## Requirements

- Windows x64
- Node.js 26 or newer
- .NET 10 runtime (the zip includes a compiled extractor; the SDK is only needed to rebuild it)

## Run

1. Download and extract `roster-to-draft-v1.0.0-win-x64.zip`.
2. Open a terminal in the extracted `roster-to-draft` folder.
3. Run:

```powershell
.\roster-to-draft.cmd --force
```

The default output is `out\CAREERDRAFT-2026DC`.

Use `--roster-save`, `--base`, `--templates`, `--visual`, and `--out` to point at your own saves. See `README.md` for the full command line.

## Verify

```powershell
.\verify.cmd --draft "out\CAREERDRAFT-2026DC"
```

To compare against a reference file:

```powershell
.\verify.cmd --draft "out\CAREERDRAFT-2026DC" --reference "C:\path\to\CAREERDRAFT-2026DC"
```

Source saves are opened read-only. Existing output files are not replaced unless `--force` is supplied.
