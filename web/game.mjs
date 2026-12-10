import { basics, cards, debt, isAction, kingdom, projects, startingDeck } from './cards.mjs';

export function shuffle(list, random = Math.random) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

export const selectKingdom = (random = Math.random) => shuffle([...kingdom], random).slice(0, 10);
const lootDeck = random => shuffle(['cpu', 'gpu', 'grant'].flatMap(id => Array(8).fill(id)), random);

export function createGame(names, random = Math.random, lineup = selectKingdom(random)) {
  if (names.length < 2 || names.length > 4) throw new RangeError('Choose 2–4 labs.');
  if (lineup.length !== 10 || new Set(lineup).size !== 10 || !lineup.every(id => kingdom.includes(id))) {
    throw new RangeError('Choose ten distinct University piles.');
  }
  const count = names.length;
  const victory = count === 2 ? 8 : 12;
  const counts = [60 - count * 7, 40, 30, victory, victory, victory, 10 * (count - 1)];
  const supply = Object.fromEntries(basics.slice(0, -1).map((id, i) => [id, counts[i]]));
  for (const id of lineup) supply[id] = id === 'creep' ? 20 : 10;
  supply.debt = shuffle(debt.flatMap(id => Array(10).fill(id)), random).slice(0, 10 * (count - 1));
  const players = names.map(name => {
    const deck = shuffle([...startingDeck], random);
    return { name, deck, hand: deck.splice(-5), discard: [], play: [], durations: [], exile: [], projects: [], ta: 0, owed: 0, turns: 0 };
  });
  const state = {
    players, supply, lineup: [...lineup], loot: lineup.includes('auction') ? lootDeck(random) : [],
    active: Math.floor(random() * count), round: 1, phase: 'action',
    actions: 1, buys: 1, coins: 0, reruns: 0, revisions: 0, trash: [], flag: null, choice: null,
    handoff: false, log: [], events: [], logged: 0, queue: [],
  };
  log(state, `${current(state).name} opens the first turn.`, state.active, 'turn');
  advanceToBuyIfBlocked(state);
  return state;
}

const oldCards = { tips: 'cpu', paper: 'conference', tenure: 'journal' };
const newCardId = id => Object.hasOwn(oldCards, id) ? oldCards[id] : id;
const updateCardNames = text => text.replaceAll('Spare Pipette Tip', 'CPU Hour')
  .replaceAll('Best Paper', 'Conference Paper')
  .replace(/(gains|trashes|discards|recovers|plays) Tenure\b/g, '$1 Journal Paper');

export function upgradeGame(state) {
  if (!state) return state;
  state.events ??= [];
  state.logged ??= 0;
  if (!state.lineup) {
    state.lineup = kingdom.filter(id => Object.hasOwn(state.supply, id));
    Object.assign(state, { loot: [], queue: [], reruns: 0, revisions: 0 });
    for (const player of state.players) {
      player.owed = 0;
      player.exile = [];
      for (const duration of player.durations) {
        duration.packets = [];
        duration.runs = 0;
        duration.legacy = true;
      }
    }
    if (['chair', 'salvage', 'revise', 'discard', 'maintainer', 'rotate'].includes(state.choice?.kind)) {
      state.choice.kind = 'legacy-' + state.choice.kind;
    }
  }
  if (Object.hasOwn(state.supply, 'tips')) upgradeCardIds(state);
  advanceToBuyIfBlocked(state);
  return state;
}

function upgradeCardIds(state) {
  for (const [old, replacement] of Object.entries(oldCards)) {
    state.supply[replacement] = state.supply[old];
    delete state.supply[old];
  }
  for (const player of state.players) {
    for (const zone of ['deck', 'hand', 'discard', 'play', 'exile']) player[zone] = player[zone].map(newCardId);
    for (const duration of player.durations) duration.packets = duration.packets.map(newCardId);
  }
  state.trash = state.trash.map(newCardId);
  state.loot = state.loot.map(newCardId);
  state.log = state.log.map(updateCardNames);
  for (const task of state.queue) {
    if (task[0] === 'effect') task[1] = newCardId(task[1]);
  }
  for (const item of state.choice?.items ?? []) {
    if (item.id) item.id = newCardId(item.id);
    if (item.pile) item.pile = newCardId(item.pile);
    if (item.label) item.label = updateCardNames(item.label);
  }
}

