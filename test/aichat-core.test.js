import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../lib/aichat-core.js';
import { buildIndex, retrieve, manualFor, tokens } from '../lib/bot-manual.js';

test('hidden tags are parsed and stripped; secrets are never saved', () => {
  const t = C.extractTags('Nice to meet you Ali! 😊\n[[name: Ali]]\n[[remember: likes cricket | my password is 1234 | studies in Lahore]]\n[[notify: Sara wants to talk about the order]]');
  assert.equal(t.clean, 'Nice to meet you Ali! 😊');
  assert.equal(t.name, 'Ali');
  assert.deepEqual(t.facts, ['likes cricket', 'studies in Lahore']);
  assert.equal(t.notify, 'Sara wants to talk about the order');
  assert.equal(C.extractTags('no tags here').clean, 'no tags here');
  assert.equal(C.extractTags('[[name: card number 4111111111111111]]').name, null);
});

test('memory: facts dedupe and cap, history is capped, prompt history is the last turns', () => {
  const u = C.newUserRecord();
  C.applyTags(u, { name: 'Ali', facts: ['likes chess'] });
  C.applyTags(u, { facts: ['Likes Chess', 'plays guitar'] });
  assert.deepEqual(u.facts, ['likes chess', 'plays guitar']);
  assert.equal(C.displayName(u), 'Ali');
  for (let i = 0; i < 40; i++) C.pushTurn(u, i % 2 ? 'assistant' : 'user', 'x'.repeat(2000) + i);
  assert.equal(u.hist.length, C.MAX_HIST);
  assert.ok(u.hist.every((h) => h.c.length <= C.MSG_CAP));
  const ph = C.promptHistory(u);
  assert.equal(ph.length, C.PROMPT_HIST);
  assert.deepEqual([...new Set(ph.map((m) => m.role))].sort(), ['assistant', 'user']);
  for (let i = 0; i < 60; i++) C.applyTags(u, { facts: [`fact ${i}`] });
  assert.equal(u.facts.length, C.MAX_FACTS);
});

test('system prompt: knows its job, memory, assistant rules', () => {
  const u = { ...C.newUserRecord(), name: 'Ali', facts: ['likes chess'] };
  const cmd = C.buildSystemPrompt({ kind: 'command', prefix: '!', user: u, commandNames: ['sticker', 'ping'], manual: 'RELEVANT COMMANDS:\n• sticker' });
  assert.match(cmd, /expert on THIS bot/); assert.match(cmd, /prefix of this bot is "!"/); assert.match(cmd, /name is Ali/);
  assert.match(cmd, /likes chess/); assert.match(cmd, /ALL COMMAND NAMES[^\n]*sticker ping/); assert.match(cmd, /\[\[remember:/);
  const asst = C.buildSystemPrompt({ kind: 'assistant', assistant: { name: 'Malik', info: 'busy till 6' }, firstContact: true });
  assert.match(asst, /AI assistant of Malik/); assert.match(asst, /first message from this person/); assert.match(asst, /busy till 6/); assert.match(asst, /\[\[notify:/);
  assert.doesNotMatch(C.buildSystemPrompt({ kind: 'assistant', firstContact: false }), /first message from this person/);
  assert.match(C.buildSystemPrompt({ kind: 'auto', group: true }), /Auto-reply is ON in this group/);
});

test('rate limiter allows N per window', () => {
  const m = new Map();
  assert.ok(C.allow(m, 'a', 2, 1000, 0)); assert.ok(C.allow(m, 'a', 2, 1000, 10)); assert.ok(!C.allow(m, 'a', 2, 1000, 20));
  assert.ok(C.allow(m, 'a', 2, 1000, 2000)); assert.ok(C.allow(m, 'b', 2, 1000, 20));
});

test('manual search finds the right command and guide for real questions', () => {
  const details = {
    sticker: { title: '🎨 Sticker', description: 'Turns an image or video into a WhatsApp sticker.', usage: ['.sticker', '.sticker crop'] },
    s: null,
    ppt: { title: '📊 PowerPoint', description: 'Makes a presentation with AI.', usage: ['.ppt topic;sub;theme;5'] },
    kiss: { title: '😘 Kiss', description: 'Reaction GIF.', usage: ['.kiss @user'] },
  };
  details.s = details.sticker;
  const idx = buildIndex({ details, docs: [{ file: 'faq', text: '# FAQ\n\n## Why is my session logged out?\nBecause the same login is used on another server. Link again with the pairing code and keep only one copy running.\n\n## How do I install optional features?\nUse .install ppt to add the PowerPoint maker; it is not installed by default to save memory.' }] });
  assert.ok(idx.names.includes('sticker') && idx.names.includes('s'));
  assert.equal(idx.cmds.length, 3);                          // alias s shares the sticker entry
  let r = retrieve(idx, 'how do i make a sticker from a video');
  assert.match(r.cmds[0].text, /Sticker/);
  r = retrieve(idx, 'ppt kaise banate hain');
  assert.match(r.cmds[0].text, /PowerPoint/);
  r = retrieve(idx, 'my session got logged out what to do');
  assert.match(r.docs[0].text, /logged out/);
  assert.match(manualFor(idx, 'what does .kiss do', '!'), /RELEVANT COMMANDS/);
  assert.match(manualFor(idx, 'what does kiss do', '!'), /!kiss @user/);   // docs say ".", the bot's real prefix is shown
  assert.equal(manualFor(idx, 'zzzz qqqq', '.'), '');
  assert.ok(tokens('Stickers making').includes('sticker'));
});
