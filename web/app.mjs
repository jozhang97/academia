import { cards, projects, startingDeck } from './cards.mjs';
import {
  autoPlayable, buy, canBuy, canPlay, choiceTitles, createGame, current, decisionSeat, emptyPiles, endTurn, enterBuy,
  pileCount, play, playTreasures, resolveChoice, payDebt, score, selectKingdom, spendTA, topCard, upgradeGame,
} from './game.mjs';
import { eventsSince, previousSeat, tally, toBeats, turnRecap, turnStory } from './activity.mjs';
import { icon } from './icons.mjs';
import { validId } from './room.mjs';
import { isMuted, setMuted, sound } from './sound.mjs';
import { canUndo, recordMove, snapshot } from './undo.mjs';

const storageKey = 'academia-match-v1';
const board = document.querySelector('#board');
const dialog = document.querySelector('#dialog');
const dialogBody = document.querySelector('#dialog-body');
const announcement = document.querySelector('#announcement');
const spotlight = document.querySelector('#spotlight');
const defaultNames = ['Lab A', 'Lab B', 'Lab C', 'Lab D'];
const labColors = ['#ead08a', '#8fc9cc', '#c3addd', '#df9e83'];
const escape = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const typeClass = card => card.type.toLowerCase();
let modalKind = '';
let detailCard = null;
let seen = null; // What the last render showed, so the next one can mark what changed.
const beatQueue = [];
let beatTimer = null;
let beatShownAt = 0;
let game;
let online = null;
const onlineButton = document.querySelector('#online-button');
const newButton = document.querySelector('#new-button');
const soundButton = document.querySelector('#sound-button');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let playedBefore = { key: '', counts: new Map() };
let pendingEffect = null;
// Snapshots of the local match before each move this lab can still take back.
let undoHistory = [];

try { game = JSON.parse(localStorage.getItem(storageKey)); } catch { /* Continue with a fresh game. */ }
const hasSavedMatch = Boolean(game);
game = upgradeGame(game) ?? createGame(defaultNames.slice(0, 2));
let setupLineup = [...game.lineup];
let localMatch = game;
let localStarted = hasSavedMatch;
const inviteId = new URL(location.href).searchParams.get('room');
const canInteract = () => !online || (online.status === 'ready' && online.view?.game && online.view.seat === (game.decisionSeat ?? game.active));
const viewingLab = () => online?.view?.game ? game.players[online.view.seat] : game.players[decisionSeat(game)];

function save() {
  if (online) return;
  localMatch = game;
  localStarted = true;
  try { localStorage.setItem(storageKey, JSON.stringify(game)); } catch { /* The current tab can keep playing. */ }
}

function button(action, label, css = '', extra = '') {
  return `<button type="button" class="button ${css}" data-do="${action}" ${extra}>${label}</button>`;
}

function art(id, className = 'card-art') {
  return `<img class="${className}" src="art/${id}.jpg" alt="" draggable="false">`;
}

const cardPrice = card => card.debtCost ? `${card.debtCost} Debt` : `${card.cost} ${card.cost === 1 ? 'coin' : 'coins'}`;
const technicalDebtHelp = 'Technical Debt is a shared supply pile. When you play Hype Cycle, each rival gains the top card in turn. You can play Technical Debt cards from your hand during the Action phase. Each one uses an Action.';
const sortCost = ({ cost, debtCost }) => debtCost === undefined ? cost : -debtCost;
const universityOrder = lineup => [...lineup].sort((a, b) => sortCost(cards[b]) - sortCost(cards[a]));

function cardFace(id, card, { count, cost = card.cost, typeLabel = card.type } = {}) {
  const value = ['Victory', 'Penalty'].includes(card.type) ? `${card.value === -1 ? '−1' : card.value} VP`
    : card.type === 'Treasure' && card.value ? `+${card.value} ${icon('coins', 13)}` : '';
  return `<span class="card-name">${card.name}</span>
    <span class="card-picture">${id ? art(id) : icon(card.icon, 32)}</span>
    <span class="card-footer">
      ${cost === null ? '' : `<span class="cost ${card.debtCost ? 'debt-price' : ''}" aria-hidden="true">${card.debtCost ? `${card.debtCost}D` : cost}</span>`}
      <span class="card-type">${typeLabel}</span>
      ${value ? `<span class="card-value">${value}</span>` : ''}
    </span>
    ${count === undefined ? '' : `<span class="stock" aria-hidden="true">${count}</span>`}`;
}

const labMark = seat => `<span class="lab-mark" style="--lab-color:${labColors[seat]}">${icon(seat % 2 ? 'flask' : 'microscope', 17)}</span>`;
const cardName = id => (cards[id] ?? projects[id]).name;

function thumbs(ids) {
  return tally(ids).map(([id, count]) => `<span class="thumb" title="${cardName(id)}${count > 1 ? ` ×${count}` : ''}">
    ${art(id, 'thumb-art')}${count > 1 ? `<b>${count}</b>` : ''}<span class="sr-only">${cardName(id)}${count > 1 ? ` ×${count}` : ''}</span></span>`).join('');
}

const recapGroup = (label, ids, css = '') => ids.length ? `<span class="recap-group ${css}"><em>${label}</em>${thumbs(ids)}</span>` : '';
const turnGroups = recap => recapGroup('Played', recap.played) + recapGroup('Gained', recap.gained, 'gained') + recapGroup('Trashed', recap.trashed, 'trashed');

function recapHtml(seat) {
  const recap = turnRecap(game, seat);
  const own = turnGroups(recap);
  const since = recapGroup('Reacted', recap.reacted) + recapGroup('Received', recap.received, 'received');
  if (!own && !since) return '';
  return `<div class="recap">${own ? `<span class="recap-when">${recap.current ? 'This turn' : 'Last turn'}</span>${own}` : ''}${since}</div>`;
}

const youVerbs = { buys: 'buy', plays: 'play', gains: 'gain', trashes: 'trash', discards: 'discard', reveals: 'reveal', exiles: 'exile', funds: 'fund' };