export const decisionSeat = state => state.choice?.seat ?? state.active;
export const current = state => state.players[state.active];
export const pileCount = (state, id) => id === 'debt' ? state.supply.debt.length : ownCount(state.supply, id);
export const topCard = (state, id) => id === 'debt' ? state.supply.debt.at(-1) : id;
const pileFor = id => debt.includes(id) ? 'debt' : id;
const supplyPiles = state => [...basics, ...state.lineup];
export const emptyPiles = state => supplyPiles(state).filter(id => pileCount(state, id) === 0);
const ownCount = (record, key) => Object.hasOwn(record, key) ? record[key] : 0;
// Each log line also records who did what, so clients can show rivals' moves.
function log(state, message, seat = null, verb = null, id = null, extra = null) {
  state.log.unshift(message);
  state.log.length = Math.min(36, state.log.length);
  state.events.unshift({ n: ++state.logged, seat, verb, id, text: message, ...extra });
  state.events.length = Math.min(80, state.events.length);
}
const entries = (ids, zone) => ids.map((id, index) => ({ id, index, zone }));
const handOptions = state => entries(current(state).hand, 'hand');
const costOf = id => cards[id].cost ?? 0;
const labels = (...names) => names.map(label => ({ label }));
const enqueue = (state, ...tasks) => state.queue.unshift(...tasks);

function takeTop(player) {
  if (!player.deck.length && player.discard.length) {
    player.deck = shuffle(player.discard.splice(0));
    player.shuffles = (player.shuffles ?? 0) + 1;
  }
  return player.deck.pop();
}

function takeCards(player, count) {
  const taken = [];
  for (let i = 0; i < count; i++) {
    const id = takeTop(player);
    if (!id) break;
    taken.push(id);
  }
  return taken;
}

function draw(player, count) {
  player.hand.push(...takeCards(player, count));
}

function takeFlag(state, playerIndex) {
  if (state.flag === playerIndex) return;
  state.flag = playerIndex;
  log(state, `${state.players[playerIndex].name} takes the Good Office Chair.`, playerIndex, 'chair');
}

// `note` records a purchase ({ cost, debt }) or the rival's card that forced the gain ({ from, cause }).
function receive(state, id, playerIndex, destination, note = null) {
  const player = state.players[playerIndex];
  player[destination].push(id);
  if (note?.cause) {
    log(state, `${player.name} receives ${cards[id].name} from ${state.players[note.from].name}’s ${cards[note.cause].name}.`, playerIndex, 'gains', id, note);
  } else if (note) log(state, `${player.name} buys ${cards[id].name}.`, playerIndex, 'buys', id, note);
  else log(state, `${player.name} gains ${cards[id].name}.`, playerIndex, 'gains', id);
  if (id === 'seminar') takeFlag(state, playerIndex);
  if (id === 'interns') player.ta += 2;
  if (cards[id].type === 'Treasure') {
    const seats = state.players.map((_, offset) => (state.active + offset) % state.players.length);
    enqueue(state, ...seats.filter(seat => state.players[seat].hand.includes('poacher'))
      .map(seat => ['poacherReaction', seat, id]));
  }
  if (id === 'recovered' && playerIndex === state.active) enqueue(state, ['recovered', destination]);
}

function gain(state, pile, playerIndex = state.active, destination = 'discard', note = null) {
  if (!pileCount(state, pile)) return false;
  const id = topCard(state, pile);
  if (pile === 'debt') state.supply.debt.pop();
  else state.supply[pile]--;
  receive(state, id, playerIndex, destination, note);
  return true;
}

function trashCards(state, ids, allowWaste = true) {
  const player = current(state);
  const tasks = [];
  for (const id of ids) {
    state.trash.push(id);
    log(state, `${player.name} trashes ${cards[id].name}.`, state.active, 'trashes', id);
    if (id === 'seminar') takeFlag(state, state.active);
    if (id === 'thesis' || id === 'creep') tasks.push(['draw', 1]);
    if (id === 'hype') tasks.push(['draw', 2]);
    if (id === 'recovered') tasks.push(['recovered', 'trash']);
    if (allowWaste && player.projects.includes('waste')) tasks.push(['waste']);
  }
  enqueue(state, ...tasks);
}

