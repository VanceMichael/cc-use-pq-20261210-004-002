import { asInteger, asList, asName, asObject, digest, expect, jsonBytes, MAX_FRAME } from '../index/fields.js';
import type { Anchor, Reel } from '../index/reel.js';
import { intakeSpools, type Received } from './intake.js';

export const MAX_SELECTION = 1024;

export interface SelectionEntry {
  shot: string;
  frame: number;
}

export interface SelectionList {
  id: string;
  edition: string;
  entries: SelectionEntry[];
}

export interface EditionReel {
  edition: string;
  ordinal: number;
  copy: string;
  first: number;
  count: number;
  anchors: Anchor[];
  source: Received['source'];
}

export interface OnlyIn {
  edition: string;
  copies: string[];
  ordinals: number[];
}

export interface EditionCorrespondence {
  editions: [string, string];
  paired: { key: string; editions: [EditionReel, EditionReel] }[];
  onlyIn: OnlyIn[];
}

export type TraceStatus = 'paired' | 'edition-only' | 'ambiguous';

export interface TraceAnchor {
  frame: number;
  skip: number;
  address: number;
  signal: number;
}

export interface TraceTarget extends EditionReel {
  targetFrame: number;
  nearestAnchor: TraceAnchor;
}

export interface TraceRow extends SelectionEntry {
  status: TraceStatus;
  target: TraceTarget | null;
  candidates: number | null;
  reason: string | null;
}

export interface TraceReport {
  id: string;
  selection: string;
  sourceEdition: string;
  targetEdition: string;
  rows: TraceRow[];
}

export function selectionOf(value: unknown): SelectionList {
  const raw = asObject(value, ['id', 'edition', 'entries'], 'selection list');
  const list: SelectionList = {
    id: asName(raw.id, 'selection'),
    edition: asName(raw.edition, 'edition'),
    entries: asList(raw.entries, MAX_SELECTION, entryOf, 'selection entries'),
  };
  const keys = new Set<string>();
  for (const entry of list.entries) {
    const key = entry.shot + '@' + entry.frame;
    expect(!keys.has(key), 'field', 'selection list repeats a shot frame');
    keys.add(key);
  }
  return list;
}

function entryOf(value: unknown): SelectionEntry {
  const raw = asObject(value, ['shot', 'frame'], 'selection entry');
  return {
    shot: asName(raw.shot, 'shot'),
    frame: asInteger(raw.frame, 0, MAX_FRAME - 1, 'selection frame'),
  };
}

/**
 * Content fingerprint of the picture carried by a reel. Copy names, edition
 * labels, reel numbers, byte budget and sample addresses are deliberately
 * excluded: the same picture delivered under another name or from another
 * depot must still match, while a similarly named reel with different
 * picture must never match.
 */
export function contentKey(reel: Reel): string {
  return digest(jsonBytes({
    format: reel.format,
    rate: reel.rate,
    count: reel.count,
    locators: reel.anchors.map(anchor => ({ frame: anchor.frame - reel.first, signal: anchor.signal })),
  }));
}

function toEditionReel(hit: Received): EditionReel {
  return {
    edition: hit.reel.edition,
    ordinal: hit.reel.ordinal,
    copy: hit.reel.copy,
    first: hit.reel.first,
    count: hit.reel.count,
    anchors: hit.reel.anchors,
    source: hit.source,
  };
}

