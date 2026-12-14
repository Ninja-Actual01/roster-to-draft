#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DRAFT, EXPECTED_SHA256 } from './constants.mjs';
import { readCString } from './lib.mjs';

const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function usage() {
  console.log(`roster-to-draft verify

Usage:
  node src/verify.mjs [options]

Options:
  --draft <path>            Draft file to verify (default out/CAREERDRAFT-2026DC)
  --reference <path>        Also compare byte-for-byte with a reference draft
  --expected-sha256 <hex>   Expected SHA-256 (default target hash; use empty to skip)
  --year <number>           Expected header year (default 2026)
  --count <number>          Expected record count (default value at 0x42)
  --json                    Print a machine-readable report
  -h, --help                Show this help
`);
}

function parseArgs(argv) {
  const opts = {
    draft: path.resolve(APP_ROOT, 'out', 'CAREERDRAFT-2026DC'),
    reference: null,
    expectedSha256: EXPECTED_SHA256,
    year: 2026,
    count: null,
    json: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') { usage(); process.exit(0); }
    if (arg === '--json') { opts.json = true; continue; }
    if (!arg.startsWith('--')) throw new Error(`unexpected argument: ${arg}`);
    const equals = arg.indexOf('=');
    const key = equals >= 0 ? arg.slice(2, equals) : arg.slice(2);
    const value = equals >= 0 ? arg.slice(equals + 1) : argv[++i];
    if (value === undefined) throw new Error(`missing value for --${key}`);
    switch (key) {
      case 'draft': opts.draft = path.resolve(value); break;
      case 'reference': opts.reference = path.resolve(value); break;
      case 'expected-sha256': opts.expectedSha256 = value; break;
      case 'year': opts.year = Number(value); break;
      case 'count': opts.count = Number(value); break;
      default: throw new Error(`unknown option --${key}`);
    }
  }
  return opts;
}

function appearanceJson(buffer, offset) {
  const block = buffer.subarray(offset, offset + DRAFT.appearanceLength);
  const nul = block.indexOf(0);
  const end = nul < 0 ? block.length : nul;
  const text = block.subarray(0, end).toString('utf8');
  const trailing = block.subarray(end);
  return {
    text,
    value: JSON.parse(text),
    trailingZero: trailing.every((byte) => byte === 0),
  };
}