function trashOne(state, option, allowWaste = true) {
  const player = current(state);
  const [removed] = player[option.zone].splice(option.index, 1);
  const id = option.zone === 'durations' ? removed.id : removed;
  trashCards(state, [id], allowWaste);
  return id;
}

function discardCards(state, ids) {
  const player = current(state);
  const tasks = [];
  for (const id of ids) {
    player.discard.push(id);
    log(state, `${player.name} discards ${cards[id].name}.`, state.active, 'discards', id);
    if (id === 'recovered' && state.phase !== 'cleanup') tasks.push(['recovered', 'discard']);
  }
  enqueue(state, ...tasks);
}

function select(state, kind, items, skip = null, extra = {}) {
  if (items.length) state.choice = { kind, items, skip, ...extra };
}

function gainOptions(state, min, max) {
  return supplyPiles(state).flatMap(pile => {
    const id = topCard(state, pile);
    return pileCount(state, pile) && !cards[id].debtCost && costOf(id) >= min && costOf(id) <= max ? [{ id, pile }] : [];
  });
}

function playPhysical(state, id, repeats = 1, after = null, seat = state.active) {
  const player = state.players[seat];
  const card = cards[id];
  const duration = card.type === 'Duration' ? player.durations.length : -1;
  const playIndex = player.play.length;
  if (duration >= 0) player.durations.push({ id, due: true, permanent: id === 'manager', packets: [], runs: 0 });
  else player.play.push(id);
  if (seat === state.active && isAction(id) && !card.command && state.reruns) {
    repeats += state.reruns;
    state.reruns = 0;
  }
  log(state, `${player.name} plays ${card.name}${repeats > 1 ? ` ×${repeats}` : ''}.`, seat, 'plays', id);
  if (id === 'poacher') {
    player.durations[duration].runs = repeats;
    return;
  }
  const effects = Array.from({ length: repeats }, () => ['effect', id, duration]);
  if (after === 'trash') effects.push(['trashPlay', playIndex]);
  enqueue(state, ...effects);
}

function effect(state, id, durationIndex) {
  const player = current(state);
  const hand = handOptions(state);
  switch (id) {
    case 'chair':
      select(state, 'chairFirst', labels('Discard up to 2 cards', 'Put a card on my deck', 'Gain a CPU Hour'));
      break;
    case 'double':
      state.coins++;
      state.buys++;
      select(state, 'double', hand.filter(({ id }) => cards[id].type === 'Treasure'), 'Keep my Treasures');
      break;
    case 'hype':
      draw(player, 2);
      for (let offset = 1; offset < state.players.length; offset++) gain(state, 'debt', (state.active + offset) % state.players.length, 'discard', { from: state.active, cause: 'hype' });
      select(state, 'hype', handOptions(state).filter(({ id }) => id === 'hype'), 'Stop chaining');
      break;
    case 'salvage':
      select(state, 'salvage', labels('Recover from the Trash', 'Trash an Action to upgrade it'), 'Pass');
      break;
    case 'creep':
      select(state, 'creep', hand, 'Keep my hand');
      break;
    case 'seminar': state.coins += 2; break;
    case 'revise': state.coins += 2; state.revisions++; break;
    case 'interns': draw(player, 2); break;
    case 'offsite':
      state.actions += 2;
      if (player.discard.length) select(state, 'offsite', entries(player.discard, 'discard'));
      else draw(player, 1);
      break;
    case 'study':
      state.actions++;
      select(state, 'study', hand, null, { durationIndex });
      break;
    case 'recovered': draw(player, 1); state.actions++; break;
    case 'triplicate':
      select(state, 'triplicate', hand.filter(({ id }) => isAction(id)), 'Pass');
      break;
    case 'archivist': select(state, 'exile', hand); break;
    case 'overnight':
      draw(player, 1);
      state.buys++;
      player.durations[durationIndex].runs++;
      break;
    case 'manager': player.durations[durationIndex].runs++; break;
    case 'center': state.actions += 2; draw(player, player.hand.filter(isAction).length); break;
    case 'postdoc':
      draw(player, 2);
      select(state, 'postdoc', handOptions(state), 'Keep my hand');
      break;
    case 'auction': {
      state.coins++;
      state.buys++;
      const loot = state.loot.pop();
      if (loot) receive(state, loot, state.active, 'discard');
      break;
    }
    case 'scavenger': {
      draw(player, 1);
      state.actions++;
      const revealed = takeTop(player);
      if (!revealed) break;
      player.reveals = (player.reveals ?? 0) + 1;
      log(state, `${player.name} reveals ${cards[revealed].name}.`, state.active, 'reveals', revealed);
      if (cards[revealed].type === 'Treasure') player.hand.push(revealed);
      else player.deck.push(revealed);
      if (isAction(revealed) || cards[revealed].type === 'Victory') gain(state, 'scavenger');
      break;
    }
    case 'rerun': draw(player, 1); state.actions++; state.reruns++; break;
    case 'bench': state.actions += 2; break;
    case 'reagents': state.coins++; break;
    case 'notebook': draw(player, 1); break;
    case 'repo': state.buys++; break;
    case 'workstation': state.actions++; break;
    case 'maintainer': {
      const revealed = takeCards(player, 2);
      if (revealed.length) player.reveals = (player.reveals ?? 0) + 1;
      select(state, 'maintainer', entries(revealed), 'Discard all revealed cards');
      break;
    }
    default: state.coins += cards[id].value;
  }
}

