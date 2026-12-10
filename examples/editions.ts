import type { Reel } from '../src/index/reel.js';
import type { ProjectionRoom, ScreeningOrder } from '../src/venue/contract.js';
import type { SelectionList } from '../src/screening/trace.js';
import { spool as makeSpool } from './catalog.js';

/**
 * Two independently packed editions of the same program.
 *
 * Old edition `tour-cut`   : reel 1 (0..599),  reel 2 (600..1199), reel 3 (1200..1559)
 * New edition `road-cut`   : reel 1 (0..599),  reel 2 (600..1399, longer), reel 3 (1400..1759, shifted)
 *
 * Reel 1 and the final reel carry identical picture content (same local
 * frames and signals) in both editions, so content-based tracing must pair
 * them regardless of where the final reel lands in the new screening.
 * `road-only` exists solely in the new edition; `old-only` solely in the
 * old one. `decoy-b` deliberately reuses the old middle reel's copy name in
 * the new edition while carrying completely different picture: name-based
 * matching would wrongly pair it, content-based matching must not.
 */
export const OLD_EDITION = 'tour-cut';
export const NEW_EDITION = 'road-cut';
const format = 'wide' as const;
const rate = 24 as const;

export const oldReel1: Reel = {
  edition: OLD_EDITION, copy: 'old-a', ordinal: 1, kind: 'projection', format, rate,
  first: 0, count: 600, bytes: 4800,
  anchors: [{ frame: 0, offset: 0, signal: 38 }, { frame: 200, offset: 1600, signal: 42 }, { frame: 400, offset: 3200, signal: 47 }],
};
export const oldReel2: Reel = {
  edition: OLD_EDITION, copy: 'old-b', ordinal: 2, kind: 'projection', format, rate,
  first: 600, count: 600, bytes: 4800,
  anchors: [{ frame: 600, offset: 0, signal: 50 }, { frame: 800, offset: 1600, signal: 54 }, { frame: 1000, offset: 3200, signal: 58 }],
};
export const oldReel3: Reel = {
  edition: OLD_EDITION, copy: 'old-c', ordinal: 3, kind: 'projection', format, rate,
  first: 1200, count: 360, bytes: 2900,
  anchors: [{ frame: 1200, offset: 0, signal: 70 }, { frame: 1380, offset: 1450, signal: 80 }],
};
export const oldOnly: Reel = {
  edition: OLD_EDITION, copy: 'old-epilogue', ordinal: 4, kind: 'projection', format, rate,
  first: 1560, count: 240, bytes: 1900,
  anchors: [{ frame: 1560, offset: 0, signal: 91 }, { frame: 1680, offset: 950, signal: 92 }],
};

export const newReel1: Reel = {
  ...oldReel1, edition: NEW_EDITION, copy: 'road-a',
};
export const newReel2: Reel = {
  edition: NEW_EDITION, copy: 'road-b-long', ordinal: 2, kind: 'projection', format, rate,
  first: 600, count: 800, bytes: 6400,
  anchors: [{ frame: 600, offset: 0, signal: 51 }, { frame: 900, offset: 2400, signal: 55 }, { frame: 1200, offset: 4800, signal: 59 }],
};
export const newReel3: Reel = {
  ...oldReel3, edition: NEW_EDITION, copy: 'road-c', first: 1400,
  anchors: [{ frame: 1400, offset: 0, signal: 70 }, { frame: 1580, offset: 1450, signal: 80 }],
};
export const newOnly: Reel = {
  edition: NEW_EDITION, copy: 'road-only', ordinal: 4, kind: 'projection', format, rate,
  first: 1760, count: 240, bytes: 1900,
  anchors: [{ frame: 1760, offset: 0, signal: 95 }, { frame: 1880, offset: 950, signal: 96 }],
};
/** Same copy name as the old middle reel, different edition, different picture. */
export const decoyReel: Reel = {
  edition: NEW_EDITION, copy: 'old-b', ordinal: 5, kind: 'projection', format, rate,
  first: 2000, count: 200, bytes: 1600,
  anchors: [{ frame: 2000, offset: 0, signal: 12 }, { frame: 2100, offset: 800, signal: 13 }],
};

export const oldSpool = () => makeSpool('east', 'legacy-lot', oldReel1, oldReel2, oldReel3, oldOnly);
export const newSpool = () => makeSpool('east', 'road-lot', newReel1, newReel2, newReel3, newOnly, decoyReel);
export const editionInputs = () => [oldSpool(), newSpool()];

export const oldOrder: ScreeningOrder = {
  id: 'legacy-evening', venue: 'river-hall', edition: OLD_EDITION, format, rate,
  earliest: 300, latest: 329,
  windows: [
    { id: 'old-opening', first: 0, last: 600, openSignal: 38 },
    { id: 'old-middle', first: 600, last: 1200, openSignal: 50 },
    { id: 'old-closing', first: 1200, last: 1560, openSignal: 70 },
    { id: 'old-epilogue', first: 1560, last: 1800, openSignal: 91 },
  ],
};

export const newOrder: ScreeningOrder = {
  id: 'road-evening', venue: 'river-hall', edition: NEW_EDITION, format, rate,
  earliest: 300, latest: 339,
  windows: [
    { id: 'new-opening', first: 0, last: 600, openSignal: 38 },
    { id: 'new-middle', first: 600, last: 1400, openSignal: 51 },
    { id: 'new-closing', first: 1400, last: 1760, openSignal: 70 },
    { id: 'new-epilogue', first: 1760, last: 2000, openSignal: 95 },
  ],
};

export const editionRoom: ProjectionRoom = {
  id: 'river-hall', depot: ['east', 'west'], formats: ['wide'], rates: [24],
  maxReelBytes: 7000, maxSeekFrames: 299, mirrorAllowed: true,
};

/** Selection list written at the venue that kept the old edition's frame numbers. */
export const oldSelection: SelectionList = {
  id: 'legacy-list', edition: OLD_EDITION,
  entries: [
    { shot: 'opening-title', frame: 100 },
    { shot: 'middle-marker', frame: 700 },
    { shot: 'closing-locator', frame: 1380 },
    { shot: 'epilogue-only', frame: 1680 },
  ],
};

/** Selection list written at the venue that already uses the new edition's frames. */
export const newSelection: SelectionList = {
  id: 'road-list', edition: NEW_EDITION,
  entries: [
    { shot: 'opening-title', frame: 100 },
    { shot: 'middle-marker', frame: 700 },
    { shot: 'closing-locator', frame: 1580 },
    { shot: 'epilogue-only', frame: 1880 },
  ],
};
