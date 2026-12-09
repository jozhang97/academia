// Short synthesized effects, so the game needs no audio files.
const storageKey = 'academia-muted';
let context = null;
let muted = false;
try { muted = localStorage.getItem(storageKey) === '1'; } catch { /* Sound stays on. */ }

export const isMuted = () => muted;

export function setMuted(value) {
  muted = value;
  try { localStorage.setItem(storageKey, value ? '1' : '0'); } catch { /* The choice lasts for this tab. */ }
}

function audio() {
  if (muted) return null;
  try {
    context ??= new AudioContext();
    if (context.state === 'suspended') context.resume();
    return context;
  } catch {
    return null;
  }
}

function tone(ctx, frequency, { at = 0, length = .12, type = 'sine', volume = .1, to = null } = {}) {
  const start = ctx.currentTime + at;
  const oscillator = ctx.createOscillator();
  const gain = ctx.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, start);
  if (to) oscillator.frequency.exponentialRampToValueAtTime(to, start + length);
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(volume, start + .008);
  gain.gain.exponentialRampToValueAtTime(.0001, start + length);
  oscillator.connect(gain).connect(ctx.destination);
  oscillator.start(start);
  oscillator.stop(start + length + .02);
}

function noise(ctx, { at = 0, length = .08, volume = .08, frequency = 1800 } = {}) {
  const start = ctx.currentTime + at;
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * length), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 2;
  const source = ctx.createBufferSource();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();
  source.buffer = buffer;
  filter.type = 'bandpass';
  filter.frequency.value = frequency;
  gain.gain.value = volume;
  source.connect(filter).connect(gain).connect(ctx.destination);
  source.start(start);
}

const effects = {
  card(ctx) {
    noise(ctx, { length: .07, volume: .16, frequency: 2400 });
    tone(ctx, 190, { length: .09, type: 'triangle', volume: .07, to: 120 });
  },
  coin(ctx, count = 1) {
    for (let i = 0; i < Math.min(count, 5); i++) {
      tone(ctx, 1320, { at: i * .07, length: .16, type: 'square', volume: .025 });
      tone(ctx, 1980, { at: i * .07 + .03, length: .2, volume: .04 });
    }
  },
  buy(ctx) {
    [523, 659, 784].forEach((frequency, i) => tone(ctx, frequency, { at: i * .06, length: .22, type: 'triangle', volume: .08 }));
  },
  undo(ctx) {
    tone(ctx, 520, { length: .14, type: 'triangle', volume: .06, to: 340 });
  },
  choice(ctx) {
    tone(ctx, 660, { length: .07, type: 'triangle', volume: .06 });
  },
  end(ctx) {
    noise(ctx, { length: .28, volume: .07, frequency: 700 });
    tone(ctx, 330, { length: .25, type: 'sine', volume: .05, to: 220 });
  },
  turn(ctx) {
    tone(ctx, 587, { length: .2, type: 'sine', volume: .07 });
    tone(ctx, 880, { at: .12, length: .32, type: 'sine', volume: .07 });
  },
  finish(ctx) {
    [523, 659, 784, 1047].forEach((frequency, i) => tone(ctx, frequency, { at: i * .11, length: .4, type: 'triangle', volume: .08 }));
  },
};

export function sound(name, ...args) {
  const ctx = audio();
  if (ctx) effects[name]?.(ctx, ...args);
}