export const choiceTitles = {
  poacherReaction: 'Play Equipment Poacher in response to the Treasure gain?',
  poacherGain: 'Gain a Treasure costing up to 6 coins into your hand',
  chairFirst: 'Department Chair · first choice', chairSecond: 'Department Chair · second choice',
  chairDiscard: 'Choose a card to discard', chairTop: 'Put a card on top of your deck',
  double: 'Play a Treasure twice, then trash it', hype: 'Play another Hype Cycle',
  salvage: 'Choose how to recover the old codebase', salvageRecover: 'Recover a card from the Trash',
  salvageTrash: 'Choose an Action to trash', creep: 'Choose a card to trash',
  revise: 'Revise a played Action during Cleanup', upgrade: 'Choose a card to gain',
  offsite: 'Recover a card from your discard pile', study: 'Trash a card to set cards aside',
  maintainer: 'Choose which card goes on top', rotate: 'Discard a Victory card to draw two',
  recovered: 'Play the Recovered Lab Notebook now?', triplicate: 'Choose an Action to play three times',
  exile: 'Choose a card to Exile', postdoc: 'Trash a card for TA Hours',
  freezer: 'Trash a Broken Freezer?', waste: 'Trash another card from your hand?',
  'legacy-chair': 'Discard a card for 2 coins', 'legacy-salvage': 'Recover a card from the Trash',
  'legacy-revise': 'Choose a card to trash', 'legacy-discard': 'Choose a card to discard',
  'legacy-maintainer': 'Choose a card to keep', 'legacy-rotate': 'Discard a card to draw a card',
};

function staysInPlay(duration) {
  return duration.permanent || (duration.due && (duration.id !== 'study' || duration.packets.length > 0 || duration.legacy));
}

function runQueue(state) {
  const startingPlayer = current(state);
  const startingTurn = startingPlayer.turns;
  while (true) {
    resolveQueue(state);
    advanceToBuyIfBlocked(state);
    if (state.phase !== 'buy' || state.choice || hasBuyMove(state)) return;
    // An entire round can pass without a legal move if every deck is stalled.
    if (current(state) === startingPlayer && startingPlayer.turns !== startingTurn) return;
    startCleanup(state);
  }
}

