import assert from 'node:assert/strict';
import { test } from 'node:test';
import { kingdom } from '../web/cards.mjs';
import { buy, createGame, current, endTurn, enterBuy, play, playTreasures } from '../web/game.mjs';
import { applyRoomMove, createRoom, seatGuest, startMatch, viewRoom } from '../web/room.mjs';
import { canUndo, recordMove, snapshot } from '../web/undo.mjs';

function match(hand) {
  const lineup = [...new Set(['interns', ...kingdom])].slice(0, 10);
  const state = createGame(['Alpha', 'Beta'], () => 0, lineup);
  const player = current(state);
  player.hand = hand;
  player.deck = ['cpu', 'gpu', 'grant', 'poster', 'conference'];
  return { state, player };
}

function step(history, state, move) {
  const before = snapshot(state);
  assert(move());
  return recordMove(history, before, state);
}

test('moves that show no hidden card can be undone in order', () => {
  const { state } = match(['cpu', 'cpu', 'gpu']);
  const start = snapshot(state);
  let history = step([], state, () => enterBuy(state));
  history = step(history, state, () => playTreasures(state));
  state.buys = 3; // A spare Buy keeps the turn from ending after the purchase.
  const afterTreasures = snapshot(state);
  history = step(history, state, () => buy(state, 'poster'));
  assert.equal(history.length, 3);
  assert(canUndo(history, state));
  assert.deepEqual(history.at(-1), { ...afterTreasures, buys: 3 });
  assert.deepEqual(history[0], start);
});

test('a draw, or passing the decision to another lab, clears the history', () => {
  const { state } = match(['interns', 'cpu']);
  assert.deepEqual(step([snapshot(state)], state, () => play(state, 0)), []);
  const later = match(['cpu']).state;
  let history = step([], later, () => enterBuy(later));
  assert.equal(history.length, 1);
  history = step(history, later, () => endTurn(later));
  assert.deepEqual(history, []);
});

test('a local move that ends on the handoff screen stays undoable', () => {
  const { state } = match(['cpu']);
  let history = step([], state, () => enterBuy(state));
  const before = snapshot(state);
  assert(endTurn(state));
  assert.deepEqual(recordMove(history, before, state), []);
  history = recordMove(history, before, state, { unseen: true });
  assert.equal(history.length, 2);
  assert.equal(canUndo(history, state), false);
  assert(canUndo(history, state, { unseen: true }));
});

test('a room undoes only its deciding seat’s own moves', () => {
  const room = createRoom('Host');
  seatGuest(room, 'a'.repeat(32), 'Guest');
  assert(startMatch(room));
  const seat = room.game.active;
  room.game.phase = 'action';
  room.game.players[seat].hand = ['cpu', 'cpu', 'gpu'];
  const move = (who, command, value) => applyRoomMove(room, who, { revision: room.revision, command, value });
  assert.equal(viewRoom(room, seat, new Set([0, 1])).canUndo, false);
  assert(move(seat, 'buy-phase'));
  assert(move(seat, 'treasures'));
  room.game.buys = 3;
  const coins = room.game.coins;
  assert(move(seat, 'purchase', 'poster'));
  assert.equal(viewRoom(room, 1 - seat, new Set([0, 1])).canUndo, false);
  assert.equal(move(1 - seat, 'undo'), false);
  assert(viewRoom(room, seat, new Set([0, 1])).canUndo);
  assert(move(seat, 'undo'));
  assert.equal(room.game.coins, coins);
  assert.equal(room.game.supply.poster, 8);
  assert(move(seat, 'undo'));
  assert(move(seat, 'undo'));
  assert.equal(room.game.phase, 'action');
  assert.equal(move(seat, 'undo'), false);
});

test('a draw that reshuffles the discard pile cannot be undone', () => {
  const { state, player } = match(['notebook']);
  player.deck = [];
  player.discard = ['cpu', 'gpu', 'grant'];
  const before = snapshot(state);
  assert(play(state, 0));
  assert.deepEqual(recordMove([snapshot(state)], before, state), []);
});

test('a move that shows a card to everyone cannot be undone, even on the handoff screen', () => {
  const { state, player } = match(['scavenger']);
  player.deck = ['cpu', 'poster', 'gpu']; // Draws the GPU, then reveals the Poster and puts it back.
  const before = snapshot(state);
  assert(play(state, 0));
  assert.deepEqual(player.deck, ['cpu', 'poster']);
  assert.deepEqual(recordMove([snapshot(state)], before, state), []);
  assert.deepEqual(recordMove([snapshot(state)], before, state, { unseen: true }), []);
  const loot = snapshot(state);
  state.supply.debt.pop();
  assert.deepEqual(recordMove([snapshot(state)], loot, state, { unseen: true }), []);
});