function beatHtml({ seat, verb, ids, text, from, cause }) {
  const lab = game.players[seat];
  const you = seat === online?.view?.seat;
  const beatCards = () => tally(ids).map(([id, count]) =>
    `<span class="beat-card">${art(id, 'beat-art')}<span>${cardName(id)}${count > 1 ? ` ×${count}` : ''}</span></span>`).join('');
  if (cause && lab && game.players[from]) {
    const attacker = from === online?.view?.seat;
    return `${labMark(from)}<span><strong>${attacker ? 'You' : escape(game.players[from].name)}</strong> played ${cardName(cause)} and gave <strong>${you ? 'you' : escape(lab.name)}</strong></span>${beatCards()}`;
  }
  if (verb === 'turn' && lab) {
    // The handoff carries a summary of the turn that just ended, since it replaces those moves in the queue.
    const before = game.players[from] ? turnGroups(turnRecap(game, from)) : '';
    return `${labMark(seat)}<strong class="beat-turn">${you ? 'Your turn' : `${escape(lab.name)}’s turn`}</strong>
      ${before ? `<span class="recap beat-recap"><span class="recap-when">${escape(game.players[from].name)}</span>${before}</span>` : ''}`;
  }
  if (!ids.length || !lab) return `<span>${escape(text)}</span>`;
  return `${labMark(seat)}<span><strong>${you ? 'You' : escape(lab.name)}</strong> ${you ? youVerbs[verb] : verb}</span>
    ${beatCards()}`;
}

// Why play is paused on a lab other than the one whose turn it is.
function waitingText(mySeat) {
  const decider = game.decisionSeat ?? game.active;
  const name = escape(game.players[decider].name);
  if (decider === game.active) return `Waiting for ${name}.`;
  if (!game.reaction) return `Waiting for ${name} to respond.`;
  const whose = game.active === mySeat ? 'your' : `${escape(game.players[game.active].name)}’s`;
  const treasure = game.reaction.treasure ? cardName(game.reaction.treasure) : 'Treasure';
  return `Waiting for ${name} to respond to ${whose} ${treasure} gain.`;
}

// A line above the hand: whose move it is and, in one sentence, what the other lab just did.
function turnStrip(mySeat) {
  if (mySeat === null || game.handoff || game.phase === 'finished') return '';
  const decider = game.decisionSeat ?? game.active;
  const mine = game.active === mySeat;
  const paused = decider !== mySeat && decider !== game.active;
  const subject = mine ? previousSeat(game) : game.active;
  const story = subject === null || subject === mySeat ? '' : turnStory(game, subject, mySeat) ?? '';
  const responding = game.reaction && decider === mySeat;
  const lead = online.status !== 'ready' ? 'Reconnecting to the room…'
    : responding ? 'Your response.' : paused ? waitingText(mySeat) : mine ? 'Your turn.' : '';
  // While this lab's own turn is paused, its rival's reaction matters more than the turn before.
  const detail = paused && mine ? '' : escape(story);
  if (!lead && !detail) return '';
  return `<p class="turn-strip ${paused ? 'paused' : mine || responding ? 'yours' : ''}">${lead ? `<strong>${lead}</strong> ` : ''}${detail}</p>`;
}

// The spotlight is a popover so it can sit above an open dialog.
function raiseSpotlight() {
  try {
    if (spotlight.matches(':popover-open')) spotlight.hidePopover();
    spotlight.showPopover();
  } catch { /* Without popover support it is a plain fixed banner. */ }
}

function nextBeat() {
  const beat = beatQueue.shift();
  if (!beat) {
    beatTimer = null;
    spotlight.classList.remove('show');
    try { spotlight.hidePopover(); } catch { /* Already hidden. */ }
    return;
  }
  spotlight.innerHTML = beatHtml(beat);
  spotlight.dataset.verb = beat.verb ?? '';
  spotlight.classList.add('show');
  raiseSpotlight();
  beatShownAt = performance.now();
  scheduleBeat();
}

// A beat lingers while nothing else is waiting, but gives way quickly so the banner never trails the board.
function scheduleBeat() {
  clearTimeout(beatTimer);
  const hold = !beatQueue.length ? (spotlight.querySelector('.beat-recap') ? 3200 : 1800) : beatQueue.length > 3 ? 450 : 750;
  beatTimer = setTimeout(nextBeat, Math.max(0, beatShownAt + hold - performance.now()));
}

function queueBeats(beats) {
  if (!beats.length) return;
  beatQueue.push(...beats);
  if (beatTimer) scheduleBeat();
  else nextBeat();
}

function clearSpotlight() {
  beatQueue.length = 0;
  clearTimeout(beatTimer);
  nextBeat();
}

function supplyCard(pile, compact = false) {
  const id = topCard(game, pile);
  const card = cards[id] ?? { name: 'Technical Debt', icon: 'layers', type: 'Debt', cost: 0 };
  const count = pileCount(game, pile);
  const available = canInteract() && canBuy(game, pile);
  const value = card.type === 'Treasure' && card.value ? `, worth ${card.value} coins`
    : ['Victory', 'Penalty'].includes(card.type) ? `, worth ${card.value} points` : '';
  const pileLabel = pile === 'debt' && id ? ', Technical Debt' : '';
  return `<button class="game-card supply-card ${typeClass(card)} ${compact ? 'compact' : ''} ${count === 0 ? 'depleted' : ''} ${available ? 'affordable' : ''} ${seen?.supply[pile] > count ? 'taken' : ''}"
    ${available ? 'data-do="purchase"' : 'aria-disabled="true"'} aria-keyshortcuts="i" data-detail="supply" data-id="${pile}" aria-label="${card.name}${pileLabel}, costs ${cardPrice(card)}${value}, ${count} left${available ? ', available to buy' : ''}">
    ${cardFace(id, card, { count, typeLabel: pile === 'debt' && id ? 'Technical Debt' : card.type })}
  </button>`;
}