function resolveQueue(state) {
  while (!state.choice && state.queue.length) {
    const player = current(state);
    const [job, value, extra] = state.queue.shift();
    switch (job) {
      case 'effect': effect(state, value, extra); break;
      case 'draw': draw(player, value); break;
      case 'trashPlay': trashOne(state, { zone: 'play', index: value }); break;
      case 'chairSecond': select(state, 'chairSecond', labels('Take 3 coins', 'Trash my hand', 'Gain a Conference Paper')); break;
      case 'chairDiscard': select(state, 'chairDiscard', handOptions(state), 'Stop discarding', { left: value }); break;
      case 'upgrade': select(state, 'upgrade', gainOptions(state, value, extra), 'Pass on the gain'); break;
      case 'creepGain': gain(state, 'creep', state.active, 'hand'); break;
      case 'reserve': player.durations[extra].packets.push(...takeCards(player, value)); break;
      case 'ta': player.ta += value; break;
      case 'recovered': {
        const zone = value === 'trash' ? state.trash : player[value];
        const index = zone.lastIndexOf('recovered');
        if (index >= 0) select(state, 'recovered', [{ id: 'recovered', index, zone: value }], 'Leave it there');
        break;
      }
      case 'waste': select(state, 'waste', handOptions(state), 'Pass'); break;
      case 'freezer':
        select(state, 'freezer', handOptions(state).filter(({ id }) => id === 'freezer'), 'Keep my Freezers');
        break;
      case 'autoTreasure': {
        const index = player.hand.findIndex(autoPlayable);
        if (index >= 0) {
          enqueue(state, ['autoTreasure']);
          playPhysical(state, player.hand.splice(index, 1)[0]);
        }
        break;
      }
      case 'revise': {
        const expiring = player.durations.flatMap((duration, index) =>
          staysInPlay(duration) ? [] : [{ id: duration.id, index, zone: 'durations' }]);
        select(state, 'revise', [...entries(player.play, 'play'), ...expiring].filter(({ id }) => isAction(id)), 'Skip revision');
        break;
      }
      case 'poacherReaction': {
        const index = state.players[value].hand.indexOf('poacher');
        if (index >= 0) select(state, job, [{ id: 'poacher', index }], 'Pass', { seat: value, treasure: extra ?? null });
        break;
      }
      case 'poacherGain':
        select(state, job, gainOptions(state, 0, 6).filter(({ id }) => cards[id].type === 'Treasure'));
        break;
      case 'rotate':
        select(state, job, handOptions(state).filter(({ id }) => cards[id].type === 'Victory'), 'Keep my Victory cards');
        break;
      case 'cleanup':
        finishTurn(state);
        break;
    }
  }
}