export function buildCorrespondence(
  received: readonly Received[],
  editions: [string, string],
): EditionCorrespondence {
  const [sourceEdition, targetEdition] = editions;
  expect(sourceEdition !== targetEdition, 'field', 'cross-edition trace needs two different editions');
  const groups = new Map<string, EditionReel[]>();
  const present = new Set<string>();
  for (const hit of received) {
    const edition = hit.reel.edition;
    if (edition !== sourceEdition && edition !== targetEdition) {
      continue;
    }
    present.add(edition);
    const row = toEditionReel(hit);
    const key = contentKey(hit.reel);
    const group = groups.get(key);
    if (group) {
      group.push(row);
    } else {
      groups.set(key, [row]);
    }
  }
  expect(present.has(sourceEdition), 'field', 'no reels found for the source edition');
  expect(present.has(targetEdition), 'field', 'no reels found for the target edition');

  const paired: EditionCorrespondence['paired'] = [];
  const onlyIn: OnlyIn[] = [];
  for (const [key, reels] of [...groups].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const source = reels.filter(reel => reel.edition === sourceEdition)
      .sort((a, b) => a.ordinal - b.ordinal || (a.copy < b.copy ? -1 : 1));
    const target = reels.filter(reel => reel.edition === targetEdition)
      .sort((a, b) => a.ordinal - b.ordinal || (a.copy < b.copy ? -1 : 1));
    if (source.length && target.length) {
      paired.push({ key, editions: [source[0]!, target[0]!] });
    } else {
      const side = source.length ? source : target;
      onlyIn.push({
        edition: side[0]!.edition,
        copies: [...new Set(side.map(reel => reel.copy))].sort(),
        ordinals: [...new Set(side.map(reel => reel.ordinal))].sort((a, b) => a - b),
      });
    }
  }
  onlyIn.sort((a, b) => (a.edition < b.edition ? -1 : 1) || a.ordinals[0]! - b.ordinals[0]!);
  return { editions: [sourceEdition, targetEdition], paired, onlyIn };
}

function nearestAnchor(reel: EditionReel, frame: number): TraceAnchor {
  let low = 0;
  let high = reel.anchors.length;
  while (high - low > 1) {
    const middle = (low + high) >>> 1;
    if (reel.anchors[middle]!.frame <= frame) {
      low = middle;
    } else {
      high = middle;
    }
  }
  const anchor = reel.anchors[low]!;
  return { frame: anchor.frame, skip: frame - anchor.frame, address: anchor.offset, signal: anchor.signal };
}

function traceRow(entry: SelectionEntry, correspondence: EditionCorrespondence): TraceRow {
  const [sourceEdition, targetEdition] = correspondence.editions;
  const matches: { source: EditionReel; target: EditionReel }[] = [];
  for (const { editions } of correspondence.paired) {
    const [source, target] = editions;
    const offset = entry.frame - source.first;
    if (offset >= 0 && offset < source.count) {
      matches.push({ source, target });
    }
  }
  if (matches.length === 0) {
    const exclusive = correspondence.onlyIn.find(side => side.edition === sourceEdition);
    return {
      ...entry,
      status: 'edition-only',
      target: null,
      candidates: null,
      reason: 'frame belongs to picture content that exists only in ' + sourceEdition +
        (exclusive ? '; never carried under a similar name in ' + targetEdition : ''),
    };
  }
  if (matches.length > 1) {
    return {
      ...entry,
      status: 'ambiguous',
      target: null,
      candidates: matches.length,
      reason: 'frame maps to more than one ' + targetEdition + ' reel; the source reel itself is ambiguous',
    };
  }
  const { source, target } = matches[0]!;
  const targetFrame = target.first + (entry.frame - source.first);
  return {
    ...entry,
    status: 'paired',
    target: { ...target, targetFrame, nearestAnchor: nearestAnchor(target, targetFrame) },
    candidates: null,
    reason: null,
  };
}

function assemble(
  received: readonly Received[],
  selection: SelectionList,
  targetEdition: string,
): TraceReport {
  const correspondence = buildCorrespondence(received, [selection.edition, targetEdition]);
  const rows = selection.entries.map(entry => traceRow(entry, correspondence));
  const report = { selection: selection.id, sourceEdition: selection.edition, targetEdition, rows };
  return { ...report, id: digest(jsonBytes(report)) };
}

export function traceSelection(inputs: readonly Buffer[], selectionInput: unknown): TraceReport {
  const selection = selectionOf(selectionInput);
  const { received } = intakeSpools(inputs);
  const candidates = [...new Set(received.map(hit => hit.reel.edition)
    .filter(edition => edition !== selection.edition))].sort();
  expect(candidates.length > 0, 'field', 'no other edition is available for cross-edition tracing');
  expect(candidates.length === 1, 'field',
    'more than one other edition is present; name the target edition explicitly');
  return assemble(received, selection, candidates[0]!);
}

export function traceBetweenEditions(
  inputs: readonly Buffer[],
  selectionInput: unknown,
  targetEdition: string,
): TraceReport {
  const selection = selectionOf(selectionInput);
  const named = asName(targetEdition, 'target edition');
  return assemble(intakeSpools(inputs).received, selection, named);
}
