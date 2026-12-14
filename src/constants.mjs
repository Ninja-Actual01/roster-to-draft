export const DRAFT = Object.freeze({
  yearOffset: 0x16,
  countOffset: 0x42,
  headerAppearanceOffset: 0x46,
  firstRecordOffset: 0x1646,
  recordStride: 5876,
  firstNameOffset: 0,
  firstNameLength: 21,
  lastNameOffset: 21,
  lastNameLength: 49,
  statsOffset: 70,
  statsLength: 90,
  assetOffset: 160,
  assetLength: 32,
  gapOffset: 192,
  gapLength: 52,
  pstmOffset: 202,
  appearanceOffset: 244,
  appearanceLength: 5632,
  fullRecordSlots: 454,
  expectedFileSize: 2673650,
});

export const STAT_FIELDS = Object.freeze({
  pre: ['PAGE', 'PHGT', 'PWGT', 'PPOS', 'PLTY', 'PJEN', 'POVR'],
  ratings1: [
    'PACC', 'PAGI', 'PAWR', 'PBCV', 'PBSG', 'PBSK', 'PBKT', 'PCAR', 'PCTH',
    'PLCI', 'PELU', 'PFMS', 'PLHT', 'PLIB', 'PINJ', 'PLJM', 'PJMP', 'PKAC',
    'PKPR', 'PKRT', 'PLBK',
  ],
  body: ['PLMC', 'PPBF', 'PPBS', 'PPBK'],
  ratings2: [
    'PPLA', 'PLPR', 'PLPM', 'PLPE', 'PLPU', 'PLRL', 'PDRR', 'PMRR', 'SRRN',
    'PRBF', 'PRBS', 'PRBK', 'PRSE', 'PLSC', 'PSPD', 'PLSM', 'PSTA', 'PLSA',
    'PSTR', 'PTAK', 'PTAD', 'PTAM', 'PTHA', 'PTAS', 'PTOR', 'PTHP', 'PTUP',
    'PTGH', 'PLTR', 'PLZC', 'PYCF', 'PROL', 'PCBT',
  ],
});

export const EXPECTED_SHA256 =
  '937392946EF616BF3DF9461FC8A21C8B9F84542F10E694C73419AC3D93F96BC4';