export function resolveChoice(state, option) {
  const choice = state.choice;
  if (!choice) return false;
  const picked = option === null ? null : choice.items[option];
  if ((option === null && !choice.skip) || (option !== null && !picked)) return false;
  const seat = decisionSeat(state);
  const player = state.players[seat];
  const handCard = () => player.hand.splice(picked.index, 1)[0];
  state.choice = null;
  if (picked?.label) log(state, `${player.name} chooses “${picked.label}”.`, seat, 'chooses');
  switch (choice.kind) {
    case 'poacherReaction':
      if (picked) {
        playPhysical(state, handCard(), 1, null, choice.seat);
        enqueue(state, ['poacherReaction', choice.seat, choice.treasure]);
      }
      break;
    case 'poacherGain': gain(state, picked.pile, state.active, 'hand'); break;
    case 'chairFirst':
      enqueue(state, ['chairSecond']);
      if (option === 0) enqueue(state, ['chairDiscard', 2]);
      if (option === 1) select(state, 'chairTop', handOptions(state));
      if (option === 2) gain(state, 'cpu');
      break;
    case 'chairTop': player.deck.push(handCard()); break;
    case 'chairDiscard':
      if (picked) {
        if (choice.left > 1) enqueue(state, ['chairDiscard', choice.left - 1]);
        discardCards(state, [handCard()]);
      }
      break;
    case 'chairSecond':
      if (option === 0) state.coins += 3;
      if (option === 1) trashCards(state, player.hand.splice(0));
      if (option === 2) gain(state, 'conference');
      break;
    case 'double': if (picked) playPhysical(state, handCard(), 2, 'trash'); break;
    case 'hype': if (picked) playPhysical(state, handCard()); break;
    case 'triplicate': if (picked) playPhysical(state, handCard(), 3); break;
    case 'salvage':
      if (option === 0) select(state, 'salvageRecover', entries(state.trash)
        .filter(({ id }) => !cards[id].debtCost && costOf(id) <= 5), 'Pass');
      if (option === 1) select(state, 'salvageTrash', handOptions(state).filter(({ id }) => isAction(id)), 'Pass');
      break;
    case 'salvageRecover':
      if (picked) receive(state, state.trash.splice(picked.index, 1)[0], state.active, 'discard');
      break;
    case 'salvageTrash':
      if (picked) {
        const cost = costOf(picked.id);
        enqueue(state, ['upgrade', cost + 1, cost + 2]);
        trashOne(state, picked);
      }
      break;
    case 'creep':
      if (picked) {
        enqueue(state, ['creepGain']);
        trashOne(state, picked);
      }
      break;
    case 'revise':
      if (picked) {
        const cost = costOf(picked.id) + 1;
        enqueue(state, ['upgrade', cost, cost]);
        trashOne(state, picked);
      }
      break;
    case 'upgrade': if (picked) gain(state, picked.pile ?? pileFor(picked.id)); break;
    case 'offsite':
      if (picked) player.hand.push(...player.discard.splice(picked.index, 1));
      else draw(player, 1);
      break;
    case 'study':
      enqueue(state, ['reserve', costOf(picked.id), choice.durationIndex]);
      trashOne(state, picked);
      break;
    case 'maintainer':
      if (picked) {
        player.deck.push(...choice.items.filter(item => item !== picked).map(item => item.id), picked.id);
      } else discardCards(state, choice.items.map(item => item.id));
      break;
    case 'rotate':
      if (picked) {
        enqueue(state, ['draw', 2]);
        discardCards(state, [handCard()]);
      }
      break;
    case 'recovered':
      if (picked) {
        const zone = picked.zone === 'trash' ? state.trash : player[picked.zone];
        playPhysical(state, zone.splice(picked.index, 1)[0]);
      }
      break;
    case 'exile': {
      const id = handCard();
      if (!player.exile.includes(id)) state.coins += 2;
      player.exile.push(id);
      log(state, `${player.name} sends ${cards[id].name} to Exile.`, seat, 'exiles', id);
      break;
    }
    case 'postdoc':
      if (picked) {
        enqueue(state, ['ta', costOf(picked.id)]);
        trashOne(state, picked);
      }
      break;
    case 'freezer':
      if (picked) {
        enqueue(state, ['freezer']);
        trashOne(state, picked);
      }
      break;
    case 'waste': if (picked) trashOne(state, picked, false); break;
    case 'legacy-chair': if (picked) { discardCards(state, [handCard()]); state.coins += 2; } break;
    case 'legacy-salvage':
      if (picked) player.deck.push(...state.trash.splice(picked.index, 1));
      else state.coins += 2;
      break;
    case 'legacy-revise':
      if (picked) {
        enqueue(state, ['upgrade', 0, costOf(picked.id) + 1]);
        trashOne(state, { ...picked, zone: 'hand' });
      }
      break;
    case 'legacy-discard': discardCards(state, [handCard()]); break;
    case 'legacy-maintainer':
      player.hand.push(picked.id);
      discardCards(state, choice.items.filter(item => item !== picked).map(item => item.id));
      break;
    case 'legacy-rotate': if (picked) { discardCards(state, [handCard()]); draw(player, 1); } break;
  }
  runQueue(state);
  return true;
}

function turnReady(state) {
  return !state.handoff && !state.choice && ['action', 'buy'].includes(state.phase);
}

function advanceToBuyIfBlocked(state) {
  if (state.phase !== 'action' || state.choice || state.queue.length) return;
  const player = current(state);
  if ((state.actions > 0 || player.ta > 0) && player.hand.some(isAction)) return;
  state.phase = 'buy';
}

export function canPlay(state, id) {
  if (!turnReady(state)) return false;
  return state.phase === 'action' ? state.actions > 0 && isAction(id) : cards[id]?.type === 'Treasure';
}

export function play(state, index) {
  const player = current(state);
  const id = player.hand[index];
  if (!id || !canPlay(state, id)) return false;
  if (state.phase === 'action') state.actions--;
  playPhysical(state, player.hand.splice(index, 1)[0]);
  runQueue(state);
  return true;
}

// Double-Billed Grant asks for a choice, so it is left for the player to play by hand.
export const autoPlayable = id => cards[id]?.type === 'Treasure' && id !== 'double';

export function playTreasures(state) {
  if (!turnReady(state) || state.phase !== 'buy' || !current(state).hand.some(autoPlayable)) return false;
  enqueue(state, ['autoTreasure']);
  runQueue(state);
  return true;
}

export function enterBuy(state) {
  if (!turnReady(state) || state.phase !== 'action') return false;
  state.phase = 'buy';
  runQueue(state);
  return true;
}

export function spendTA(state) {
  const player = current(state);
  if (!turnReady(state) || state.phase !== 'action' || !player.ta) return false;
  player.ta--;
  state.actions++;
  log(state, `${player.name} spends a TA Hour.`, state.active, 'spends');
  return true;
}

