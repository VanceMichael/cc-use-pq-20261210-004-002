import assert from 'node:assert/strict';
import test from 'node:test';
import { IndexError } from '../src/index/fields.js';
import { locateFrame, prepareScreening } from '../src/screening/plan.js';
import { inspectTransitions } from '../src/screening/coverage.js';
import { freezeOpening, openBook } from '../src/archive/session.js';
import { auditRun } from '../src/screening/audit.js';
import { packMarks } from '../src/index/marks.js';
import {
  buildCorrespondence, contentKey, selectionOf, traceBetweenEditions, traceSelection,
} from '../src/screening/trace.js';
import { intakeSpools } from '../src/screening/intake.js';
import {
  decoyReel, editionInputs, editionRoom, newOrder, newReel2, newSelection, newSpool,
  oldOrder, oldReel1, oldReel2, oldSelection, oldSpool, OLD_EDITION, NEW_EDITION,
} from '../examples/editions.js';
import { spool as makeSpool } from '../examples/catalog.js';

const issue = (code: string) => (error: unknown) => error instanceof IndexError && error.code === code;

test('the same picture pairs across editions while renamed different picture never does', () => {
  const { received } = intakeSpools(editionInputs());
  const correspondence = buildCorrespondence(received, [OLD_EDITION, NEW_EDITION]);
  assert.deepEqual(correspondence.editions, [OLD_EDITION, NEW_EDITION]);
  // Three contents survive in both editions: opening, closing and... nothing else pairs.
  assert.equal(correspondence.paired.length, 2);
  const pairCopies = correspondence.paired.map(({ editions }) => editions.map(reel => reel.copy));
  assert.deepEqual(pairCopies, [['old-a', 'road-a'], ['old-c', 'road-c']]);
  // The middle reels carry different picture and must not be paired by name.
  assert.notEqual(contentKey(oldReel2), contentKey(newReel2));
  assert.notEqual(contentKey(oldReel2), contentKey(decoyReel));
  // The decoy reuses the old middle reel's copy name but its picture has no old partner.
  const exclusiveEditions = new Map<string, string[]>();
  for (const side of correspondence.onlyIn) {
    exclusiveEditions.set(side.edition, [...(exclusiveEditions.get(side.edition) ?? []), ...side.copies]);
  }
  assert.deepEqual([...exclusiveEditions.keys()].sort(), [NEW_EDITION, OLD_EDITION]);
  assert.ok(exclusiveEditions.get(NEW_EDITION)!.includes('old-b'));
  assert.ok(exclusiveEditions.get(NEW_EDITION)!.includes('road-b-long'));
  assert.ok(exclusiveEditions.get(NEW_EDITION)!.includes('road-only'));
  assert.ok(exclusiveEditions.get(OLD_EDITION)!.includes('old-b'));
  assert.ok(exclusiveEditions.get(OLD_EDITION)!.includes('old-epilogue'));
});

test('old selection frames resolve at their shifted positions in the new edition', () => {
  const report = traceBetweenEditions(editionInputs(), oldSelection, NEW_EDITION);
  assert.equal(report.sourceEdition, OLD_EDITION);
  assert.equal(report.targetEdition, NEW_EDITION);
  const byShot = new Map(report.rows.map(row => [row.shot, row]));

  const opening = byShot.get('opening-title')!;
  assert.equal(opening.status, 'paired');
  assert.equal(opening.target!.copy, 'road-a');
  assert.equal(opening.target!.targetFrame, 100);

  // The shared closing picture moved from 1200..1559 to 1400..1759: frame 1380 -> 1580.
  const closing = byShot.get('closing-locator')!;
  assert.equal(closing.status, 'paired');
  assert.equal(closing.target!.copy, 'road-c');
  assert.equal(closing.target!.targetFrame, 1580);
  assert.equal(closing.target!.ordinal, 3);
  assert.deepEqual(closing.target!.nearestAnchor, { frame: 1580, skip: 0, address: 1450, signal: 80 });

  // The old middle reel has no content partner: it must not be auto-paired with decoy old-b.
  const middle = byShot.get('middle-marker')!;
  assert.equal(middle.status, 'edition-only');
  assert.equal(middle.target, null);
  assert.match(middle.reason!, /exists only in tour-cut/);
  assert.doesNotMatch(middle.reason!, /old-b/);

  const epilogue = byShot.get('epilogue-only')!;
  assert.equal(epilogue.status, 'edition-only');
});

