import { EXPECTED_SHA256 } from './constants.mjs';

export const DEFAULT_CONFIG = Object.freeze({
  rosterSave: 'C:/Users/Ninja/Documents/Madden NFL 27/saves/ROSTER-Official',
  base: 'C:/Users/Ninja/Documents/Madden NFL 27/saves/CAREERDRAFT-2027DC',
  templates: 'C:/Users/Ninja/Documents/Madden NFL 27/saves/CAREERDRAFT-2025WII',
  visuals: [
    'C:/Users/Ninja/AppData/Local/Temp/opencode/CAREER-BUNGLES-AUTOSAVE-copy',
    'C:/Users/Ninja/AppData/Local/Temp/opencode/CAREER-BUNGLES-copy',
    'C:/Users/Ninja/AppData/Local/Temp/opencode/CAREER-M27PINKSLIPS-copy',
  ],
  out: 'out/CAREERDRAFT-2026DC',
  year: 2026,
  expectedSha256: EXPECTED_SHA256,
});