function render() {
  const player = current(game);
  const viewer = viewingLab();
  const phase = game.phase;
  const inBuy = phase === 'buy';
  const finished = phase === 'finished';
  const hidden = game.handoff || finished;
  const yourTurn = canInteract();
  newButton.hidden = Boolean(online);
  onlineButton.textContent = online ? 'Online room' : 'Multiplayer';
  document.querySelector('#round').innerHTML = `${icon('clock', 16)} Round ${game.round}`;
  const stats = [
    ['bolt', game.actions, 'Action'], ['bag', game.buys, 'Buy'], ['coins', game.coins, 'Coin'],
  ];
  const points = online?.view?.points ?? score(game).reduce((all, lab) => { all[lab.seat] = lab.points; return all; }, []);
  const logged = game.logged ?? 0;
  const freshLines = seen ? Math.max(0, logged - seen.logged) : 0;
  const mySeat = online?.view?.game ? online.view.seat : null;
  const players = game.players.map((lab, index) => {
    const counts = lab.counts ?? { hand: lab.hand.length, deck: lab.deck.length, discard: lab.discard.length };
    return `<li class="lab ${index === game.active && !finished ? 'current' : ''}">
    ${labMark(index)}
    <span class="lab-name">${escape(lab.name)}${index === mySeat ? ' (you)' : ''}
      <small>Hand ${counts.hand} · Deck ${counts.deck} · Discard ${counts.discard}</small>
      <small>${lab.ta} TA ${lab.ta === 1 ? 'hour' : 'hours'}${lab.owed ? ` · ${lab.owed} Debt` : ''}</small></span>
    ${game.flag === index ? `<span class="chair-mark" aria-label="Holds the Good Office Chair" title="Holds the Good Office Chair">${icon('seat', 17)}</span>` : ''}
    <span class="lab-points" aria-label="${points[index] ?? 0} victory points"><strong>${points[index] ?? 0}</strong> VP</span>
    ${recapHtml(index)}
  </li>`;
  }).join('');
  const hand = hidden ? '' : viewer.hand.map((id, index) => {
    const card = cards[id];
    const playable = yourTurn && canPlay(game, id);
    return `<button class="game-card hand-card ${typeClass(card)} ${playable ? 'playable' : ''}" ${playable ? 'data-do="play"' : 'aria-disabled="true"'} aria-keyshortcuts="i" data-detail="hand" data-id="${index}" aria-label="${card.name}${playable ? ', playable' : ''}">
      ${cardFace(id, card, { cost: null })}
    </button>`;
  }).join('');
  const projectsHtml = Object.entries(projects).map(([id, project]) => {
    const available = yourTurn && canBuy(game, id);
    return `<button class="project ${available ? 'affordable' : ''}" ${available ? 'data-do="purchase"' : 'aria-disabled="true"'} aria-keyshortcuts="i" data-detail="project" data-id="${id}">
    ${art(id, 'project-art')}<span>${project.name}</span>
    ${viewer.projects.includes(id) ? '<span class="owned">Owned</span>' : `<span class="cost" aria-label="${project.cost} coins">${project.cost}</span>`}
  </button>`;
  }).join('');
  const playedCards = hidden ? [] : [...player.play, ...player.durations.map(({ id }) => id)];
  const playedCounts = new Map();
  for (const id of playedCards) playedCounts.set(id, (playedCounts.get(id) ?? 0) + 1);
  const playKey = `${game.active}:${player.turns}`;
  const earlier = playedBefore.key === playKey ? playedBefore.counts : new Map();
  if (!hidden) playedBefore = { key: playKey, counts: playedCounts };
  const played = [...playedCounts].map(([id, count]) => `<button type="button" class="game-card played-card ${typeClass(cards[id])} ${count > (earlier.get(id) ?? 0) ? 'fresh' : ''} ${count > 1 ? 'stacked' : ''}"
    aria-keyshortcuts="i" data-detail="played" data-id="${id}" aria-label="${cards[id].name}${count > 1 ? `, ${count} copies` : ''} in play" title="${cards[id].name}">
    ${cardFace(id, cards[id], { cost: null })}${count > 1 ? `<span class="played-count">×${count}</span>` : ''}
  </button>`).join('');
  const topDiscard = viewer.discard.at(-1);
  const piles = hidden ? '' : `
    <button type="button" class="pile discard-pile ${topDiscard ? typeClass(cards[topDiscard]) : 'empty'}" data-do="board-cards" aria-label="Discard pile, ${viewer.discard.length} cards. Show deck and discard">
      ${topDiscard ? `<span class="game-card pile-face">${cardFace(topDiscard, cards[topDiscard], { cost: null })}</span>` : ''}<span class="pile-count">${viewer.discard.length}</span><span class="pile-label">Discard</span>
    </button>
    <button type="button" class="pile deck-pile ${viewer.deck.length ? '' : 'empty'}" data-do="board-cards" aria-label="Deck, ${viewer.deck.length} cards. Show deck and discard">
      ${viewer.deck.length ? `<span class="card-back">${icon('microscope', 30)}</span>` : ''}<span class="pile-count">${viewer.deck.length}</span><span class="pile-label">Deck</span>
    </button>
    <div class="pile-links">
      ${button('trash', `${icon('trash', 15)} Trash <span class="count">${game.trash.length}</span>`, 'quiet small')}
      ${viewer.exile.length ? button('board-cards', `Exile <span class="count">${viewer.exile.length}</span>`, 'quiet small') : ''}
    </div>`;
  document.title = mySeat !== null && yourTurn && !finished
    ? `● ${game.reaction ? 'Your response' : 'Your turn'} · Academia` : 'Academia · A lab deck-builder';
  const decider = game.decisionSeat ?? game.active;
  const waitingOn = escape(game.players[decider].name);
  const phaseHelp = finished ? 'See the final standings.'
    : online && online.status !== 'ready' ? 'Reconnecting to the room…'
    : online && !yourTurn ? waitingText(mySeat)
    : game.choice ? 'Resolve the current choice.'
    : phase === 'cleanup' ? 'Resolve Cleanup effects.'
    : inBuy ? 'Play Treasures, then buy from the supply.' : 'Play an Action card or move to Buy.';
  const clickHelp = finished || !yourTurn ? '' : 'Click a green card to play or buy it. Right-click, long-press, or press I on any card for details.';
  board.innerHTML = `
    <div class="playmat">
      <div class="supply">
        <section class="basic-piles" aria-label="Basic supply">
          <div class="basic-grid">${['journal', 'grant', 'conference', 'gpu', 'poster', 'cpu', 'retraction', 'debt'].map(id => supplyCard(id, true)).join('')}</div>
        </section>
        <section class="university-piles" aria-label="University">
          <div class="university-grid">${universityOrder(game.lineup).map(id => supplyCard(id)).join('')}</div>
        </section>
      </div>
      <div class="your-area">
      <section class="piles" aria-label="Your deck and discard pile">${piles}</section>
      <div class="table-row">
      <section class="play-area ${played ? '' : 'empty'}" aria-label="Cards in play">
        <div class="played-cards">${played}</div>
      </section>
      <section class="turn-panel" aria-label="Turn controls">
        <div class="turn-state">
          <h2 class="turn-lab">${finished ? 'Match complete' : escape(player.name) + '’s turn'}</h2>
          <div class="phases" aria-label="Turn phase">
            <span class="${phase === 'action' ? 'selected' : ''}">Action</span>
            <span class="${inBuy ? 'selected' : ''}">Buy</span>
            <span class="${finished || phase === 'cleanup' ? 'selected' : ''}">Cleanup</span>
          </div>
          <div class="stats">${stats.map(([symbol, amount, label], index) => `<div class="stat ${seen && seen.stats[index] !== amount ? 'bump' : ''}">${icon(symbol, 16)}<strong>${amount}</strong><span>${label}${amount === 1 ? '' : 's'}</span></div>`).join('')}</div>
        </div>
        <div class="turn-buttons">
          ${finished ? button('scores', 'View standings', 'primary')
            : online && !yourTurn ? button('online', online.status !== 'ready' ? 'Connection status' : decider !== game.active ? `Waiting for ${waitingOn}` : 'Waiting for turn', 'quiet')
            : game.choice ? '' : inBuy
            ? undoButton() + button('treasures', 'Play all Treasures', 'soft', !player.hand.some(autoPlayable) ? 'disabled' : '') +
              (player.owed ? button('pay-debt', `Pay Debt (${player.owed})`, 'soft', game.coins ? '' : 'disabled') : '') +
              button('end', 'End turn', 'primary')
            : undoButton() + (player.ta ? button('ta', `Spend TA Hour <span class="count">${player.ta}</span>`, 'soft') : '') +
              button('buy-phase', 'Go to Buy phase', 'primary')}
        </div>
      </section>
      </div>
      <section class="hand" aria-label="Your hand, ${hidden ? 'hidden' : `${viewer.hand.length} cards`}">
        ${turnStrip(mySeat)}
        <div class="hand-grid">${hand || `<p class="empty-note">${hidden ? 'Hand hidden.' : 'No cards in hand.'}</p>`}</div>
      </section>
      </div>
    </div>
    <aside class="sidebar" aria-label="Match status">
      <section class="panel match-panel">
        <div class="match-status"><span>${finished ? 'Final results' : 'Current turn'}</span>${emptyPiles(game).length ? `<span>${emptyPiles(game).length}/3 piles empty</span>` : ''}</div>
        <h2>${finished ? 'Match complete' : escape(player.name) + '’s turn'}</h2>
        <p class="phase-help">${phaseHelp}</p>
        ${clickHelp ? `<p class="phase-help click-help">${clickHelp}</p>` : ''}
        ${game.lineup.includes('auction') ? `<p class="phase-help">Loot pile · ${game.loot.length} Treasures left</p>` : ''}
      </section>
      <section class="panel labs-panel"><div class="panel-header"><h2>Labs</h2><span>${game.players.length} players</span></div>
        <ul class="labs">${players}</ul>
      </section>
      <section class="panel projects-panel"><div class="panel-header"><h2>Projects</h2></div>
        ${projectsHtml}
        <button class="project flag" data-do="flag"><span class="project-icon">${icon('seat', 17)}</span><span>The Good Office Chair<small>${game.flag === null ? 'Unclaimed' : escape(game.players[game.flag].name)}</small></span></button>
      </section>
      <section class="panel log" aria-labelledby="log-heading"><h2 id="log-heading">Turn log</h2><ol>${[...game.log].reverse().map((line, index, lines) => `<li class="${index >= lines.length - freshLines ? 'fresh' : ''}">${escape(line)}</li>`).join('')}</ol></section>
    </aside>`;
  const logList = board.querySelector('.log ol');
  if (logList) logList.scrollTop = logList.scrollHeight;
  seen = {
    logged, stats: stats.map(([, amount]) => amount),
    supply: Object.fromEntries(Object.keys(game.supply).map(pile => [pile, pileCount(game, pile)])),
  };
}