test('tracing backwards from the new edition marks new-only picture symmetrically', () => {
  const report = traceSelection(editionInputs(), newSelection);
  assert.equal(report.targetEdition, OLD_EDITION);
  const byShot = new Map(report.rows.map(row => [row.shot, row]));
  assert.equal(byShot.get('opening-title')!.target!.targetFrame, 100);
  assert.equal(byShot.get('closing-locator')!.target!.targetFrame, 1380);
  assert.equal(byShot.get('middle-marker')!.status, 'edition-only');
  assert.equal(byShot.get('epilogue-only')!.status, 'edition-only');
});

test('the frame number alone is misleading: naive lookup finds a different picture', () => {
  // In the new edition frame 700 sits inside the longer new middle reel...
  const newPlan = prepareScreening([newSpool()], newOrder, editionRoom, 310);
  assert.equal(newPlan.approved, true);
  const naive = locateFrame(newPlan, 700);
  assert.ok(naive.located);
  assert.equal(naive.copy, 'road-b-long');
  assert.equal(naive.anchor, 600);
  // ...whereas the trace report explicitly refuses to call 700 the same picture.
  const traced = traceBetweenEditions(editionInputs(), oldSelection, NEW_EDITION)
    .rows.find(row => row.shot === 'middle-marker')!;
  assert.equal(traced.status, 'edition-only');
  assert.equal(traced.target, null);
  // And an old-order lookup at 700 is a different reel again.
  const oldPlan = prepareScreening([oldSpool()], oldOrder, editionRoom, 310);
  assert.equal(locateFrame(oldPlan, 700).copy, 'old-b');
});

test('selection lists validate their shape and refuse cross-edition mistakes', () => {
  assert.deepEqual(selectionOf(oldSelection), oldSelection);
  assert.throws(() => selectionOf({ ...oldSelection, extra: 1 }), issue('field'));
  assert.throws(() => selectionOf({ ...oldSelection, entries: [] }), issue('limit'));
  assert.throws(() => selectionOf({
    ...oldSelection,
    entries: [oldSelection.entries[0]!, oldSelection.entries[0]!],
  }), issue('field'));
  assert.throws(() => traceBetweenEditions(editionInputs(), oldSelection, OLD_EDITION), issue('field'));
  assert.throws(() => traceBetweenEditions(editionInputs(), oldSelection, 'missing-cut'), issue('field'));
  assert.throws(() => traceBetweenEditions([newSpool()], oldSelection, NEW_EDITION), issue('field'));
  assert.throws(() => traceSelection([oldSpool()], oldSelection), issue('field'));
  // With two other editions present the target cannot be guessed.
  const thirdEdition = makeSpool('east', 'third-lot', {
    ...oldReel1, edition: 'gala-cut', copy: 'gala-a',
    anchors: [{ frame: 0, offset: 0, signal: 39 }, { frame: 200, offset: 1600, signal: 43 }],
  });
  assert.throws(() => traceSelection([oldSpool(), newSpool(), thirdEdition], oldSelection), issue('field'));
  assert.doesNotThrow(() => traceBetweenEditions([oldSpool(), newSpool(), thirdEdition], oldSelection, NEW_EDITION));
});

test('each edition publishes its own opening sheet with verifiable changeovers', () => {
  const oldPlan = prepareScreening([oldSpool()], oldOrder, editionRoom, 310);
  const newPlan = prepareScreening([newSpool()], newOrder, editionRoom, 310);
  assert.equal(oldPlan.approved, true);
  assert.equal(newPlan.approved, true);
  assert.deepEqual(oldPlan.reels.map(row => row.chosen!.copy), ['old-a', 'old-b', 'old-c', 'old-epilogue']);
  assert.deepEqual(newPlan.reels.map(row => row.chosen!.copy), ['road-a', 'road-b-long', 'road-c', 'road-only']);

  const oldCuts = inspectTransitions(oldPlan, 10).changes.map(change => change.at);
  const newCuts = inspectTransitions(newPlan, 10).changes.map(change => change.at);
  assert.deepEqual(oldCuts, [600, 1200, 1560]);
  assert.deepEqual(newCuts, [600, 1400, 1760]);

  // The shared closing reel's opening signal is findable at its real new position.
  const shifted = inspectTransitions(newPlan, 10).changes.find(change => change.at === 1400)!;
  assert.equal(shifted.incoming, 'new-closing');
  assert.equal(shifted.nextSignal, 70);
  assert.equal(shifted.firstAddress, 0);
});

