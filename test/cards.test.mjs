import assert from 'node:assert/strict';
import { test } from 'node:test';
import { kingdom } from '../web/cards.mjs';
import { buy, createGame, current, endTurn, enterBuy, payDebt, play, playTreasures, resolveChoice, score, selectKingdom, spendTA, upgradeGame } from '../web/game.mjs';

function match(hand, ...piles) {
  const lineup = [...new Set([...piles, ...kingdom])].slice(0, 10);
  const state = createGame(['Alpha', 'Beta'], () => 0, lineup);
  const player = current(state);
  player.hand = hand;
  player.deck = ['cpu', 'gpu', 'grant', 'poster', 'conference', 'freezer'];
  return { state, player };
}

function choose(state, expected, index = 0) {
  assert.equal(state.choice?.kind, expected);
  assert(resolveChoice(state, index));
}

function nextRound(state) {
  if (state.phase === 'action') assert(enterBuy(state));
  assert(endTurn(state));
  state.handoff = false;
  if (state.phase === 'action') assert(enterBuy(state));
  assert(endTurn(state));
  state.handoff = false;
}

test('Chair acts in order, and trashing its whole hand leaves newly drawn cards alone', () => {
  const { state, player } = match(['chair', 'thesis', 'gpu']);
  assert(play(state, 0));
  choose(state, 'chairFirst', 2);
  assert.deepEqual(player.discard, ['cpu']);
  choose(state, 'chairSecond', 1);
  assert.deepEqual(state.trash, ['thesis', 'gpu']);
  assert.deepEqual(player.hand, ['freezer']);
});

test('Double-Billed Grant and a Victory purchase can each trash a card in Buy', () => {
  const { state, player } = match(['double', 'gpu', 'freezer']);
  assert(enterBuy(state));
  assert(playTreasures(state));
  assert.deepEqual(player.hand, ['double', 'freezer']);
  assert.equal(state.coins, 2);
  player.hand.push(...player.play.splice(0));
  state.coins = 0;
  assert(play(state, 0));
  choose(state, 'double');
  assert.equal(state.coins, 5);
  assert.equal(state.buys, 2);
  assert.deepEqual(state.trash, ['gpu']);
  assert(buy(state, 'conference'));
  choose(state, 'freezer');
  assert.deepEqual(player.discard, ['conference']);
  assert.deepEqual(state.trash, ['gpu', 'freezer']);
});

test('Climbing Hype Cycle applies both draws and attacks without spending another Action', () => {
  const { state, player } = match(['hype', 'hype']);
  const rival = state.players[1];
  assert(play(state, 0));
  choose(state, 'hype');
  assert.equal(player.hand.length, 4);
  assert.equal(rival.discard.length, 2);
  assert.equal(state.actions, 0);
  assert.equal(state.choice, null);
});

test('Salvage can recover from Trash or sacrifice an Action for a more costly card', () => {
  const upgrade = match(['salvage', 'bench']);
  assert(play(upgrade.state, 0));
  choose(upgrade.state, 'salvage', 1);
  choose(upgrade.state, 'salvageTrash');
  const poster = upgrade.state.choice.items.findIndex(option => option.id === 'poster');
  choose(upgrade.state, 'upgrade', poster);
  assert.deepEqual(upgrade.player.discard, ['poster']);

  const recover = match(['salvage']);
  recover.state.trash.push('gpu');
  assert(play(recover.state, 0));
  choose(recover.state, 'salvage');
  choose(recover.state, 'salvageRecover');
  assert.deepEqual(recover.player.discard, ['gpu']);
  assert.deepEqual(recover.state.trash, []);
});

test('Dependency Creep replacement honors Waste Protocol and per-card trash effects', () => {
  const { state, player } = match(['creep', 'creep', 'thesis']);
  player.projects.push('waste');
  assert(play(state, 0));
  choose(state, 'creep');
  choose(state, 'waste', 0);
  assert.deepEqual(player.hand, ['freezer', 'conference', 'creep']);
  assert.deepEqual(state.trash, ['creep', 'thesis']);
  assert.equal(state.choice, null);
});