export function payDebt(state) {
  const player = current(state);
  const amount = Math.min(state.coins, player.owed);
  if (!turnReady(state) || state.phase !== 'buy' || amount <= 0) return false;
  state.coins -= amount;
  player.owed -= amount;
  log(state, `${player.name} pays ${amount} Debt.`, state.active, 'pays');
  runQueue(state);
  return true;
}

export function canBuy(state, id) {
  if (!turnReady(state) || state.phase !== 'buy' || !state.buys || current(state).owed) return false;
  return canAfford(state, id);
}

function canAfford(state, id) {
  if (Object.hasOwn(projects, id)) return state.coins >= projects[id].cost && !current(state).projects.includes(id);
  return pileCount(state, id) > 0 && state.coins >= cards[topCard(state, id)].cost;
}

function hasBuyMove(state) {
  const { hand, owed } = current(state);
  if (owed && state.coins > 0) return true;
  if (hand.some(id => id === 'double' || ((state.buys > 0 || owed > 0) && cards[id].type === 'Treasure'))) return true;
  return state.buys > 0 && !owed &&
    [...supplyPiles(state), ...Object.keys(projects)].some(id => canAfford(state, id));
}

export function buy(state, id) {
  if (!canBuy(state, id)) return false;
  const project = projects[id];
  const card = project ?? cards[topCard(state, id)];
  state.buys--;
  state.coins -= card.cost;
  current(state).owed += card.debtCost ?? 0;
  if (project) {
    current(state).projects.push(id);
    log(state, `${current(state).name} funds ${project.name}.`, state.active, 'funds', id, { cost: project.cost, debt: 0 });
  } else {
    if (card.type === 'Victory') enqueue(state, ['freezer']);
    gain(state, id, state.active, 'discard', { cost: card.cost, debt: card.debtCost ?? 0 });
  }
  runQueue(state);
  return true;
}

export function endTurn(state) {
  if (!turnReady(state) || state.phase !== 'buy') return false;
  startCleanup(state);
  runQueue(state);
  return true;
}

function startCleanup(state) {
  state.phase = 'cleanup';
  enqueue(state, ...Array.from({ length: state.revisions }, () => ['revise']), ['cleanup']);
}

function finishTurn(state) {
  const player = current(state);
  player.discard.push(...player.hand.splice(0), ...player.play.splice(0));
  player.durations = player.durations.filter(duration => {
    if (staysInPlay(duration)) return true;
    player.discard.push(duration.id);
    return false;
  });
  player.turns++;
  draw(player, state.flag === state.active ? 6 : 5);
  if (!state.supply.journal || emptyPiles(state).length >= 3) {
    state.phase = 'finished';
    log(state, 'The match has ended.', null, 'end');
    return;
  }

  state.active = (state.active + 1) % state.players.length;
  state.round = Math.min(...state.players.map(player => player.turns)) + 1;
  Object.assign(state, { phase: 'action', actions: 1, buys: 1, coins: 0, reruns: 0, revisions: 0, handoff: true });
  const next = current(state);
  log(state, `${next.name} starts their turn.`, state.active, 'turn');
  for (const duration of next.durations) {
    if (duration.legacy && duration.due) {
      draw(next, 2);
      state.coins++;
    } else if (duration.id === 'study') {
      next.hand.push(...duration.packets.splice(0));
    } else if (duration.id === 'poacher' && duration.due) {
      for (let i = 0; i < duration.runs; i++) state.queue.push(['poacherGain']);
    } else if (duration.id === 'manager' || duration.due) {
      draw(next, duration.runs);
      if (duration.id === 'overnight') state.buys += duration.runs;
    }
    duration.due = false;
  }
  if (next.projects.includes('rotate')) state.queue.push(['rotate']);
}

export function score(state) {
  return state.players.map((player, seat) => {
    const owned = [
      ...player.deck, ...player.hand, ...player.discard, ...player.play, ...player.exile,
      ...player.durations.flatMap(duration => [duration.id, ...duration.packets]),
    ];
    const points = owned.reduce((sum, id) => sum + (['Victory', 'Penalty'].includes(cards[id].type) ? cards[id].value : 0), 0);
    return { seat, name: player.name, points, turns: player.turns };
  }).sort((a, b) => b.points - a.points || a.turns - b.turns);
}