function openModal(kind, title, content, { close = true, label = '' } = {}) {
  modalKind = kind;
  detailCard = null;
  dialogBody.innerHTML = `<header class="dialog-heading">
    <div>${label ? `<p class="dialog-label">${label}</p>` : ''}<h2 id="dialog-title">${title}</h2></div>
    ${close ? button('close', icon('close'), 'quiet icon-button', 'aria-label="Close dialog"') : ''}
  </header>${content}`;
  if (!dialog.open) dialog.showModal();
  else dialog.querySelector('button, select')?.focus();
  if (beatTimer) raiseSpotlight();
}

function closeModal() {
  modalKind = '';
  detailCard = null;
  dialog.close();
}

function dismissModal() {
  const previous = modalKind;
  closeModal();
  if (previous === 'online' && !online) {
    if (localStarted) showRequiredModal();
    else showSetup();
  } else if ((previous === 'rules' || previous === 'online') && canInteract() && game.choice) {
    showRequiredModal();
  } else if (previous === 'rules' && game.phase === 'finished') {
    showScores();
  }
}

const undoButton = () => undoAvailable()
  ? button('undo', `${icon('undo', 16)} Undo`, 'quiet', 'title="Undo your last move (Ctrl+Z)" aria-keyshortcuts="Control+Z Meta+Z"')
  : '';

function showRequiredModal() {
  if (game.handoff) {
    openModal('handoff', `Pass to ${escape(viewingLab().name)}`, '<p>The next hand is hidden. When you have the screen, reveal your cards.</p>' +
      undoButton() + button('reveal', 'I’m ready', 'primary'), { close: false });
  } else if (game.choice) {
    openModal('choice', choiceTitles[game.choice.kind], `<div class="choice-list">${game.choice.items.map(({ id, label }, index) =>
      button('choice', id ? `${art(id, 'project-art')} ${cards[id].name}` : escape(label), 'soft',
        `data-id="${index}"${id ? ` title="${escape(cards[id].text)}"` : ''}`)).join('')}</div>
      ${game.choice.skip ? button('skip', game.choice.skip, 'quiet') : ''}${undoButton()}`, { close: false });
  } else if (game.phase === 'finished') {
    showScores();
  }
}

function showScores() {
  const view = online?.view;
  const standings = view?.standings ?? score(game);
  const [first] = standings;
  const result = lab => lab?.points === first.points && lab.turns === first.turns
    ? 'Congrats, you got tenure!'
    : 'You didn’t get tenure.';
  const title = view ? result(standings.find(lab => lab.seat === view.seat)) : 'Final standings';
  openModal('scores', title,
    `<table class="score"><thead><tr><th>Lab</th><th>Points</th><th>Turns</th>${view ? '' : '<th>Result</th>'}</tr></thead>
    <tbody>${standings.map(lab => `<tr><td>${escape(lab.name)}</td><td>${lab.points}</td><td>${lab.turns}</td>${view ? '' : `<td>${result(lab)}</td>`}</tr>`).join('')}</tbody></table>
    ${online ? button('online', 'Online room', 'primary') : button('new', 'New game', 'primary')}`);
}