test('gain triggers for Summer Interns and Seminar Organizer, and Offsite draws only if needed', () => {
  const gain = match([]);
  gain.state.coins = 7;
  gain.state.buys = 2;
  assert(enterBuy(gain.state));
  assert(buy(gain.state, 'interns'));
  assert(buy(gain.state, 'seminar'));
  assert.equal(gain.player.ta, 2);
  assert.equal(gain.state.flag, 0);

  const recover = match(['offsite'], 'offsite');
  recover.player.discard.push('gpu');
  assert(play(recover.state, 0));
  choose(recover.state, 'offsite');
  assert.deepEqual(recover.player.hand, ['gpu']);
  assert.equal(recover.state.actions, 2);

  const draw = match(['offsite'], 'offsite');
  assert(play(draw.state, 0));
  assert.deepEqual(draw.player.hand, ['freezer']);
});

test('Revise waits for Cleanup and can upgrade a played Action exactly one coin step', () => {
  const { state, player } = match(['revise'], 'seminar');
  assert(play(state, 0));
  assert.equal(state.coins, 2);
  assert.equal(state.choice, null);
  assert.equal(state.phase, 'buy');
  assert(endTurn(state));
  assert.equal(state.phase, 'cleanup');
  choose(state, 'revise');
  choose(state, 'upgrade', state.choice.items.findIndex(({ id }) => id === 'seminar'));
  assert.equal(state.phase, 'action');
  assert.deepEqual(state.trash, ['revise']);
  assert.equal(state.flag, 0);
  assert(player.discard.includes('seminar'));
});

test('Study sets aside the trashed card’s coin cost; Rotation applies after that turn starts', () => {
  const { state, player } = match(['study', 'gpu']);
  player.deck.unshift('cpu', 'cpu', 'cpu', 'cpu');
  player.projects.push('rotate');
  assert(play(state, 0));
  choose(state, 'study');
  assert.equal(state.actions, 1);
  assert.deepEqual(player.durations[0].packets, ['freezer', 'conference', 'poster']);
  nextRound(state);
  assert(player.hand.includes('poster'));
  const before = player.hand.length;
  choose(state, 'rotate', state.choice.items.findIndex(({ id }) => id === 'poster'));
  assert(player.discard.includes('poster'));
  assert.equal(player.hand.length, before + 1);
});

test('Recovered Lab Notebook can play immediately after a gain, discard, or trash', () => {
  const gained = match([], 'recovered');
  gained.state.coins = 3;
  gained.state.buys = 2;
  assert(enterBuy(gained.state));
  assert(buy(gained.state, 'recovered'));
  choose(gained.state, 'recovered');
  assert.deepEqual(gained.player.play, ['recovered']);
  assert.deepEqual(gained.player.hand, ['freezer']);

  for (const sub of [0, 1]) {
    const { state, player } = match(['chair', 'recovered'], 'recovered');
    assert(play(state, 0));
    if (sub === 0) {
      choose(state, 'chairFirst', 0);
      choose(state, 'chairDiscard');
      choose(state, 'recovered');
      choose(state, 'chairDiscard', null);
      choose(state, 'chairSecond', 0);
    } else {
      choose(state, 'chairFirst', 2);
      choose(state, 'chairSecond', 1);
      choose(state, 'recovered');
    }
    assert.deepEqual(player.play, ['chair', 'recovered']);
    assert.equal(state.trash.includes('recovered'), false);
  }
});

test('Triplicate keeps one physical Duration and repeats its start effects three times', () => {
  const { state, player } = match(['triplicate', 'overnight'], 'triplicate', 'overnight');
  assert(play(state, 0));
  choose(state, 'triplicate');
  assert.equal(state.buys, 4);
  assert.equal(player.hand.length, 3);
  assert.equal(player.durations.length, 1);
  assert.equal(player.durations[0].runs, 3);
  nextRound(state);
  assert.equal(state.buys, 4);
  assert.equal(player.durations[0].due, false);
});

