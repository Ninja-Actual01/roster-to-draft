#!/usr/bin/env node
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { DRAFT } from './constants.mjs';
import { DEFAULT_CONFIG } from './config.mjs';
import {
  buildPlayerIndex,
  buildStats,
  encodeAppearance,
  findVisualMatch,
  loadFranchiseClass,
  parseTemplateRecords,
  prospectName,
  sortProspects,
  toU16,
  writeCString,
  appearanceForProspect,
} from './lib.mjs';

const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function usage() {
  console.log(`roster-to-draft

Build a CAREERDRAFT class from a ROSTER save plus franchise visual saves.

Usage:
  node src/build.mjs [options]

Options:
  --roster-save <path>     ROSTER-Official save (default from src/config.mjs)
  --roster-json <path>     Use an existing extractor JSON instead of running the C# extractor
  --base <path>            Base draft file used for header/container/filler (default CAREERDRAFT-2027DC)
  --templates <path>       Fallback appearance template class (default CAREERDRAFT-2025WII)
  --visual <path>          Franchise visual source; repeat in priority order
  --out <path>             Output draft file (default out/CAREERDRAFT-2026DC)
  --year <number>          Header year (default 2026)
  --expected-sha256 <hex>  Expected output hash (default target hash)
  --config <path>          JSON config file with any of the above keys
  --extractor-dll <path>   Use a specific roster-extract.dll
  --work-dir <path>        Work directory for roster.json and build-report.json
  --force                  Allow replacing an existing output file
  --allow-mismatch         Do not fail when the output hash differs from expected
  --verbose                Print more detail
  --no-verify              Skip the expected-hash check
  -h, --help               Show this help

The source saves are never modified. The output is written atomically.
`);
}

function expandHome(value) {
  const text = String(value);
  if (text === '~') return os.homedir();
  if (text.startsWith('~/') || text.startsWith('~\\')) {
    return path.join(os.homedir(), text.slice(2));
  }
  return text;
}

function resolvePath(value, base = process.cwd()) {
  const expanded = expandHome(value);
  return path.isAbsolute(expanded) ? path.normalize(expanded) : path.resolve(base, expanded);
}

function parseArgs(argv) {
  const cli = {
    visuals: [],
    force: false,
    allowMismatch: false,
    verbose: false,
    verify: true,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      usage();
      process.exit(0);
    }
    if (arg === '--force') { cli.force = true; continue; }
    if (arg === '--allow-mismatch') { cli.allowMismatch = true; continue; }
    if (arg === '--verbose') { cli.verbose = true; continue; }
    if (arg === '--no-verify') { cli.verify = false; continue; }
    if (!arg.startsWith('--')) {
      throw new Error(`unexpected argument: ${arg}`);
    }

    const equals = arg.indexOf('=');
    const key = equals >= 0 ? arg.slice(2, equals) : arg.slice(2);
    const value = equals >= 0 ? arg.slice(equals + 1) : argv[++i];
    if (value === undefined) throw new Error(`missing value for --${key}`);

    switch (key) {
      case 'config': cli.config = value; break;
      case 'roster-save': cli.rosterSave = value; break;
      case 'roster-json': cli.rosterJson = value; break;
      case 'base': cli.base = value; break;
      case 'templates': cli.templates = value; break;
      case 'visual': cli.visuals.push(value); break;
      case 'out': cli.out = value; break;
      case 'year': cli.year = Number(value); break;
      case 'expected-sha256': cli.expectedSha256 = value; break;
      case 'extractor-dll': cli.extractorDll = value; break;
      case 'work-dir': cli.workDir = value; break;
      default: throw new Error(`unknown option --${key}`);
    }
  }

  return cli;
}

function assertFile(filePath, label) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    throw new Error(`${label} not found: ${filePath}`);
  }
}

function runDotnet(args) {
  const result = spawnSync('dotnet', args, { cwd: APP_ROOT, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`dotnet ${args[0]} failed with exit code ${result.status}`);
  }
}

async function readJson(filePath) {
  return JSON.parse(await fsp.readFile(filePath, 'utf8'));
}

async function getRosterJson(cfg) {
  if (cfg.rosterJson) {
    assertFile(cfg.rosterJson, 'roster JSON');
    return cfg.rosterJson;
  }

  assertFile(cfg.rosterSave, 'ROSTER save');
  let dll = cfg.extractorDll
    ? resolvePath(cfg.extractorDll)
    : path.join(APP_ROOT, 'extractor', 'bin', 'Release', 'net10.0', 'roster-extract.dll');

  if (!fs.existsSync(dll)) {
    console.log('Building roster extractor...');
    runDotnet(['build', '-c', 'Release', path.join(APP_ROOT, 'extractor', 'RosterDump.csproj')]);
  }
  if (!fs.existsSync(dll)) {
    throw new Error(`roster extractor not found after build: ${dll}`);
  }

  await fsp.mkdir(cfg.workDir, { recursive: true });
  const output = path.join(cfg.workDir, 'roster.json');
  console.log(`Extracting PYRP=0 players from ${cfg.rosterSave}`);
  runDotnet([dll, cfg.rosterSave, output]);
  return output;
}

