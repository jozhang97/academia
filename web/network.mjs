import { Peer } from 'peerjs';
import { applyRoomMove, cleanName, createRoom, seatGuest, shuffleRoom, startMatch, upgradeRoom, validId, viewRoom } from './room.mjs';
import { signaling, turnEndpoint } from './network-config.mjs';

const protocol = 3;
const retryDelay = 2500;
const peerId = roomId => `academia-${roomId}`;
const storageKey = id => `academia-room-v1-${id}`;
const guestKey = id => `academia-guest-v1-${id}`;
const hostKey = 'academia-host-v1';
const randomId = () => crypto.randomUUID().replaceAll('-', '');

function read(store, key) {
  try { return JSON.parse(window[store].getItem(key)); } catch { return null; }
}

function write(store, key, value) {
  try {
    if (value === null) window[store].removeItem(key);
    else window[store].setItem(key, JSON.stringify(value));
  } catch { /* Keep this session in memory when the browser blocks storage. */ }
}

async function peerOptions() {
  if (!turnEndpoint) return signaling;
  const response = await fetch(turnEndpoint, { signal: AbortSignal.timeout(6000), cache: 'no-store' });
  if (!response.ok) throw new Error('The relay could not issue connection credentials.');
  const { iceServers } = await response.json();
  const servers = Array.isArray(iceServers) ? iceServers : [iceServers].filter(Boolean);
  if (!servers.length) throw new Error('No relay servers were returned.');
  return { ...signaling, config: { ...signaling.config, iceServers: servers } };
}

export const hostedRoom = () => read('sessionStorage', hostKey);
export const previousGuest = id => read('sessionStorage', guestKey(id));

export async function hostRoom({ name, resume, onView, onStatus }) {
  const id = resume ?? randomId();
  const room = resume ? upgradeRoom(read('localStorage', storageKey(id))) : createRoom(name);
  if (!room) throw new Error('This browser has no saved host state for that room.');

  const options = await peerOptions();
  let peer;
  let retry;
  let closed = false;
  const connections = new Map();
  const timers = new Set();

  function save() {
    // Undo history stays in memory: it would multiply the saved room's size.
    write('localStorage', storageKey(id), { ...room, undo: undefined });
    write('sessionStorage', hostKey, id);
  }

  function snapshot(seat) {
    const present = new Set([0, ...connections.keys()]);
    return viewRoom(room, seat, present);
  }

  function send(connection, data) {
    if (connection.open) connection.send(data);
  }

  function broadcast() {
    onView(snapshot(0));
    for (const [seat, connection] of connections) send(connection, { type: 'view', view: snapshot(seat) });
  }

  function move(seat, message) {
    if (!applyRoomMove(room, seat, message)) return false;
    save();
    broadcast();
    return true;
  }

  function accept(connection) {
    let seat = -1;
    let rejected = false;
    const timeout = setTimeout(() => connection.close(), 7000);
    timers.add(timeout);

    connection.on('data', message => {
      if (closed || rejected || !message || typeof message !== 'object') return;
      if (seat === -1) {
        if (message.type !== 'hello') return;
        clearTimeout(timeout);
        timers.delete(timeout);
        const assigned = message.version === protocol ? seatGuest(room, message.token, message.name) : -1;
        if (assigned === -1) {
          rejected = true;
          const error = message.version !== protocol ? 'Refresh to use the same game version as the host.'
            : room.game ? 'This match already started. Rejoin from the original tab.' : 'The room is full.';
          send(connection, { type: 'reject', error });
          const disconnect = setTimeout(() => {
            timers.delete(disconnect);
            connection.close();
          }, 250);
          timers.add(disconnect);
          return;
        }
        const previous = connections.get(assigned);
        seat = assigned;
        connections.set(seat, connection);
        previous?.close();
        save();
        broadcast();
      } else if (connections.get(seat) === connection && message.type === 'move') {
        if (!move(seat, message)) send(connection, { type: 'view', view: snapshot(seat) });
      }
    });
    const remove = () => {
      clearTimeout(timeout);
      timers.delete(timeout);
      if (connections.get(seat) !== connection) return;
      connections.delete(seat);
      if (!closed) broadcast();
    };
    connection.on('seat-shift', index => { seat = index; });
    connection.on('close', remove);
    connection.on('error', remove);
  }

  function open() {
    if (closed) return;
    const instance = new Peer(peerId(id), options);
    peer = instance;
    const reconnect = (message = 'Reconnecting to the signaling service…') => {
      if (closed || instance !== peer || retry) return;
      onStatus('connecting', message);
      retry = setTimeout(() => {
        retry = null;
        peer = null;
        instance.destroy();
        open();
      }, retryDelay);
    };
    instance.on('connection', accept);
    instance.on('open', () => {
      if (closed || instance !== peer) return;
      clearTimeout(retry);
      retry = null;
      onStatus('ready');
    });
    instance.on('disconnected', () => reconnect());
    instance.on('error', error => {
      if (error.type === 'webrtc') return;
      reconnect(error.type === 'unavailable-id' ? 'Waiting for the previous host connection to close.' : undefined);
    });
  }

  save();
  open();
  return {
    id, role: 'host', getView: () => snapshot(0),
    start() {
      if (connections.size !== room.seats.length - 1 || !startMatch(room)) return false;
      save();
      broadcast();
      return true;
    },
    shuffle() {
      if (!shuffleRoom(room)) return;
      save();
      broadcast();
    },
    remove(seat) {
      if (room.game || !Number.isInteger(seat) || seat < 1 || seat >= room.seats.length || connections.has(seat)) return;
      room.seats.splice(seat, 1);
      const joined = [...connections];
      connections.clear();
      for (const [index, connection] of joined) {
        const next = index > seat ? index - 1 : index;
        connections.set(next, connection);
        if (next !== index) connection.emit('seat-shift', next);
      }
      room.revision++;
      save();
      broadcast();
    },
    move(command, value, revision) { return move(0, { command, value, revision }); },
    close() {
      closed = true;
      clearTimeout(retry);
      for (const timeout of timers) clearTimeout(timeout);
      peer?.destroy();
      write('sessionStorage', hostKey, null);
      write('localStorage', storageKey(id), null);
    },
  };
}