function cardControls({ where, index, id, card }) {
  const player = viewingLab();
  let status = '';
  if (where === 'hand') {
    const slot = player.hand[index] === id ? index : player.hand.indexOf(id);
    if (slot < 0) status = 'This card has left your hand.';
    else if (canInteract() && canPlay(game, id)) return button('play', 'Play card', 'primary', `data-id="${slot}"`);
  } else if (where === 'played') status = 'In play.';
  else if (where === 'supply' && !pileCount(game, index)) status = 'This pile is empty.';
  else if (where === 'supply' && topCard(game, index) !== id) status = 'The top card of this pile has changed.';
  else if (canInteract() && canBuy(game, index)) {
    return button('purchase', `Buy for ${cardPrice(card)}`, 'primary', `data-id="${index}"`);
  } else if (where === 'project' && player.projects.includes(id)) status = 'Your lab owns this project.';
  else if (online && !canInteract()) status = 'Available during your Buy phase.';
  else if (game.phase === 'action') status = 'Available during the Buy phase.';
  else if (game.phase === 'buy' && player.owed) status = 'Pay your outstanding Debt before buying.';
  else if (game.phase === 'buy') status = game.buys ? `You need ${card.cost - game.coins} more coins.` : 'You have no Buys remaining.';
  return status ? `<p class="hint">${status}</p>` : '';
}

function refreshCardControls() {
  if (!detailCard || detailCard.where === 'played') return;
  const controls = cardControls(detailCard);
  if (controls === detailCard.controls) return;
  const footer = dialog.querySelector('.card-controls');
  const hadFocus = footer.contains(document.activeElement);
  footer.innerHTML = controls;
  detailCard.controls = controls;
  if (hadFocus) (footer.querySelector('button') ?? dialog.querySelector('[data-do=close]')).focus({ preventScroll: true });
}

function showCard(where, index) {
  const isDebtPile = where === 'supply' && index === 'debt';
  const id = where === 'hand' ? viewingLab().hand[index] : where === 'project' || where === 'played' ? index : topCard(game, index);
  const card = where === 'project' ? projects[id] : cards[id];
  if (!card) {
    if (isDebtPile)
      openModal('detail', 'Technical Debt', `<p>${technicalDebtHelp}</p><p class="hint">This pile is empty.</p>`);
    return;
  }
  const preview = { where, index, id, card };
  const controls = cardControls(preview);
  openModal('detail', card.name, `${isDebtPile ? `<p>${technicalDebtHelp}</p>` : ''}<div class="card-detail">${art(id, 'detail-art')}
    <p>${card.text}</p>${card.credit ? `<small>${card.credit}</small>` : ''}</div>
    <div class="card-controls">${controls}</div>`,
  { label: (isDebtPile ? 'Technical Debt' : card.type ?? 'Project') + (card.cost === null ? '' : ` · ${cardPrice(card)}`) });
  detailCard = { ...preview, controls };
}

function showOnline(prefill = '') {
  if (!online) {
    openModal('online', prefill ? 'Join online room' : 'Play online', `
      <form id="online-setup">
        <label>Your lab name <input name="name" maxlength="24" required value="${escape(localMatch.players[0].name)}"></label>
        <label>Room link <input name="invite" value="${escape(prefill)}" autocomplete="off" placeholder="Paste an invite to join"></label>
        <p id="online-error" role="status"></p>
        <button class="button primary" type="submit">${prefill ? 'Join room' : 'Host room'}</button>
      </form>
      <p class="hint">Leave the link blank to host. The host browser keeps the room running.</p>`);
    return;
  }

  const { view, status, message, transport } = online;
  const host = transport?.role === 'host';
  const lobby = !view?.game;
  const ready = status === 'ready';
  const invite = online.id ? `${new URL('.', location.href)}?room=${online.id}` : '';
  const rows = view?.seats.map(({ name, connected }, seat) =>
    `<li><span>${escape(name)}${seat === 0 ? ' · Host' : ''}${seat === view.seat ? ' · You' : ''}</span>
      <small>${connected ? 'Connected' : 'Disconnected'}</small>
      ${host && lobby && seat > 0 && !connected ? button('online-remove', 'Remove', 'quiet small', `data-id="${seat}"`) : ''}</li>`).join('') ?? '';
  const mayStart = ready && view?.seats.length >= 2 && view.seats.every(seat => seat.connected);

  openModal('online', lobby ? 'Online lobby' : 'Online room', `
    <p class="online-status" role="status">${escape(message || (ready ? 'Connected' : 'Connecting…'))}</p>
    ${rows ? `<ul class="online-seats">${rows}</ul>` : ''}
    ${host && invite ? `<div class="online-invite"><label>Invite link <input id="invite-link" readonly value="${escape(invite)}"></label>${button('online-copy', 'Copy link', 'soft')}</div>` : ''}
    ${lobby && view?.lineup ? setupPreview(view.lineup, host ? 'online-shuffle' : null) : ''}
    ${lobby && ready ? `<p class="hint">${host ? 'Share the link with up to three players. Start when everyone has joined.' : 'Waiting for the host to start the match.'}</p>` : ''}
    <div class="online-buttons">
      ${lobby && host ? button('online-start', 'Start match', 'primary', mayStart ? '' : 'disabled') : ''}
      ${!lobby ? button('close', 'Back to board', 'primary') : ''}
      ${button('online-leave', host ? 'Close room' : 'Leave room', 'quiet')}
    </div>`, { close: !lobby });
}