async function loadFranchiseModule() {
  const localRequire = createRequire(import.meta.url);
  const esmPath = localRequire.resolve('madden-franchise/dist/index.mjs');
  const mod = await import(pathToFileURL(esmPath).href);
  return mod.default ?? mod.FranchiseFile ?? mod;
}

function protectSources(cfg, outputPath) {
  const output = path.resolve(outputPath).toLowerCase();
  const sources = [
    cfg.rosterSave,
    cfg.base,
    cfg.templates,
    ...cfg.visuals,
  ].filter(Boolean);

  for (const source of sources) {
    if (path.resolve(source).toLowerCase() === output) {
      throw new Error(`refusing to overwrite source save: ${source}`);
    }
  }
}

async function writeOutput(outputPath, buffer, force) {
  if (fs.existsSync(outputPath) && !force) {
    throw new Error(`output already exists (use --force to replace): ${outputPath}`);
  }

  await fsp.mkdir(path.dirname(outputPath), { recursive: true });
  const temporary = `${outputPath}.tmp-${process.pid}`;
  try {
    await fsp.writeFile(temporary, buffer);
    if (fs.existsSync(outputPath)) await fsp.rm(outputPath, { force: true });
    await fsp.rename(temporary, outputPath);
  } catch (error) {
    await fsp.rm(temporary, { force: true }).catch(() => {});
    throw error;
  }
}

let activeConfig = null;

