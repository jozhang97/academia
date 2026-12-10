import { basics, kingdom, projects } from './cards.mjs';
import {
  buy, createGame, decisionSeat, endTurn, enterBuy, play, playTreasures, resolveChoice, payDebt, score, selectKingdom, spendTA, upgradeGame,
} from './game.mjs';
import { canUndo, recordMove, snapshot } from './undo.mjs';

const buyables = new Set([...basics, ...kingdom, ...Object.keys(projects)]);
const idPattern = /^[0-9a-f]{32}$/;
export const validId = value => typeof value === 'string' && idPattern.test(value);

export function cleanName(value) {
  return typeof value === 'string' ? value.trim().slice(0, 24) : '';
}

export function createRoom(name) {
  return { seats: [{ name: cleanName(name) || 'Host' }], game: null, lineup: selectKingdom(), revision: 0 };
}

export function upgradeRoom(room) {
  if (!room) return room;
  upgradeGame(room.game);
  // Saved snapshots may predate the current rules, so a reloaded room starts with no undo.
  room.undo = [];
  room.lineup ??= room.game?.lineup ?? selectKingdom();
  return room;
}

export function shuffleRoom(room) {
  if (room.game) return false;
  room.lineup = selectKingdom();
  room.revision++;
  return true;
}

export function seatGuest(room, token, name) {
  if (!validId(token)) return -1;
  const seat = room.seats.findIndex(player => player.token === token);
  if (seat > 0) return seat;
  if (room.game || room.seats.length >= 4) return -1;
  room.seats.push({ token, name: cleanName(name) || `Lab ${room.seats.length + 1}` });
  room.revision++;
  return room.seats.length - 1;
}

export function startMatch(room) {
  if (room.game || room.seats.length < 2) return false;
  room.game = createGame(room.seats.map(player => player.name), Math.random, room.lineup);
  room.undo = [];
  room.revision++;
  return true;
}

export function viewRoom(room, seat, onlineSeats) {
  const game = room.game;
  const view = game && {
    ...game,
    queue: [],
    loot: Array(game.loot.length).fill(null),
    supply: {
      ...game.supply,
      debt: game.supply.debt.map((id, index, pile) => index === pile.length - 1 ? id : null),
    },
    players: game.players.map((player, index) => ({
      ...player,
      deck: index === seat ? Array(player.deck.length).fill(null) : [],
      hand: index === seat ? player.hand : [],
      durations: player.durations.map(duration => ({ ...duration, packets: Array(duration.packets.length).fill(null) })),
      discard: index === seat ? player.discard : [],
      counts: { hand: player.hand.length, deck: player.deck.length, discard: player.discard.length },
    })),
    decisionSeat: decisionSeat(game),
    reaction: game.choice?.kind === 'poacherReaction' ? { treasure: game.choice.treasure ?? null } : null,
    choice: seat === decisionSeat(game) ? game.choice : null,
  };
  return {
    seat, revision: room.revision, game: view, lineup: room.lineup,
    seats: room.seats.map(({ name }, index) => ({ name, connected: onlineSeats.has(index) })),
    points: game ? score(game).reduce((points, lab) => { points[lab.seat] = lab.points; return points; }, []) : null,
    standings: game?.phase === 'finished' ? score(game) : null,
    canUndo: Boolean(game) && seat === decisionSeat(game) && canUndo(room.undo ?? [], game),
  };
}

export function applyRoomMove(room, seat, { revision, command, value }) {
  const game = room.game;
  if (!game || seat !== decisionSeat(game) || revision !== room.revision || game.phase === 'finished') return false;

  if (command === 'undo') {
    if (!canUndo(room.undo ?? [], game)) return false;
    room.game = room.undo.pop();
    room.revision++;
    return true;
  }

  const before = snapshot(game);
  let changed;
  switch (command) {
    case 'play': changed = Number.isInteger(value) && play(game, value); break;
    case 'purchase': changed = buyables.has(value) && buy(game, value); break;
    case 'choice': changed = Number.isInteger(value) && resolveChoice(game, value); break;
    case 'skip': changed = resolveChoice(game, null); break;
    case 'ta': changed = spendTA(game); break;
    case 'pay-debt': changed = payDebt(game); break;
    case 'buy-phase': changed = enterBuy(game); break;
    case 'treasures': changed = playTreasures(game); break;
    case 'end':
      changed = endTurn(game);
      break;
    default: return false;
  }
  if (changed) {
    game.handoff = false;
    room.undo = recordMove(room.undo ?? [], before, game);
    room.revision++;
  }
  return Boolean(changed);
}