test('Triplicate can play a Command and Rerun still waits for a non-Command Action', () => {
  const { state, player } = match(['triplicate', 'rerun', 'bench'], 'triplicate', 'rerun');
  assert(play(state, 0));
  choose(state, 'triplicate', state.choice.items.findIndex(({ id }) => id === 'rerun'));
  assert.equal(state.reruns, 3);
  assert.equal(state.actions, 3);
  assert(play(state, player.hand.indexOf('bench')));
  assert.equal(state.reruns, 0);
  assert.equal(state.actions, 10);
  assert.deepEqual(player.play, ['triplicate', 'rerun', 'bench']);
});

test('Archivist pays once per named card and Exile cards count toward the score', () => {
  const { state, player } = match(['archivist', 'archivist', 'conference', 'conference'], 'archivist');
  state.actions = 2;
  assert(play(state, 0));
  choose(state, 'exile', 1);
  assert(play(state, 0));
  choose(state, 'exile');
  assert.deepEqual(player.exile, ['conference', 'conference']);
  assert.equal(state.coins, 2);
  assert.equal(score(state)[0].points, 10);
});

test('Rerun waits past a Command and replays the next non-Command while Debt blocks purchases', () => {
  const { state, player } = match(['rerun', 'triplicate', 'center', 'bench'], 'rerun', 'triplicate', 'center');
  assert(play(state, 0));
  assert(play(state, 0));
  player.ta = 1;
  choose(state, 'triplicate', null);
  assert.equal(state.phase, 'action');
  assert(spendTA(state));
  assert(play(state, 0));
  assert.equal(state.reruns, 0);
  assert.equal(state.actions, 4);
  assert(player.hand.includes('bench'));
  assert(enterBuy(state));
  state.buys = 2;
  state.coins = 6;
  assert(buy(state, 'center'));
  assert(!buy(state, 'cpu'));
  assert(payDebt(state));
  assert(buy(state, 'cpu'));
});

test('Auction gains a Treasure without drawing from the basic supply; Postdoc converts coin cost to TA', () => {
  const { state, player } = match(['auction', 'postdoc', 'grant'], 'auction', 'postdoc');
  state.actions = 2;
  state.loot = ['gpu'];
  const gpuCount = state.supply.gpu;
  assert(play(state, 0));
  assert.equal(state.supply.gpu, gpuCount);
  assert.deepEqual(player.discard, ['gpu']);
  assert.equal(state.coins, 1);
  assert.equal(state.buys, 2);
  assert(play(state, 0));
  choose(state, 'postdoc');
  assert.equal(player.ta, 6);
});

test('Maintainer can reorder or discard both top cards; a permanent Manager lasts for multiple turns', () => {
  const { state, player } = match(['maintainer', 'manager'], 'manager');
  state.actions = 2;
  assert(play(state, 0));
  choose(state, 'maintainer', 1);
  assert.deepEqual(player.deck.slice(-2), ['freezer', 'conference']);
  player.hand.unshift('maintainer');
  state.actions++;
  assert(play(state, 0));
  choose(state, 'maintainer', null);
  assert.deepEqual(player.discard, ['conference', 'freezer']);
  assert(play(state, 0));
  nextRound(state);
  assert.equal(player.durations.length, 1);
  assert(player.durations[0].permanent);
  nextRound(state);
  assert.equal(player.durations.length, 1);
});

test('University setup picks ten distinct piles and uses the visible selection', () => {
  const lineup = selectKingdom(() => 0);
  const state = createGame(['Alpha', 'Beta'], () => 0, lineup);
  assert.deepEqual(state.lineup, lineup);
  assert.equal(new Set(state.lineup).size, 10);
  assert.equal(kingdom.filter(id => state.supply[id] > 0).length, 10);
});

test('a turn without Actions starts in Buy and the last purchase hands off after its choices', () => {
  const state = createGame(['Alpha', 'Beta'], () => 0.6);
  const player = current(state);
  assert.equal(state.phase, 'buy');
  assert(playTreasures(state));
  assert(buy(state, 'poster'));
  assert.equal(state.phase, 'buy');
  choose(state, 'freezer', null);
  assert.equal(player.turns, 1);
  assert.equal(state.handoff, true);
});