export async function joinRoom({ id, name, onView, onStatus }) {
  const saved = previousGuest(id);
  const token = saved?.token ?? randomId();
  const playerName = cleanName(name) || saved?.name || 'Guest';
  const options = await peerOptions();
  write('sessionStorage', guestKey(id), { token, name: playerName });

  let peer;
  let connection;
  let retry;
  let timeout;
  let closed = false;
  let rejected = false;

  function reconnect() {
    if (closed || rejected || retry) return;
    clearTimeout(timeout);
    onStatus('connecting', 'Trying to reach the host…');
    retry = setTimeout(() => {
      retry = null;
      const oldPeer = peer;
      peer = null;
      oldPeer?.destroy();
      open();
    }, retryDelay);
  }

  function open() {
    if (closed) return;
    const instance = new Peer(options);
    peer = instance;
    timeout = setTimeout(reconnect, 12000);
    instance.on('open', () => {
      if (closed || peer !== instance) return;
      const channel = instance.connect(peerId(id), { reliable: true, serialization: 'binary' });
      connection = channel;
      channel.on('open', () => channel.send({ type: 'hello', version: protocol, token, name: playerName }));
      channel.on('data', message => {
        if (closed || connection !== channel || peer !== instance) return;
        if (message?.type === 'view') {
          clearTimeout(timeout);
          clearTimeout(retry);
          retry = null;
          onStatus('ready');
          onView(message.view);
        } else if (message?.type === 'reject') {
          rejected = true;
          clearTimeout(timeout);
          clearTimeout(retry);
          onStatus('error', message.error);
          instance.destroy();
        }
      });
      channel.on('close', () => { if (peer === instance) reconnect(); });
      channel.on('error', () => { if (peer === instance) reconnect(); });
    });
    instance.on('error', () => { if (peer === instance) reconnect(); });
    instance.on('disconnected', () => { if (peer === instance) reconnect(); });
  }

  open();
  return {
    id, role: 'guest',
    move(command, value, revision) {
      if (closed || rejected || retry || !connection?.open) return false;
      connection.send({ type: 'move', command, value, revision });
      return true;
    },
    close() {
      closed = true;
      clearTimeout(retry);
      clearTimeout(timeout);
      peer?.destroy();
    },
  };
}
