const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(
  path.join(__dirname, '../js/campaign-tools.js'),
  'utf8'
);
const { isMasterNoteReminderEligible, isMasterNoteReminderPending, markMasterNoteReminderSeen } = vm.runInNewContext(
  `${source}\n({ isMasterNoteReminderEligible, isMasterNoteReminderPending, markMasterNoteReminderSeen })`
);

test('reminder can only be set for a future date later than note creation', () => {
  const today = '2026-12-14';
  assert.equal(isMasterNoteReminderEligible({
    date: '2026-12-15',
    createdDay: today
  }, today), true);
  assert.equal(isMasterNoteReminderEligible({
    date: today,
    createdDay: '2026-12-13'
  }, today), false);
  assert.equal(isMasterNoteReminderEligible({
    date: '2026-12-13',
    createdDay: '2026-12-12'
  }, today), false);
  assert.equal(isMasterNoteReminderEligible({
    date: '2026-12-14',
    createdDay: today
  }, today), false);
});

test('red dot remains until the due note is opened', () => {
  const dueNote = {
    date: '2026-12-14',
    createdDay: '2026-12-13',
    reminderEnabled: true,
    reminderSeenDate: ''
  };
  assert.equal(isMasterNoteReminderPending(dueNote, '2026-12-14'), true);
  assert.equal(isMasterNoteReminderPending(dueNote, '2026-12-15'), false);
  assert.equal(markMasterNoteReminderSeen(dueNote, '2026-12-14'), true);
  assert.equal(dueNote.reminderSeenDate, '2026-12-14');
  assert.equal(isMasterNoteReminderPending(dueNote, '2026-12-14'), false);
  assert.equal(isMasterNoteReminderPending({
    ...dueNote,
    reminderSeenDate: '2026-12-14'
  }, '2026-12-14'), false);
  assert.equal(isMasterNoteReminderPending({
    ...dueNote,
    reminderEnabled: false
  }, '2026-12-14'), false);
});
