import { DRAFT, STAT_FIELDS } from './constants.mjs';

export const field = (record, name) => record?.fields?.[name]?.value;

export function normalizeName(value) {
  return String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function prospectName(prospect) {
  return `${prospect.PFNA ?? ''} ${prospect.PLNA ?? ''}`.trim();
}

export function sortProspects(players) {
  return players.slice().sort((a, b) => {
    if (a.PDRO !== b.PDRO) return a.PDRO - b.PDRO;
    if (a.PDPI !== b.PDPI) return a.PDPI - b.PDPI;
    if (a.POVR !== b.POVR) return b.POVR - a.POVR;
    if (a.PLNA !== b.PLNA) return a.PLNA < b.PLNA ? -1 : 1;
    if (a.PFNA !== b.PFNA) return a.PFNA < b.PFNA ? -1 : 1;
    return 0;
  });
}

function toU8(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(255, Math.trunc(n))) & 0xff;
}

export function toU16(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(65535, Math.trunc(n))) & 0xffff;
}

export function isDrafted(prospect) {
  return Number(prospect.PDRO) !== 63;
}

export function buildStats(prospect) {
  const out = Buffer.alloc(DRAFT.statsLength);
  let cursor = 0;
  const put = (value) => { out[cursor++] = toU8(value); };

  out.writeUInt16LE(toU16(prospect.PCOL), 0);
  out.writeUInt16LE(toU16(prospect.PLBD), 2);
  cursor = 4;

  put(prospect.PAGE);
  put(prospect.PHGT);
  put(prospect.PWGT);
  put(0);
  put(prospect.PPOS);
  put(prospect.PLTY);
  put(prospect.PJEN);
  put(0);
  put(isDrafted(prospect) ? prospect.PDPI : 0);
  put(0);
  put(isDrafted(prospect) ? prospect.PDRO : 0);
  put(prospect.POVR);

  for (const name of STAT_FIELDS.ratings1) put(prospect[name]);
  put(127);
  for (const name of STAT_FIELDS.body) put(prospect[name]);
  put(Math.min(99, toU8(prospect.POVR) + 12));
  for (const name of STAT_FIELDS.ratings2) put(prospect[name]);

  const psxp = toU16(prospect.PSXP);
  put(0);
  put(0);
  put(psxp & 0xff);
  put((psxp >> 8) & 0xff);
  put(psxp & 0xff);
  put((psxp >> 8) & 0xff);
  put(prospect.PQBS);
  put(0);
  put(0);
  put(0);
  put(0);
  put(1);
  put(0);
  put(0);

  if (cursor !== DRAFT.statsLength) {
    throw new Error(`internal stats layout error: wrote ${cursor} bytes`);
  }
  return out;
}

export function writeCString(buffer, offset, length, value) {
  buffer.fill(0, offset, offset + length);
  const bytes = Buffer.from(String(value ?? ''), 'utf8');
  bytes.copy(buffer, offset, 0, Math.min(bytes.length, length));
}

export function readCString(buffer, offset, length) {
  const slice = buffer.subarray(offset, offset + length);
  const nul = slice.indexOf(0);
  return slice.subarray(0, nul < 0 ? slice.length : nul).toString('utf8');
}

export function encodeAppearance(json) {
  const out = Buffer.alloc(DRAFT.appearanceLength);
  const bytes = Buffer.from(json, 'utf8');
  if (bytes.length > DRAFT.appearanceLength) {
    throw new Error(`appearance JSON is ${bytes.length} bytes; maximum is ${DRAFT.appearanceLength}`);
  }
  bytes.copy(out);
  return out;
}

export function transformAppearance(playerRecord, rawJson) {
  const raw = JSON.parse(rawJson);
  const bodyType = field(playerRecord, 'CharacterBodyType');
  const genericHeadName = field(playerRecord, 'GenericHeadAssetName') ?? '';
  if (!bodyType) {
    throw new Error('matched player has no CharacterBodyType');
  }

  const result = {};
  if (bodyType !== 'Standard') result.bodyType = bodyType;
  result.genericHeadName = genericHeadName;
  result.loadouts = (raw.loadouts ?? []).map((loadout) => {
    const copy = { ...loadout };
    if (loadout.loadoutCategory === 'Base') {
      const elements = Array.isArray(loadout.loadoutElements)
        ? loadout.loadoutElements.map((element) => ({ ...element }))
        : [];
      const bodyElement = {
        itemAssetName: `${bodyType}_BodyType`,
        slotType: 'CharacterBodyType',
      };
      const index = elements.findIndex((element) => element.slotType === 'CharacterBodyType');
      if (index >= 0) elements[index] = { ...elements[index], ...bodyElement };
      else elements.unshift(bodyElement);
      copy.loadoutElements = elements;
    }
    return copy;
  });
  result.skinTone = raw.skinTone;
  return JSON.stringify(result);
}

