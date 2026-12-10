// Pure helpers that turn the engine's event list (newest first) into what the board shows.
import { cards, projects } from './cards.mjs';

const nameOf = id => (cards[id] ?? projects[id]).name;

export function eventsSince(game, since) {
  return (game.events ?? []).filter(event => event.n > since).reverse();
}

// Consecutive card events by the same lab with the same verb become one beat.
// A gain forced by a rival's card absorbs the beat for that card's play, so cause and result read as one.
export function toBeats(events) {
  const beats = [];
  for (const { seat, verb, id, text, from = null, cause = null } of events) {
    let last = beats.at(-1);
    if (cause && last?.verb === 'plays' && last.seat === from && last.ids.at(-1) === cause) {
      last.ids.pop();
      if (!last.ids.length) beats.pop();
      last = null;
    }
    if (id && last?.ids.length && last.seat === seat && last.verb === verb && last.from === from && last.cause === cause) last.ids.push(id);
    else beats.push({ seat, verb, ids: id ? [id] : [], text, from, cause });
  }
  return beats;
}

// Keep reactions and forced gains visible until the affected lab finishes its next turn.
export function turnRecap(game, seat) {
  const recap = { played: [], gained: [], trashed: [], reacted: [], received: [] };
  let owner = null;
  for (const event of [...(game.events ?? [])].reverse()) {
    if (event.verb === 'turn') {
      if (owner === seat) {
        recap.reacted = [];
        recap.received = [];
      }
      owner = event.seat;
      if (owner === seat) {
        recap.played = [];
        recap.gained = [];
        recap.trashed = [];
      }
    } else if (event.seat === seat) {
      const own = owner === seat;
      if (event.verb === 'plays') (own ? recap.played : recap.reacted).push(event.id);
      if (['gains', 'buys', 'funds'].includes(event.verb)) (own ? recap.gained : recap.received).push(event.id);
      if (event.verb === 'trashes' && own) recap.trashed.push(event.id);
    }
  }
  return { ...recap, current: owner === seat && game.phase !== 'finished' };
}

export function tally(ids) {
  const counts = new Map();
  for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
  return [...counts];
}

const listed = ids => tally(ids).map(([id, count]) => count > 1 ? `${nameOf(id)} ×${count}` : nameOf(id));
const joined = parts => parts.length < 3 ? parts.join(' and ') : `${parts.slice(0, -1).join(', ')}, and ${parts.at(-1)}`;

// The lab whose turn came before the current one, or null on the first turn in the event window.
export function previousSeat(game) {
  const turns = (game.events ?? []).filter(event => event.verb === 'turn');
  return turns.length > 1 ? turns[1].seat : null;
}

// One sentence for a lab's most recent turn: "Ada played Spare Bench, spent 3 coins, and bought Summer Interns."
export function turnStory(game, seat, viewer = null) {
  const events = [...(game.events ?? [])].reverse();
  let start = -1;
  let end = events.length;
  events.forEach((event, index) => {
    if (event.verb !== 'turn') return;
    if (event.seat === seat) [start, end] = [index, events.length];
    else if (start >= 0 && end === events.length) end = index;
  });
  if (start < 0) return null;
  const segment = events.slice(start + 1, end);
  const own = segment.filter(event => event.seat === seat);
  const ids = (list, ...verbs) => list.filter(event => verbs.includes(event.verb) && event.id).map(event => event.id);
  const current = end === events.length && game.active === seat && game.phase !== 'finished';
  const label = index => index === viewer ? 'you' : game.players[index].name;
  const purchases = own.filter(event => event.verb === 'buys' || event.verb === 'funds');
  const spent = purchases.reduce((sum, event) => sum + (event.cost ?? 0), 0);
  const owed = purchases.reduce((sum, event) => sum + (event.debt ?? 0), 0);
  const played = ids(own, 'plays');
  const actions = played.filter(id => cards[id].type !== 'Treasure');
  const bought = ids(purchases, 'buys');
  const funded = ids(purchases, 'funds');
  const gained = ids(own.filter(event => event.cause == null), 'gains');
  const parts = [];
  if (played.length) parts.push(`played ${joined(listed(actions.length ? actions : played))}`);
  if (spent) parts.push(`spent ${spent} ${spent === 1 ? 'coin' : 'coins'}`);
  if (owed) parts.push(`${current ? 'taken' : 'took'} on ${owed} Debt`);
  if (bought.length) parts.push(`bought ${joined(listed(bought))}`);
  if (funded.length) parts.push(`funded ${joined(listed(funded))}`);
  if (gained.length) parts.push(`gained ${joined(listed(gained))}`);
  if (ids(own, 'trashes').length) parts.push(`trashed ${joined(listed(ids(own, 'trashes')))}`);
  if (ids(own, 'exiles').length) parts.push(`exiled ${joined(listed(ids(own, 'exiles')))}`);
  const others = [...new Set(segment.filter(event => event.seat !== seat && event.seat !== null).map(event => event.seat))];
  for (const other of others) {
    const given = ids(segment.filter(event => event.seat === other && event.from === seat), 'gains');
    if (given.length) parts.push(`${current ? 'given' : 'gave'} ${label(other)} ${joined(listed(given))}`);
  }
  const name = game.players[seat].name;
  const sentences = [parts.length ? `${name} ${current ? 'has ' : ''}${joined(parts)}.`
    : current ? `${name} is taking their turn.` : `${name} bought nothing.`];
  for (const other of others) {
    const reacted = ids(segment.filter(event => event.seat === other), 'plays');
    if (reacted.length) sentences.push(`${other === viewer ? 'You' : label(other)} played ${joined(listed(reacted))} in response.`);
  }
  return sentences.join(' ');
}