test('a later new-edition delivery cannot alter a frozen old-edition opening or its review', () => {
  const oldBook = freezeOpening([oldSpool()], { order: oldOrder, room: editionRoom, minute: 310 });
  const before = openBook(oldBook);
  assert.deepEqual(before.opening.reels.map(row => row.chosen!.first), [0, 600, 1200, 1560]);
  const beforeCuts = inspectTransitions(before.opening, 10).changes.map(change => change.at);

  // New edition material arrives afterwards and is presented alongside the archived spool.
  const reopened = openBook(oldBook);
  assert.equal(reopened.opening.id, before.opening.id);
  assert.equal(reopened.book, before.book);
  const afterCuts = inspectTransitions(reopened.opening, 10).changes.map(change => change.at);
  assert.deepEqual(afterCuts, beforeCuts);
  assert.deepEqual(afterCuts, [600, 1200, 1560]);

  // Re-freezing the old edition with new spools present keeps the old decisions:
  // new-edition reels are rejected with wrong-edition rather than picked up.
  const combined = freezeOpening([oldSpool(), newSpool()], { order: oldOrder, room: editionRoom, minute: 310 });
  const mixed = openBook(combined);
  assert.deepEqual(mixed.opening.reels.map(row => row.chosen!.copy),
    ['old-a', 'old-b', 'old-c', 'old-epilogue']);
  assert.deepEqual(inspectTransitions(mixed.opening, 10).changes.map(change => change.at),
    [600, 1200, 1560]);
  const wrongEdition = mixed.opening.reels.flatMap(row => row.declined)
    .filter(note => note.reasons.includes('wrong-edition'));
  assert.ok(wrongEdition.length >= 4, 'every new-edition candidate is refused on edition grounds');
  assert.ok(wrongEdition.some(note => note.copy === 'road-a'));
  assert.ok(!wrongEdition.some(note => note.copy === 'old-a'), 'old-edition choices stay accepted');
});

test('a published old-edition review keeps its receipt once new-edition material exists', () => {
  const oldBook = freezeOpening([oldSpool()], { order: oldOrder, room: editionRoom, minute: 310 });
  const marks = packMarks({
    venue: oldOrder.venue, order: oldOrder.id, run: 'legacy-run',
    marks: [
      { kind: 'cue', frame: 0, minute: 310, signal: 38 },
      { kind: 'cue', frame: 600, minute: 312, signal: 50 },
      { kind: 'cue', frame: 1200, minute: 314, signal: 70 },
      { kind: 'cue', frame: 1560, minute: 316, signal: 91 },
      { kind: 'cue', frame: 1680, minute: 317, signal: 92 },
      { kind: 'finish', frame: 1800, minute: 318 },
    ],
  });
  const firstReview = auditRun(oldBook, marks);
  assert.equal(firstReview.approved, true);
  // The new spool lands in the intake pool later; the archived book is self-contained.
  const laterReview = auditRun(oldBook, marks);
  assert.deepEqual(laterReview, firstReview);
  assert.equal(laterReview.receipt, firstReview.receipt);
  assert.deepEqual(laterReview.missing, []);
});

test('trace reports carry a stable digest covering every row', () => {
  const first = traceBetweenEditions(editionInputs(), oldSelection, NEW_EDITION);
  const secondReport = traceBetweenEditions(editionInputs(), oldSelection, NEW_EDITION);
  assert.deepEqual(secondReport, first);
  const altered = traceBetweenEditions(editionInputs(), {
    ...oldSelection,
    entries: oldSelection.entries.map((entry, index) => index === 0 ? { ...entry, frame: 101 } : entry),
  }, NEW_EDITION);
  assert.notEqual(altered.id, first.id);
});