async function connectOnline({ id, resume, name }) {
  const session = { id: id ?? resume, status: 'connecting', view: null };
  online = session;
  render();
  showOnline();
  try {
    const network = await import('./network.mjs');
    if (online !== session) return;
    const options = {
      id, resume, name,
      onView(view) {
        if (online !== session) return;
        const prior = session.view;
        session.view = view;
        if (view.game) game = view.game;
        const ownMove = pendingEffect && view.game && view.revision !== pendingEffect.revision;
        if (!ownMove && view.game && prior?.game && decisionSeat(view.game) === view.seat && decisionSeat(prior.game) !== view.seat) sound('turn');
        else if (!ownMove && view.game?.phase === 'finished' && prior?.game && prior.game.phase !== 'finished') sound('finish');
        const mine = prior?.game?.decisionSeat === view.seat;
        if (view.game && prior?.game) {
          // Replay what changed, skipping what this player just did themselves.
          const beats = toBeats(eventsSince(view.game, prior.game.logged ?? Infinity)
            .filter(event => !mine || (event.verb === 'turn' ? event.seat === view.seat : event.seat !== view.seat)));
          const handoff = beats.findLastIndex(beat => beat.verb === 'turn');
          if (game.decisionSeat === view.seat && game.active !== view.seat && !mine) clearSpotlight();
          if (handoff >= 0 && beats[handoff].seat === view.seat && game.active === view.seat && game.phase !== 'finished') {
            // This player can act now, so their turn jumps ahead of moves still waiting to be shown.
            clearSpotlight();
            beats.splice(0, handoff);
            beats[0].from = previousSeat(game);
          }
          queueBeats(beats);
        }
        render();
        runPendingEffect(view);
        if (!view.game) {
          if (modalKind === 'online') showOnline();
        } else if (!prior?.game || prior.revision !== view.revision) {
          if (modalKind === 'detail' && !mine && !game.choice && game.phase !== 'finished') {
            // A rival moved: keep what the player is reading open; only refresh a card's buy or play status.
            refreshCardControls();
          } else if (modalKind !== 'rules') {
            closeModal();
            showRequiredModal();
          }
        } else if (modalKind === 'online') {
          showOnline();
        } else if (!dialog.open && game.choice) {
          showRequiredModal();
        }
        announcement.textContent = view.game ? `${current(game).name}, ${game.phase} phase.` : 'Lobby updated.';
      },
      onStatus(status, message) {
        if (online !== session || (session.status === status && session.message === message)) return;
        session.status = status;
        session.message = message;
        render();
        refreshCardControls();
        if (modalKind === 'online' || (status !== 'ready' && modalKind === 'choice')) showOnline();
        else if (status !== 'ready') announcement.textContent = message || 'Connection lost.';
      },
    };
    const transport = await (id ? network.joinRoom(options) : network.hostRoom(options));
    if (online !== session) {
      transport.close();
      return;
    }
    session.transport = transport;
    session.id = transport.id;
    const url = new URL(location.href);
    url.searchParams.set('room', transport.id);
    window.history.replaceState(null, '', url);
    if (transport.getView) options.onView(transport.getView());
    if (modalKind === 'online') showOnline();
  } catch (error) {
    if (online !== session) return;
    session.status = 'error';
    session.message = error.message || 'Could not connect.';
    showOnline();
  }
}

function leaveOnline() {
  const session = online;
  online = null;
  pendingEffect = null;
  session?.transport?.close();
  clearSpotlight();
  const url = new URL(location.href);
  url.searchParams.delete('room');
  window.history.replaceState(null, '', url);
  game = localMatch;
  closeModal();
  render();
  if (!localStarted) showSetup();
  else showRequiredModal();
}

async function copyInvite() {
  const input = document.querySelector('#invite-link');
  if (!input) return;
  try {
    await navigator.clipboard.writeText(input.value);
    const status = document.querySelector('.online-status');
    if (status) status.textContent = 'Invite link copied.';
  } catch {
    input.focus();
    input.select();
    announcement.textContent = 'Invite link selected. Copy it to share.';
  }
}

// effect gives sound and motion feedback. Online it waits for the host's next revision,
// so a move the host rejects makes no sound and the effect sees the updated game.
function takeMove(command, value, localMove, effect = () => moveSound(command)) {
  if (!online) {
    const prior = snapshot(game);
    const before = decisionSeat(game);
    const changed = localMove();
    if (changed && before !== decisionSeat(game)) game.handoff = true;
    if (changed) undoHistory = recordMove(undoHistory, prior, game, { unseen: Boolean(game.handoff) });
    commit(changed);
    if (changed) effect();
    return;
  }
  if (!canInteract()) return;
  beatQueue.length = 0; // Acting means this player has caught up with anything still queued.
  const revision = online.view.revision;
  pendingEffect = { revision, effect, expires: Date.now() + 3000 };
  const sent = online.transport?.move(command, value, revision);
  if (!sent) {
    if (pendingEffect?.revision === revision) pendingEffect = null;
    announcement.textContent = 'The move could not be sent. Try again when connected.';
  }
}

const undoAvailable = () => online
  ? Boolean(online.view?.canUndo) && canInteract()
  : canUndo(undoHistory, game, { unseen: Boolean(game.handoff) });

function undoMove() {
  if (!undoAvailable()) return;
  if (online) return takeMove('undo', null, null, () => sound('undo'));
  game = undoHistory.at(-1);
  undoHistory = undoHistory.slice(0, -1);
  commit(true);
  announcement.textContent = `Move undone. ${announcement.textContent}`;
  sound('undo');
}

function runPendingEffect(view) {
  if (!pendingEffect || !view.game || view.revision === pendingEffect.revision) return;
  const { effect, expires } = pendingEffect;
  pendingEffect = null;
  if (Date.now() <= expires) effect();
}