test('the final Journal Paper ends the match after Cleanup and scores six points', () => {
  const { state } = match([]);
  state.supply.journal = 1;
  state.coins = 8;
  assert(enterBuy(state));
  assert(buy(state, 'journal'));
  assert.equal(state.phase, 'finished');
  assert.equal(score(state)[0].name, 'Alpha');
  assert.equal(score(state)[0].points, 10);
});

test('existing saved matches relabel basic cards without changing hands or pile counts', () => {
  const { state, player } = match(['tips', 'paper', 'tenure']);
  Object.assign(state.supply, { tips: 33, paper: 4, tenure: 2 });
  delete state.supply.cpu;
  delete state.supply.conference;
  delete state.supply.journal;
  state.choice = { kind: 'upgrade', items: [{ id: 'paper', pile: 'paper' }] };
  upgradeGame(state);
  assert.deepEqual(player.hand, ['cpu', 'conference', 'journal']);
  assert.deepEqual(state.choice.items, [{ id: 'conference', pile: 'conference' }]);
  assert.equal(state.supply.cpu, 33);
  assert.equal(state.supply.conference, 4);
  assert.equal(state.supply.journal, 2);
});

test('Dependency Creep can trash a Thesis and trigger its draw when the pile is empty', () => {
  const { state, player } = match(['creep', 'thesis']);
  state.supply.creep = 0;
  assert(play(state, 0));
  choose(state, 'creep');
  assert.deepEqual(state.trash, ['thesis']);
  assert.deepEqual(player.hand, ['freezer']);
  assert.equal(state.supply.creep, 0);
});

test('Revise can trash a Study with no cards set aside at Cleanup', () => {
  const { state, player } = match(['study', 'cpu', 'revise']);
  assert(play(state, 0));
  choose(state, 'study');
  assert(play(state, 0));
  assert.equal(state.phase, 'buy');
  assert(endTurn(state));
  choose(state, 'revise', state.choice.items.findIndex(item => item.id === 'study'));
  choose(state, 'upgrade', state.choice.items.findIndex(item => item.id === 'conference'));
  assert.deepEqual(state.trash, ['cpu', 'study']);
  assert.deepEqual(player.durations, []);
  assert(player.discard.includes('conference'));
});

test('Scavenger draws first, then reveals and resolves the new top card', () => {
  for (const revealed of ['grant', 'bench', 'study', 'poster', 'freezer', undefined]) {
    const { state, player } = match(['scavenger'], 'scavenger');
    player.deck = [];
    player.discard = [...(revealed ? [revealed] : [])];
    player.deck.push('cpu');
    assert(play(state, 0));
    assert.equal(state.actions, 1);
    const treasure = revealed === 'grant';
    const copy = ['bench', 'study', 'poster'].includes(revealed);
    assert.deepEqual(player.hand, treasure ? ['cpu', 'grant'] : ['cpu']);
    assert.deepEqual(player.deck, revealed && !treasure ? [revealed] : []);
    assert.deepEqual(player.discard, copy ? ['scavenger'] : []);
    assert.equal(state.supply.scavenger, copy ? 9 : 10);
  }
});

test('Triplicate plays one Poacher for three separate Treasure gains next turn', () => {
  const { state, player } = match(['triplicate', 'poacher'], 'poacher', 'triplicate', 'double');
  assert(play(state, 0));
  choose(state, 'triplicate');
  nextRound(state);
  state.supply.grant = 1;
  for (const id of ['grant', 'double', 'gpu']) {
    assert(state.choice.items.every(item => ['cpu', 'gpu', 'grant', 'double'].includes(item.id)));
    choose(state, 'poacherGain', state.choice.items.findIndex(item => item.id === id));
    assert.equal(player.hand.at(-1), id);
    if (state.choice) assert(!state.choice.items.some(item => item.id === 'grant'));
  }
  assert.equal(state.choice, null);
  assert.equal(player.durations.length, 1);
});