export function buildPlayerIndex(playerTable) {
  const byAsset = new Map();
  const byName = new Map();

  for (const record of playerTable.records) {
    if (!record || record.isEmpty) continue;
    if (field(record, 'ContractStatus') === 'Draft') continue;

    const asset = String(field(record, 'PLYR_ASSETNAME') ?? '').trim();
    if (asset) {
      if (!byAsset.has(asset)) byAsset.set(asset, []);
      byAsset.get(asset).push(record);
    }

    const name = normalizeName(
      `${field(record, 'FirstName') ?? ''}${field(record, 'LastName') ?? ''}`,
    );
    if (name) {
      if (!byName.has(name)) byName.set(name, []);
      byName.get(name).push(record);
    }
  }

  return { byAsset, byName };
}

export function findVisualMatch(index, prospect) {
  const asset = String(prospect.PEPS ?? '').trim();
  if (asset && index.byAsset.has(asset)) {
    return { record: index.byAsset.get(asset)[0], how: 'asset' };
  }

  const name = normalizeName(`${prospect.PFNA ?? ''}${prospect.PLNA ?? ''}`);
  if (name && index.byName.has(name)) {
    return { record: index.byName.get(name)[0], how: 'name' };
  }

  return null;
}

export async function loadFranchiseClass(path, Franchise) {
  const franchise = await Franchise.create(path, { autoUnempty: false });
  const player = franchise.getTableByName('Player');
  const characterVisuals = franchise.getTableByName('CharacterVisuals');
  await player.readRecords();
  await characterVisuals.readRecords();
  return {
    path,
    franchise,
    player,
    characterVisuals,
    cvCache: new Map(),
  };
}

export function readCvRaw(source, row) {
  if (!Number.isInteger(row) || row < 0) {
    throw new Error(`invalid CharacterVisuals row ${row} from ${source.path}`);
  }
  if (source.cvCache.has(row)) return source.cvCache.get(row);

  let raw;
  try {
    raw = String(source.characterVisuals.records[row]?.fields?.RawData?.value ?? '');
  } catch (error) {
    throw new Error(
      `could not read CharacterVisuals row ${row} from ${source.path}: ${error.message}`,
    );
  }
  if (!raw) {
    throw new Error(`CharacterVisuals row ${row} in ${source.path} is empty`);
  }
  source.cvCache.set(row, raw);
  return raw;
}

export function appearanceForProspect(prospect, match, source, templates) {
  if (match) {
    const ref = String(field(match.record, 'CharacterVisuals') ?? '');
    const row = /^0+$/.test(ref) ? 0 : Number.parseInt(ref.slice(15), 2);
    if (!Number.isInteger(row)) {
      throw new Error(`invalid CharacterVisuals reference for ${prospectName(prospect)}`);
    }
    const raw = readCvRaw(source, row);
    return {
      kind: 'visual',
      row,
      source: source.path,
      how: match.how,
      json: transformAppearance(match.record, raw),
    };
  }

  const template = chooseFallbackTemplate(prospect, templates);
  return {
    kind: 'fallback',
    templateIndex: template.index,
    templateSlot: template.index + 1,
    templateName: `${template.fn} ${template.ln}`.trim(),
    json: template.json,
  };
}

export function parseTemplateRecords(buffer) {
  const count = buffer.readUInt16LE(DRAFT.countOffset);
  const records = [];
  for (let index = 0; index < count; index++) {
    const offset = DRAFT.firstRecordOffset + index * DRAFT.recordStride;
    const stats = buffer.subarray(
      offset + DRAFT.statsOffset,
      offset + DRAFT.statsOffset + DRAFT.statsLength,
    );
    const appStart = offset + DRAFT.appearanceOffset;
    const appBytes = buffer.subarray(appStart, appStart + DRAFT.appearanceLength);
    const nul = appBytes.indexOf(0);
    records.push({
      index,
      fn: readCString(buffer, offset + DRAFT.firstNameOffset, DRAFT.firstNameLength),
      ln: readCString(buffer, offset + DRAFT.lastNameOffset, DRAFT.lastNameLength),
      ppos: stats[8],
      height: stats[5],
      weight: stats[6],
      json: appBytes.subarray(0, nul < 0 ? appBytes.length : nul).toString('utf8'),
    });
  }
  return records;
}

export function chooseFallbackTemplate(prospect, templates) {
  const ppos = Number(prospect.PPOS);
  const height = Number(prospect.PHGT);
  const weight = Number(prospect.PWGT);
  const candidates = templates
    .filter((template) => template.ppos === ppos)
    .map((template) => {
      const heightDiff = Math.abs(height - template.height);
      const weightDiff = Math.abs(weight - template.weight);
      return {
        template,
        heightDiff,
        weightDiff,
        score: heightDiff + weightDiff,
      };
    })
    .sort((a, b) =>
      a.score - b.score ||
      a.heightDiff - b.heightDiff ||
      a.weightDiff - b.weightDiff ||
      a.template.index - b.template.index,
    );

  if (!candidates.length) {
    throw new Error(`no ${ppos} template found for ${prospectName(prospect)}`);
  }
  return candidates[0].template;
}
