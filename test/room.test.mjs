import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyRoomMove, createRoom, seatGuest, shuffleRoom, startMatch, viewRoom } from '../web/room.mjs';

const guestToken = '1'.repeat(32);

function readyRoom() {
  const room = createRoom('Host');
  assert.equal(seatGuest(room, guestToken, 'Guest'), 1);
  assert(startMatch(room));
  return room;
}

test('the lobby accepts four labs, reclaims tokens, and closes to new guests once started', () => {
  const room = createRoom('Host');
  assert.equal(startMatch(room), false);
  assert.equal(seatGuest(room, 'invalid', 'Visitor'), -1);
  assert.equal(seatGuest(room, guestToken, 'Guest'), 1);
  assert.equal(seatGuest(room, '2'.repeat(32), 'Visitor'), 2);
  assert.equal(seatGuest(room, '3'.repeat(32), 'Visitor'), 3);
  assert.equal(seatGuest(room, '4'.repeat(32), 'Visitor'), -1);
  assert(startMatch(room));
  assert.equal(seatGuest(room, guestToken, 'Different name'), 1);
  assert.equal(room.seats[1].name, 'Guest');
  assert.equal(seatGuest(room, '4'.repeat(32), 'Visitor'), -1);
  assert.equal(room.game.players.length, 4);
});

test('a guest snapshot redacts other hands, tokens, future draws and another lab’s choices', () => {
  const room = readyRoom();
  room.game.active = 0;
  room.game.choice = { kind: 'maintainer', items: [{ id: 'journal', index: 0 }] };
  const { seats, game } = viewRoom(room, 1, new Set([0, 1]));

  assert.deepEqual(seats, [{ name: 'Host', connected: true }, { name: 'Guest', connected: true }]);
  assert.deepEqual(game.players[0].hand, []);
  assert.deepEqual(game.players[0].discard, []);
  assert.deepEqual(game.players[1].hand, room.game.players[1].hand);
  assert.deepEqual(game.players[1].deck, Array(room.game.players[1].deck.length).fill(null));
  assert.deepEqual(game.supply.debt.slice(0, -1), Array(game.supply.debt.length - 1).fill(null));
  assert.equal(game.supply.debt.at(-1), room.game.supply.debt.at(-1));
  assert.equal(game.choice, null);
  assert.notEqual(viewRoom(room, 0, new Set([0])).game.choice, null);
});

test('moves must come from the active seat at the current revision', () => {
  const room = readyRoom();
  const seat = room.game.active;
  room.game.phase = 'action';
  room.game.players[seat].hand = ['bench', 'cpu', 'cpu', 'freezer'];
  const move = (command, value) => applyRoomMove(room, seat, { revision: room.revision, command, value });
  assert.equal(applyRoomMove(room, 1 - seat, { revision: room.revision, command: 'buy-phase' }), false);
  assert.equal(applyRoomMove(room, seat, { revision: room.revision - 1, command: 'buy-phase' }), false);
  assert(move('buy-phase'));
  assert(move('treasures'));
  assert.equal(move('purchase', '__proto__'), false);
  assert(move('purchase', 'poster'));
  assert.equal(move('purchase', 'poster'), false);
  if (room.game.choice?.kind === 'freezer') assert(move('skip'));
  assert.equal(room.game.active, 1 - seat);
  assert.equal(room.game.handoff, false);
  assert.equal(room.game.supply.poster, 7);
});

test('finished standings are computed before hidden cards are redacted', () => {
  const room = readyRoom();
  room.game.players[0].deck.push('journal');
  room.game.phase = 'finished';
  const { standings } = viewRoom(room, 1, new Set([0, 1]));
  assert.equal(standings[0].name, 'Host');
  assert.equal(standings[0].seat, 0);
  assert.equal(standings[1].seat, 1);
  assert.equal(standings[0].points, 6);
});

test('the room broadcasts its exact pre-match lineup and hides future set-aside cards', () => {
  const room = createRoom('Host');
  seatGuest(room, guestToken, 'Guest');
  assert(shuffleRoom(room));
  const preview = viewRoom(room, 1, new Set([0, 1])).lineup;
  assert(startMatch(room));
  assert.deepEqual(room.game.lineup, preview);
  assert.equal(shuffleRoom(room), false);
  room.game.queue.push(['reserve', 2, 0]);
  room.game.players[0].durations.push({ id: 'study', due: true, packets: ['conference', 'journal'] });
  const { game } = viewRoom(room, 1, new Set([0, 1]));
  assert.deepEqual(game.queue, []);
  assert.deepEqual(game.players[0].durations[0].packets, [null, null]);
});

test('a Treasure gain offers each Poacher holder their own reaction before play resumes', () => {
  const room = readyRoom();
  const game = room.game;
  game.active = 0;
  game.phase = 'action';
  game.buys = 2;
  game.players[0].hand = ['poacher'];
  game.players[0].deck = ['cpu', 'cpu', 'cpu', 'cpu', 'poacher'];
  game.players[1].hand = ['poacher', 'poacher'];
  const move = (seat, command, value) => applyRoomMove(room, seat, { revision: room.revision, command, value });
  assert(move(0, 'buy-phase'));
  assert(move(0, 'purchase', 'cpu'));
  assert(move(0, 'skip'));
  assert.equal(viewRoom(room, 0, new Set()).game.choice, null);
  assert.equal(viewRoom(room, 1, new Set()).game.choice.kind, 'poacherReaction');
  assert(!move(0, 'skip'));
  assert(!move(1, 'end'));
  assert(move(1, 'choice', 0));
  assert(move(1, 'choice', 0));
  assert.equal(game.choice, null);
  assert.equal(game.active, 0);
  assert.deepEqual(game.players[1].hand, []);
  assert(move(0, 'end'));
  assert.equal(game.choice.kind, 'poacherGain');
  assert(move(1, 'choice', 0));
  assert(move(0, 'choice', 0));
  assert(move(1, 'choice', 0));
  assert.equal(game.choice, null);
  assert.deepEqual(game.players[1].hand, ['cpu', 'cpu']);
});
