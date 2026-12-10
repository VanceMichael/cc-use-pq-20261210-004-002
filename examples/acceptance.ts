import assert from 'node:assert/strict';
import { freezeOpening,openBook } from '../src/archive/session.js';
import { scanSpool } from '../src/index/spool.js';
import { auditRun } from '../src/screening/audit.js';
import { inspectTransitions } from '../src/screening/coverage.js';
import { locateFrame,prepareScreening } from '../src/screening/plan.js';
import { traceBetweenEditions } from '../src/screening/trace.js';
import { marksFile,order,room,spare,withBadSecond } from './catalog.js';
import {
  editionInputs, editionRoom, newOrder, newSelection, newSpool, oldOrder,
  oldSelection, oldSpool, OLD_EDITION, NEW_EDITION,
} from './editions.js';

const sources=[withBadSecond(),spare()];
const inspection=scanSpool(sources[0]!);
assert.deepEqual(inspection.entries.map(x=>x.health),['good','broken']);
const plan=prepareScreening(sources,order,room,310);
assert.deepEqual(plan.reels.map(x=>x.chosen?.copy),['main-a','spare-b']);
const at=locateFrame(plan,800);
assert.ok(at.located && at.address===1300 && at.skip===20);
const book=freezeOpening(sources,{order,room,minute:310});
const opened=openBook(book);
assert.equal(opened.opening.id,plan.id);
const transitions=inspectTransitions(opened.opening,25);
assert.equal(transitions.changes[0]?.sourceChanged,true);
const observed=auditRun(book,marksFile());
assert.equal(observed.approved,true);
assert.equal(observed.interruptions[0]?.frame,200);

// A revised edition arrives mid-tour: the same picture is traced by content, never by copy name.
const forward=traceBetweenEditions(editionInputs(),oldSelection,NEW_EDITION);
const forwardRows=new Map(forward.rows.map(row=>[row.shot,row]));
assert.equal(forwardRows.get('closing-locator')!.target!.targetFrame,1580);
assert.equal(forwardRows.get('middle-marker')!.status,'edition-only');
const backward=traceBetweenEditions(editionInputs(),newSelection,OLD_EDITION);
const backwardRows=new Map(backward.rows.map(row=>[row.shot,row]));
assert.equal(backwardRows.get('closing-locator')!.target!.targetFrame,1380);
assert.equal(backwardRows.get('epilogue-only')!.status,'edition-only');

// Each edition gets its own opening sheet; the shared closing reel lands at its shifted cut.
const oldPlan=prepareScreening([oldSpool()],oldOrder,editionRoom,310);
const newPlan=prepareScreening([newSpool()],newOrder,editionRoom,310);
assert.deepEqual(inspectTransitions(oldPlan,10).changes.map(change=>change.at),[600,1200,1560]);
assert.deepEqual(inspectTransitions(newPlan,10).changes.map(change=>change.at),[600,1400,1760]);

// The already frozen old-edition opening keeps its transitions after the new delivery.
const oldBook=freezeOpening([oldSpool()],{order:oldOrder,room:editionRoom,minute:310});
const reopened=openBook(oldBook);
assert.deepEqual(inspectTransitions(reopened.opening,10).changes.map(change=>change.at),[600,1200,1560]);
const withNewMaterial=openBook(freezeOpening([oldSpool(),newSpool()],{order:oldOrder,room:editionRoom,minute:310}));
assert.deepEqual(withNewMaterial.opening.reels.map(row=>row.chosen!.copy),
  ['old-a','old-b','old-c','old-epilogue']);

console.log(JSON.stringify({decoded:inspection.entries.map(entry=>entry.health),opening:opened.verified,
  candidates:plan.reels.map(x=>x.chosen?.copy),address:at.address,skip:at.skip,audited:observed.approved,
  editions:{old:OLD_EDITION,new:NEW_EDITION},
  closingFrame:forwardRows.get('closing-locator')!.target!.targetFrame,
  exclusiveShot:forwardRows.get('middle-marker')!.status,
  newCuts:inspectTransitions(newPlan,10).changes.map(change=>change.at)}));