async function main() {
  const cli = parseArgs(process.argv.slice(2));
  const fileConfig = cli.config
    ? await readJson(resolvePath(cli.config))
    : {};

  const cfg = { ...DEFAULT_CONFIG, ...fileConfig };
  for (const key of [
    'rosterSave', 'rosterJson', 'base', 'templates', 'out', 'year',
    'expectedSha256', 'extractorDll', 'workDir',
  ]) {
    if (cli[key] !== undefined) cfg[key] = cli[key];
  }
  if (cli.visuals.length) cfg.visuals = cli.visuals;
  cfg.force = cli.force;
  cfg.allowMismatch = cli.allowMismatch;
  cfg.verbose = cli.verbose;
  cfg.verify = cli.verify;

  cfg.rosterSave = resolvePath(cfg.rosterSave);
  if (cfg.rosterJson) cfg.rosterJson = resolvePath(cfg.rosterJson);
  cfg.base = resolvePath(cfg.base);
  cfg.templates = resolvePath(cfg.templates);
  cfg.visuals = cfg.visuals.map((visual) => resolvePath(visual));
  cfg.out = resolvePath(cfg.out, APP_ROOT);
  cfg.workDir = resolvePath(cfg.workDir ?? path.join(APP_ROOT, 'work'), APP_ROOT);
  if (cfg.extractorDll) cfg.extractorDll = resolvePath(cfg.extractorDll);
  cfg.year = Number(cfg.year);
  if (!Number.isInteger(cfg.year) || cfg.year < 0 || cfg.year > 65535) {
    throw new Error(`invalid --year value: ${cfg.year}`);
  }
  activeConfig = cfg;

  assertFile(cfg.base, 'base draft');
  assertFile(cfg.templates, 'template draft');
  for (const visual of cfg.visuals) assertFile(visual, 'visual source');
  await fsp.mkdir(cfg.workDir, { recursive: true });

  const rosterJson = await getRosterJson(cfg);
  const roster = await readJson(rosterJson);
  const players = (roster.players ?? []).filter((player) => Number(player.PYRP) === 0);
  if (!players.length) throw new Error('no PYRP=0 players found in roster JSON');
  if (players.length > DRAFT.fullRecordSlots) {
    throw new Error(`too many players (${players.length}); maximum is ${DRAFT.fullRecordSlots}`);
  }

  const prospects = sortProspects(players);
  if (prospects.length !== 395) {
    console.warn(`warning: expected 395 prospects, found ${prospects.length}`);
  }

  const templateBuffer = await fsp.readFile(cfg.templates);
  const templates = parseTemplateRecords(templateBuffer);
  if (cfg.verbose) console.log(`Loaded ${templates.length} fallback templates`);

  const Franchise = await loadFranchiseModule();
  const appearances = new Array(prospects.length).fill(null);
  const sourceSummaries = [];

  for (let sourceIndex = 0; sourceIndex < cfg.visuals.length; sourceIndex++) {
    const sourcePath = cfg.visuals[sourceIndex];
    console.log(`Loading visual source ${sourceIndex + 1}/${cfg.visuals.length}: ${sourcePath}`);
    const source = await loadFranchiseClass(sourcePath, Franchise);
    const index = buildPlayerIndex(source.player);
    let used = 0;
    let byAsset = 0;
    let byName = 0;

    for (let i = 0; i < prospects.length; i++) {
      if (appearances[i]) continue;
      const prospect = prospects[i];
      const match = findVisualMatch(index, prospect);
      if (!match) continue;

      try {
        appearances[i] = appearanceForProspect(prospect, match, source, templates);
      } catch (error) {
        throw new Error(`visual for ${prospectName(prospect)}: ${error.message}`);
      }
      used++;
      if (match.how === 'asset') byAsset++;
      else byName++;
    }

    sourceSummaries.push({
      path: source.path,
      matched: used,
      asset: byAsset,
      name: byName,
    });
    console.log(`  matched ${used} (asset ${byAsset}, name ${byName})`);
  }

  const fallbacks = [];
  for (let i = 0; i < prospects.length; i++) {
    if (appearances[i]) continue;
    const prospect = prospects[i];
    try {
      const appearance = appearanceForProspect(prospect, null, null, templates);
      appearances[i] = appearance;
      fallbacks.push({
        index: i,
        prospect: prospectName(prospect),
        position: prospect.PPOS,
        height: prospect.PHGT,
        weight: prospect.PWGT,
        templateIndex: appearance.templateIndex,
        templateSlot: appearance.templateSlot,
        template: appearance.templateName,
      });
    } catch (error) {
      throw new Error(`fallback appearance for ${prospectName(prospect)}: ${error.message}`);
    }
  }

  console.log(`Matched visuals: ${prospects.length - fallbacks.length}`);
  console.log(`Fallback visuals: ${fallbacks.length}`);
  for (const fallback of fallbacks) {
    console.log(
      `  ${fallback.prospect} -> template ${fallback.templateIndex} ` +
      `(slot ${fallback.templateSlot}, ${fallback.template})`,
    );
  }

  const appearanceBuffers = appearances.map((appearance, index) => {
    if (!appearance?.json) {
      throw new Error(`missing appearance for ${prospectName(prospects[index])}`);
    }
    return encodeAppearance(appearance.json);
  });

  const base = await fsp.readFile(cfg.base);
  if (base.length !== DRAFT.expectedFileSize) {
    console.warn(
      `warning: base file is ${base.length} bytes; expected ${DRAFT.expectedFileSize}`,
    );
  }

  const output = Buffer.from(base);
  output.writeUInt16LE(cfg.year, DRAFT.yearOffset);
  output.writeUInt16LE(prospects.length, DRAFT.countOffset);
  appearanceBuffers[0].copy(output, DRAFT.headerAppearanceOffset);

  for (let i = 0; i < prospects.length; i++) {
    const prospect = prospects[i];
    const recordOffset = DRAFT.firstRecordOffset + i * DRAFT.recordStride;
    output.fill(0, recordOffset, recordOffset + DRAFT.recordStride);

    writeCString(output, recordOffset + DRAFT.firstNameOffset, DRAFT.firstNameLength, prospect.PFNA);
    writeCString(output, recordOffset + DRAFT.lastNameOffset, DRAFT.lastNameLength, prospect.PLNA);
    buildStats(prospect).copy(output, recordOffset + DRAFT.statsOffset);
    writeCString(output, recordOffset + DRAFT.assetOffset, DRAFT.assetLength, prospect.PEPS);
    output.writeUInt16LE(toU16(prospect.PSTM), recordOffset + DRAFT.pstmOffset);

    const appearanceIndex = Math.min(i + 1, appearanceBuffers.length - 1);
    appearanceBuffers[appearanceIndex].copy(
      output,
      recordOffset + DRAFT.appearanceOffset,
    );
  }

  protectSources(cfg, cfg.out);
  await writeOutput(cfg.out, output, cfg.force);

  const hash = crypto.createHash('sha256').update(output).digest('hex').toUpperCase();
  console.log(`Wrote ${cfg.out}`);
  console.log(`records=${prospects.length} bytes=${output.length} sha256=${hash}`);

  const expected = cfg.expectedSha256 ? String(cfg.expectedSha256).toUpperCase() : '';
  let hashOk = true;
  if (cfg.verify && expected) {
    hashOk = hash === expected;
    if (hashOk) {
      console.log('SHA-256 matches expected target.');
    } else {
      console.error(`SHA-256 mismatch: expected ${expected}`);
      if (!cfg.allowMismatch) process.exitCode = 1;
    }
  }

  const report = {
    generatedAt: new Date().toISOString(),
    year: cfg.year,
    records: prospects.length,
    bytes: output.length,
    sha256: hash,
    expectedSha256: expected || null,
    hashOk,
    source: {
      rosterSave: cfg.rosterSave,
      rosterJson,
      base: cfg.base,
      templates: cfg.templates,
      visuals: sourceSummaries,
    },
    matchCounts: {
      visual: prospects.length - fallbacks.length,
      fallback: fallbacks.length,
    },
    fallbacks,
  };
  await fsp.writeFile(
    path.join(cfg.workDir, 'build-report.json'),
    `${JSON.stringify(report, null, 2)}\n`,
  );
}

main().catch((error) => {
  console.error(`ERROR: ${error.message}`);
  if (activeConfig?.verbose && error.stack) console.error(error.stack);
  process.exit(1);
});
