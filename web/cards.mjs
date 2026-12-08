const card = (name, type, cost, icon, text, extras = {}) => ({ name, type, cost, icon, text, value: 0, ...extras });

export const cards = {
  cpu: card('CPU Hour', 'Treasure', 0, 'chip', '+1 coin.', { value: 1 }),
  gpu: card('GPU Hour', 'Treasure', 3, 'chip', '+2 coins.', { value: 2 }),
  grant: card('Compute Grant', 'Treasure', 6, 'coins', '+3 coins.', { value: 3 }),
  poster: card('Workshop Poster', 'Victory', 2, 'document', 'Worth 1 point.', { value: 1 }),
  conference: card('Conference Paper', 'Victory', 5, 'award', 'Worth 3 points.', { value: 3 }),
  journal: card('Journal Paper', 'Victory', 8, 'book', 'Worth 6 points. Finish the turn and score when this pile empties.', { value: 6 }),
  retraction: card('Retraction', 'Penalty', 0, 'warning', 'Worth −1 point.', { value: -1 }),
  chair: card('Department Chair', 'Action', 5, 'columns', 'First choose one: discard up to 2 cards, put a card from your hand on your deck, or gain a CPU Hour. Then choose one: +3 coins, trash your hand, or gain a Conference Paper.'),
  double: card('Double-Billed Grant', 'Treasure', 5, 'layers', '+1 coin and +1 Buy. You may play a Treasure from your hand twice, then trash it.'),
  hype: card('Hype Cycle', 'Action', 5, 'pulse', '+2 Cards. Each rival gains a Technical Debt card. You may play another Hype Cycle from your hand. When trashed: +2 Cards.'),
  salvage: card('Salvage the Old Codebase', 'Action', 4, 'archive', 'Recover a card from the Trash costing up to 5 coins to your discard pile, or trash an Action from your hand to gain a coin-priced card costing 1 or 2 more.'),
  creep: card('Dependency Creep', 'Action', 3, 'nodes', 'You may trash another card from your hand, then gain a Dependency Creep directly to your hand. When trashed: +1 Card.'),
  seminar: card('Seminar Organizer', 'Action', 4, 'megaphone', '+2 coins. Whoever gains or trashes this card takes the Good Office Chair.'),
  revise: card('Revise and Resubmit', 'Action', 3, 'edit', '+2 coins. During Cleanup, you may trash a played Action being discarded to gain a coin-priced card costing exactly 1 more.'),
  interns: card('Summer Interns', 'Action', 3, 'people', '+2 Cards. When gained: +2 TA Hours.'),
  offsite: card('Offsite Retreat', 'Action', 4, 'mountain', '+2 Actions. Take a card from your discard pile into your hand. If your discard pile is empty, draw a card.'),
  study: card('Longitudinal Study', 'Duration', 4, 'clock', '+1 Action. Trash a card from your hand if you can. Set aside cards from your deck equal to its coin cost and take them into your hand at the start of your next turn.'),
  recovered: card('Recovered Lab Notebook', 'Action', 3, 'book', '+1 Card and +1 Action. When you gain or trash this card, or discard it outside Cleanup, you may play it immediately.'),
  triplicate: card('Run in Triplicate', 'Action', 6, 'layers', 'Command. You may play an Action from your hand three times.', { command: true }),
  archivist: card('Project Archivist', 'Action', 4, 'archive', 'Send a card from your hand to Exile if you can. If it’s the first copy in your Exile, +2 coins.'),
  overnight: card('Overnight Batch Job', 'Duration', 5, 'clock', '+1 Card and +1 Buy now and at the start of your next turn.'),
  manager: card('Permanent Lab Manager', 'Duration', 6, 'person', 'For the rest of the match, +1 Card at the start of each of your turns.'),
  center: card('Interdisciplinary Center', 'Action', 0, 'columns', '+2 Actions. Draw a card for each Action in your hand. Costs 6 Debt.', { debtCost: 6 }),
  postdoc: card('Postdoc Search', 'Action', 5, 'people', '+2 Cards. You may trash a card from your hand for TA Hours equal to its coin cost.'),
  auction: card('Surplus Equipment Auction', 'Action', 5, 'rotate', '+1 coin and +1 Buy. Gain a random Treasure from the Loot pile.'),
  rerun: card('Automatic Rerun', 'Action', 0, 'rotate', 'Command. +1 Card and +1 Action. Replay the next non-Command Action you play this turn once. Costs 4 Debt.', { debtCost: 4, command: true }),
  poacher: card('Equipment Poacher', 'Duration', 5, 'clock', 'When anyone gains a Treasure, you may play this from your hand. At the start of your next turn, gain a Treasure costing up to 6 coins into your hand.', { source: 'Pirate · Seaside', credit: 'AvaScry' }),
  scavenger: card('Lab Scavenger', 'Action', 4, 'archive', '+1 Card and +1 Action. Reveal the top card of your deck. Put a revealed Treasure into your hand. If you reveal an Action or Victory card, gain a Lab Scavenger.', { source: 'Magpie · Adventures' }),
  freezer: card('Broken Freezer', 'Starter', null, 'snow', 'When you buy a Victory card, you may trash this from your hand.'),
  bench: card('Spare Bench', 'Action', null, 'bench', '+2 Actions.'),
  thesis: card('Abandoned Thesis', 'Victory', null, 'book', 'Worth 0 points. When trashed: +1 Card.'),
  reagents: card('Expired Reagents', 'Debt', 0, 'flask', '+1 coin.'),
  notebook: card('Missing Lab Notebook', 'Debt', 0, 'book', '+1 Card.'),
  repo: card('Dead GitHub Repo', 'Debt', 0, 'code', '+1 Buy.'),
  workstation: card('Disconnected Workstation', 'Debt', 0, 'chip', '+1 Action.'),
  maintainer: card('The Last Maintainer', 'Debt', 0, 'person', 'Look at the top two cards of your deck. Discard both or put both back in the order you choose.'),
};

export const projects = {
  rotate: { name: 'Rotate the Bench Stock', cost: 6, icon: 'rotate', text: 'At the start of your turn, you may discard a Victory card to draw two cards.' },
  waste: { name: 'Hazardous Waste Protocol', cost: 3, icon: 'flask', text: 'When another effect trashes a card, you may trash another card from your hand.' },
};

export const kingdom = ['chair', 'double', 'hype', 'salvage', 'creep', 'seminar', 'revise', 'interns', 'offsite', 'study', 'recovered', 'triplicate', 'archivist', 'overnight', 'manager', 'center', 'postdoc', 'auction', 'rerun', 'poacher', 'scavenger'];
export const basics = ['cpu', 'gpu', 'grant', 'poster', 'conference', 'journal', 'retraction', 'debt'];
export const debt = ['reagents', 'notebook', 'repo', 'workstation', 'maintainer'];
export const startingDeck = [...Array(7).fill('cpu'), 'freezer', 'bench', 'thesis'];

export function isAction(id) {
  return ['Action', 'Duration', 'Debt'].includes(cards[id]?.type);
}