// The board re-renders on a move, so the source's position is measured before the move.
function flyToDeck(source, from) {
  if (!source || reducedMotion.matches) return;
  const target = board.querySelector('.discard-pile') ?? board.querySelector('.hand');
  if (!from.width || !target) return;
  const to = target.getBoundingClientRect();
  const ghost = source.cloneNode(true);
  ghost.removeAttribute('data-do');
  ghost.removeAttribute('data-detail');
  ghost.classList.add('flying-card');
  ghost.setAttribute('aria-hidden', 'true');
  Object.assign(ghost.style, { left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px` });
  document.body.append(ghost);
  const dx = to.left + to.width / 2 - (from.left + from.width / 2);
  const dy = to.top + to.height / 2 - (from.top + from.height / 2);
  ghost.animate([
    { transform: 'translate(0, 0) scale(1)', opacity: 1 },
    { transform: 'translate(0, -14px) scale(1.12)', opacity: 1, offset: .2 },
    { transform: `translate(${dx}px, ${dy}px) scale(.22) rotate(8deg)`, opacity: .2 },
  ], { duration: 620, easing: 'cubic-bezier(.45, 0, .3, 1)' }).finished.finally(() => ghost.remove());
  target.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }], { duration: 260, delay: 560 });
}

function moveSound(action, id, coinsBefore) {
  if (game.phase === 'finished') return sound('finish');
  switch (action) {
    case 'play': return cards[id]?.type === 'Treasure' ? sound('coin') : sound('card');
    case 'treasures': return sound('coin', Math.max(1, game.coins - coinsBefore));
    case 'purchase': return sound('buy');
    case 'pay-debt': return sound('coin');
    case 'end': return sound('end');
    default: return sound('choice');
  }
}

function renderSoundButton() {
  soundButton.innerHTML = `${icon(isMuted() ? 'mute' : 'volume', 17)} <span class="sound-label">Sound</span>`;
  soundButton.setAttribute('aria-pressed', String(!isMuted()));
  soundButton.title = isMuted() ? 'Turn sound on' : 'Turn sound off';
}

function setupPreview(lineup, shuffleAction) {
  const counts = new Map();
  for (const id of startingDeck) counts.set(id, (counts.get(id) ?? 0) + 1);
  return `<section class="setup-preview" aria-label="Match preparation">
    <h3>Starting deck</h3>
    <ul class="setup-cards">${[...counts].map(([id, count]) =>
      `<li>${art(id, 'project-art')}<span>${count} × ${cards[id].name}</span></li>`).join('')}</ul>
    <div class="setup-piles-heading"><h3>University piles</h3>${shuffleAction ? button(shuffleAction, 'Shuffle piles', 'soft small') : ''}</div>
    <ul class="setup-cards">${universityOrder(lineup).map(id => `<li>${art(id, 'project-art')}<span>${cards[id].name}</span></li>`).join('')}</ul>
    <p class="hint">Each lab draws five cards. The first lab is chosen at random.</p>
  </section>`;
}

function showSetup() {
  openModal('new', 'New game', `<form id="setup"><label for="lab-count">Players on this device</label>
    <select id="lab-count" name="count">${[2, 3, 4].map(count => `<option ${count === game.players.length ? 'selected' : ''} value="${count}">${count} players</option>`).join('')}</select>
    <div id="lab-names" class="setup-names"></div>
    <div id="setup-preview">${setupPreview(setupLineup, 'local-shuffle')}</div>

    ${localStarted ? '<p class="hint">Starting a new game replaces the match saved on this device.</p>' : button('online', 'Play online instead', 'quiet')}
    <button class="button primary" type="submit">Start match</button></form>`, { close: localStarted });
  updateNames(game.players.map(player => player.name));
}

function updateNames(names) {
  const count = Number(document.querySelector('#lab-count').value);
  document.querySelector('#lab-names').innerHTML = Array.from({ length: count }, (_, index) =>
    `<label>Lab ${index + 1}<input name="lab${index}" maxlength="24" value="${escape(names[index] ?? defaultNames[index])}" placeholder="${defaultNames[index]}"></label>`).join('');
}

function showRules() {
  openModal('rules', 'How to play', `<div class="rule-copy">
    <p>Build a deck and publish papers to earn victory points. Win the match to earn Tenure. Play online by sharing a room link, or pass one device between turns.</p>
    <h3>Take a turn</h3>
    <ol><li><strong>Action.</strong> You start with one Action. Each Action, Duration, or Technical Debt card you play uses one. Spend a TA Hour for another Action. Unspent TA Hours carry over. The game moves to Buy automatically when you have no Action you can play.</li>
    <li><strong>Buy.</strong> Play Treasures for coins. Spend a Buy and the listed cost to get a supply card or fund a Project. Gained cards go to your discard pile unless an effect says otherwise. When you have no Buy phase moves left, Cleanup starts automatically.</li>
    <li><strong>Cleanup.</strong> Discard your hand and played cards, then draw five. Shuffle your discard pile when you need a card and your draw pile is empty. Duration cards stay in play until their final effect has resolved. Exiled cards still count for scoring.</li></ol>
    <h3>Projects and the Chair</h3><p>Each lab may fund each Project once. Gain or trash a Seminar Organizer to take the Good Office Chair. Its holder draws six at Cleanup.</p>
    <h3>Technical Debt</h3><p>${technicalDebtHelp}</p>
    <h3>Debt and Loot</h3><p>Debt-priced cards give you Debt when bought. During Buy, spend 1 coin per Debt to clear it before another purchase. The Loot pile contains 8 of each basic Treasure and does not count toward game end.</p>
    <h3>Winning</h3><p>Finish the current turn when Journal Paper runs out or three supply piles empty. Count points from every card you own. Among tied labs, the lab with fewer turns wins. If still tied, share the win and earn Tenure together.</p>
  </div>`);
}

function commit(changed) {
  if (!changed) return;
  const previousFocus = document.activeElement?.closest('[data-do]');
  const action = previousFocus?.dataset.do;
  const id = previousFocus?.dataset.id;
  closeModal();
  save();
  render();
  if (game.handoff || game.choice || game.phase === 'finished') showRequiredModal();
  else {
    const previous = [...board.querySelectorAll('[data-do]')]
      .find(button => button.dataset.do === action && button.dataset.id === id && !button.disabled);
    (previous ?? board.querySelector('.turn-buttons button:not(:disabled)'))?.focus({ preventScroll: true });
  }
  announcement.textContent = `${current(game).name}, ${game.phase} phase. ${game.actions} actions, ${game.buys} buys, ${game.coins} coins.`;
}

const detailTarget = target => {
  const card = target?.closest?.('[data-detail]');
  return card && board.contains(card) ? card : null;
};
const showDetail = card => showCard(card.dataset.detail, card.dataset.id);

// A touch held on a card opens its details. The click that follows the release would land on
// the new dialog and close it, so it is swallowed before any other listener sees it.
let press = null;
let pressShown = false;
document.addEventListener('pointerdown', event => {
  pressShown = false;
  clearTimeout(press?.timer);
  press = null;
  const card = event.pointerType === 'touch' && detailTarget(event.target);
  if (!card) return;
  press = { x: event.clientX, y: event.clientY, timer: setTimeout(() => { pressShown = true; showDetail(card); }, 500) };
});
document.addEventListener('pointermove', event => {
  if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 10) clearTimeout(press.timer);
});
for (const type of ['pointerup', 'pointercancel']) document.addEventListener(type, () => clearTimeout(press?.timer));
document.addEventListener('click', event => {
  if (!pressShown) return;
  pressShown = false;
  event.preventDefault();
  event.stopImmediatePropagation();
}, true);

document.addEventListener('keydown', event => {
  if (event.key?.toLowerCase() !== 'z' || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return;
  if (event.target.closest?.('input, textarea, [contenteditable]')) return;
  if (dialog.open && modalKind !== 'choice' && modalKind !== 'handoff') return;
  event.preventDefault();
  undoMove();
});

document.addEventListener('keydown', event => {
  if (event.key !== 'i' || event.ctrlKey || event.metaKey || event.altKey) return;
  const card = detailTarget(document.activeElement);
  if (!card) return;
  event.preventDefault();
  showDetail(card);
});

document.addEventListener('click', event => {
  const control = event.target.closest('[data-do]');
  if (!control) {
    const card = detailTarget(event.target);
    if (card) showDetail(card);
    return;
  }
  const { do: action, id } = control.dataset;
  switch (action) {
    case 'new': setupLineup = selectKingdom(); showSetup(); break;
    case 'local-shuffle': {
      setupLineup = selectKingdom();
      document.querySelector('#setup-preview').innerHTML = setupPreview(setupLineup, 'local-shuffle');
      document.querySelector('[data-do=local-shuffle]').focus();
      break;
    }
    case 'online-shuffle': online?.transport?.shuffle?.(); break;
    case 'online': showOnline(); break;
    case 'online-start': online?.transport?.start?.(); break;
    case 'online-copy': copyInvite(); break;
    case 'online-leave': leaveOnline(); break;
    case 'online-remove': online?.transport?.remove?.(Number(id)); break;
    case 'rules': showRules(); break;
    case 'sound': setMuted(!isMuted()); renderSoundButton(); if (!isMuted()) sound('choice'); break;
    case 'flag':
      openModal('detail', 'The Good Office Chair',
        '<p>Whoever gains or trashes a Seminar Organizer takes the Chair. Its holder draws one extra card at Cleanup.</p>' +
        `<p class="hint">${game.flag === null ? 'Currently unclaimed.' : `Held by ${escape(game.players[game.flag].name)}.`}</p>`, { label: 'Artifact' });
      break;
    case 'trash':
      openModal('detail', 'Shared Trash', game.trash.length
        ? `<ul class="plain-list">${game.trash.map(id => `<li>${cards[id].name}</li>`).join('')}</ul>` : '<p>No cards have been trashed yet.</p>');
      break;
    case 'board-cards': {
      const lab = viewingLab();
      openModal('detail', 'Deck and discard', `<p>${lab.deck.length} ${lab.deck.length === 1 ? 'card' : 'cards'} in your draw pile.</p>
        <h3>Discard pile</h3>${lab.discard.length
          ? `<ul class="plain-list">${lab.discard.map(id => `<li>${cards[id].name}</li>`).join('')}</ul>`
          : '<p>Your discard pile is empty.</p>'}
        <h3>Exile</h3>${lab.exile.length
          ? `<ul class="plain-list">${lab.exile.map(id => `<li>${cards[id].name}</li>`).join('')}</ul>`
          : '<p>No cards in Exile.</p>'}`);
      break;
    }
    case 'close': dismissModal(); break;
    case 'play': {
      const card = viewingLab().hand[Number(id)];
      takeMove(action, Number(id), () => play(game, Number(id)), () => moveSound(action, card));
      break;
    }
    case 'purchase': {
      // Projects are not cards, so only supply purchases fly to the discard pile.
      const source = board.querySelector(`.supply-card[data-id="${id}"]`);
      const from = source?.getBoundingClientRect();
      takeMove(action, id, () => buy(game, id), () => { moveSound(action); flyToDeck(source, from); });
      break;
    }
    case 'choice': takeMove(action, Number(id), () => resolveChoice(game, Number(id))); break;
    case 'skip': takeMove(action, null, () => resolveChoice(game, null)); break;
    case 'ta': takeMove(action, null, () => spendTA(game)); break;
    case 'pay-debt': takeMove(action, null, () => payDebt(game)); break;
    case 'buy-phase': takeMove(action, null, () => enterBuy(game)); break;
    case 'treasures': {
      const coins = game.coins;
      takeMove(action, null, () => playTreasures(game), () => moveSound(action, null, coins));
      break;
    }
    case 'end': takeMove(action, null, () => endTurn(game)); break;
    case 'reveal': game.handoff = false; undoHistory = []; commit(true); sound('turn'); break;
    case 'undo': undoMove(); break;
    case 'scores': showScores(); break;
  }
});

document.addEventListener('contextmenu', event => {
  const card = detailTarget(event.target);
  if (!card) return;
  event.preventDefault();
  clearTimeout(press?.timer);
  if (pressShown) return;
  showDetail(card);
  if (press) pressShown = true;
});

dialog.addEventListener('click', event => {
  if (modalKind !== 'detail' || event.target !== dialog) return;
  const { left, right, top, bottom } = dialog.getBoundingClientRect();
  const { clientX, clientY } = event;
  if (clientX < left || clientX > right || clientY < top || clientY > bottom) dismissModal();
});

dialog.addEventListener('cancel', event => {
  event.preventDefault();
  if (modalKind === 'choice' || modalKind === 'handoff' || (modalKind === 'new' && !localStarted) || (modalKind === 'online' && online && !online.view?.game)) return;
  dismissModal();
});
dialog.addEventListener('change', event => {
  if (event.target.id === 'lab-count') updateNames([...dialog.querySelectorAll('input')].map(input => input.value));
});
dialog.addEventListener('input', event => {
  if (event.target.form?.id !== 'online-setup' || event.target.name !== 'invite') return;
  event.target.form.querySelector('button[type="submit"]').textContent = event.target.value.trim() ? 'Join room' : 'Host room';
});
dialog.addEventListener('submit', event => {
  if (event.target.id === 'online-setup') {
    event.preventDefault();
    const values = new FormData(event.target);
    const name = values.get('name');
    const input = values.get('invite')?.trim();
    if (!input) {
      connectOnline({ name });
    } else {
      let id = input;
      try { id = new URL(input).searchParams.get('room'); } catch { /* A room ID also works. */ }
      if (validId(id)) connectOnline({ id, name });
      else {
        document.querySelector('#online-error').textContent = 'Enter an Academia room link or room ID.';
        event.target.elements.invite.focus();
      }
    }
    return;
  }
  if (event.target.id !== 'setup') return;
  event.preventDefault();
  const names = [...event.target.querySelectorAll('input')].map((input, index) => input.value.trim() || defaultNames[index]);
  game = createGame(names, Math.random, setupLineup);
  undoHistory = [];
  game.handoff = true;
  commit(true);
});

document.querySelector('#brand-mark').innerHTML = icon('microscope', 20);
document.querySelector('#rules-button').innerHTML = `${icon('book', 17)} Rules`;
newButton.innerHTML = `${icon('plus', 17)} New game`;
renderSoundButton();
if (hasSavedMatch) save();
render();
if (validId(inviteId)) {
  import('./network.mjs').then(network => {
    if (network.hostedRoom() === inviteId) connectOnline({ resume: inviteId });
    else if (network.previousGuest(inviteId)) connectOnline({ id: inviteId });
    else showOnline(inviteId);
  }).catch(() => showOnline(inviteId));
} else if (!localStarted) {
  showSetup();
} else {
  showRequiredModal();
}