function compareBuffers(a, b) {
  const common = Math.min(a.length, b.length);
  let first = -1;
  let differences = 0;
  const ranges = [];
  let range = null;
  for (let i = 0; i < common; i++) {
    if (a[i] === b[i]) {
      if (range) { ranges.push(range); range = null; }
      continue;
    }
    differences++;
    if (first < 0) first = i;
    if (!range) range = { start: i, end: i + 1 };
    else range.end = i + 1;
  }
  if (range) ranges.push(range);
  const lengthDifference = a.length - b.length;
  return {
    equal: lengthDifference === 0 && differences === 0,
    firstDifference: first >= 0 ? first : (lengthDifference === 0 ? -1 : common),
    differences,
    lengthDifference,
    ranges: ranges.slice(0, 20),
  };
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const errors = [];
  const warnings = [];

  if (!fs.existsSync(opts.draft)) throw new Error(`draft not found: ${opts.draft}`);
  const buffer = fs.readFileSync(opts.draft);
  const hash = crypto.createHash('sha256').update(buffer).digest('hex').toUpperCase();

  if (buffer.length !== DRAFT.expectedFileSize) {
    warnings.push(`file size ${buffer.length} != expected ${DRAFT.expectedFileSize}`);
  }

  const year = buffer.readUInt16LE(DRAFT.yearOffset);
  if (opts.year !== null && year !== opts.year) {
    errors.push(`year ${year} != expected ${opts.year}`);
  }

  const count = buffer.readUInt16LE(DRAFT.countOffset);
  if (count < 1 || count > DRAFT.fullRecordSlots) {
    errors.push(`invalid record count ${count}`);
  }
  const expectedCount = opts.count ?? count;
  if (count !== expectedCount) {
    errors.push(`record count ${count} != expected ${expectedCount}`);
  }

  let headerAppearance = null;
  try {
    headerAppearance = appearanceJson(buffer, DRAFT.headerAppearanceOffset);
    if (!headerAppearance.trailingZero) errors.push('header appearance has nonzero padding');
  } catch (error) {
    errors.push(`header appearance JSON: ${error.message}`);
  }

  const records = [];
  for (let i = 0; i < count; i++) {
    const offset = DRAFT.firstRecordOffset + i * DRAFT.recordStride;
    if (offset + DRAFT.recordStride > buffer.length) {
      errors.push(`record ${i} extends beyond end of file`);
      break;
    }

    const fn = readCString(buffer, offset + DRAFT.firstNameOffset, DRAFT.firstNameLength);
    const ln = readCString(buffer, offset + DRAFT.lastNameOffset, DRAFT.lastNameLength);
    const asset = readCString(buffer, offset + DRAFT.assetOffset, DRAFT.assetLength);
    if (!fn) errors.push(`record ${i}: empty first name`);
    if (!ln) errors.push(`record ${i}: empty last name`);
    if (!asset) errors.push(`record ${i}: empty asset`);

    let appearance = null;
    try {
      appearance = appearanceJson(buffer, offset + DRAFT.appearanceOffset);
      if (!appearance.trailingZero) errors.push(`record ${i}: appearance has nonzero padding`);
    } catch (error) {
      errors.push(`record ${i}: appearance JSON: ${error.message}`);
    }

    let gapOk = true;
    for (let j = DRAFT.gapOffset; j < DRAFT.gapOffset + DRAFT.gapLength; j++) {
      if (j === DRAFT.pstmOffset || j === DRAFT.pstmOffset + 1) continue;
      if (buffer[offset + j] !== 0) { gapOk = false; break; }
    }
    if (!gapOk) errors.push(`record ${i}: nonzero bytes in record gap`);

    records.push({
      index: i,
      name: `${fn} ${ln}`,
      asset,
      appearanceOk: Boolean(appearance),
    });
  }

  let reference = null;
  if (opts.reference) {
    if (!fs.existsSync(opts.reference)) throw new Error(`reference not found: ${opts.reference}`);
    const referenceBuffer = fs.readFileSync(opts.reference);
    reference = {
      path: opts.reference,
      ...compareBuffers(buffer, referenceBuffer),
    };
    if (!reference.equal) {
      errors.push(
        `reference differs: ${reference.differences} byte(s), first at ` +
        `0x${reference.firstDifference.toString(16).toUpperCase()}`,
      );
    }
  }

  const expected = opts.expectedSha256 ? String(opts.expectedSha256).toUpperCase() : '';
  const hashOk = !expected || hash === expected;
  if (!hashOk) errors.push(`SHA-256 ${hash} != expected ${expected}`);

  const report = {
    ok: errors.length === 0,
    draft: opts.draft,
    bytes: buffer.length,
    year,
    count,
    sha256: hash,
    expectedSha256: expected || null,
    hashOk,
    headerAppearanceOk: Boolean(headerAppearance),
    records,
    reference,
    warnings,
    errors,
  };

  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`draft: ${opts.draft}`);
    console.log(`bytes: ${buffer.length}`);
    console.log(`year: ${year}`);
    console.log(`records: ${count}`);
    console.log(`sha256: ${hash}`);
    if (expected) console.log(`hash: ${hashOk ? 'OK' : 'MISMATCH'}`);
    if (reference) {
      console.log(
        `reference: ${reference.equal ? 'IDENTICAL' : 'DIFFERS'} ` +
        `(${reference.differences} byte(s))`,
      );
    }
    for (const warning of warnings) console.log(`warning: ${warning}`);
    for (const error of errors) console.log(`error: ${error}`);
    console.log(errors.length === 0 ? 'VERIFY OK' : 'VERIFY FAILED');
  }

  if (errors.length) process.exitCode = 1;
}

try {
  main();
} catch (error) {
  console.error(`ERROR: ${error.message}`);
  process.exit(1);
}
