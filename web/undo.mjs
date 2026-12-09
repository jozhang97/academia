import { decisionSeat } from './game.mjs';

// Undo steps back through the deciding lab's own moves. A move that shows a hidden card (a draw,
// a reshuffle, the next Loot or Technical Debt card) or hands the decision to another lab cannot
// be taken back, so undo never lets anyone peek at a card or change a rival's turn.
// The one exception is a local move that ends on the handoff screen: every hand is hidden there
// and no one else has acted, so it can be undone until the next lab reveals their cards, as long
// as it showed no card to everyone.
const limit = 30;

export const snapshot = game => structuredClone(game);

// Cards drawn come off the end of the deck and gains go on the end, so an unchanged
// start of the deck means no hidden card moved.
const keepsStart = (before, after) => before.length <= after.length && before.every((id, index) => after[index] === id);
const changed = (before, after, key) => (before[key] ?? 0) !== (after[key] ?? 0);

// A card shown to everyone (a Loot or Technical Debt card, a revealed deck card) always blocks undo.
// A draw or reshuffle only blocks it when the drawn hand can be seen: on the handoff screen every
// hand is hidden, and the next lab's reveal clears the history before anyone sees it.
export function revealsHidden(before, after, { unseen = false } = {}) {
  return before.players.some((player, index) => {
    const next = after.players[index];
    return changed(player, next, 'reveals')
      || (!unseen && (changed(player, next, 'shuffles') || !keepsStart(player.deck, next.deck)));
  })
    || !keepsStart(before.loot, after.loot)
    || after.supply.debt.length < before.supply.debt.length;
}

export function recordMove(history, before, after, { unseen = false } = {}) {
  if (after.phase === 'finished' || revealsHidden(before, after, { unseen })) return [];
  if (!unseen && decisionSeat(before) !== decisionSeat(after)) return [];
  return [...history, before].slice(-limit);
}

export const canUndo = (history, game, { unseen = false } = {}) => history.length > 0 && game.phase !== 'finished'
  && (unseen || decisionSeat(history.at(-1)) === decisionSeat(game));
