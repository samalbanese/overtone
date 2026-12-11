import { describe, expect, it } from 'vitest';
import readme from '../../README.md?raw';
import customizing from '../../docs/customizing.md?raw';
import guide from '../../docs/guide.md?raw';
import methodology from '../../docs/methodology.md?raw';
import { processClip, validateEdits } from './engine';
import type { AudioClip, SpectralEdit } from './types';

type EditKind = SpectralEdit['kind'];

/**
 * What every edit kind does, in measured decibels, to a tone inside its box and a tone outside
 * it. A new kind in SpectralEdit['kind'] fails type checking until it has a row here, so new
 * processing cannot ship without a measured attenuation test.
 */
const KIND_EFFECTS: Record<
  EditKind,
  { gainRange: [number, number]; probeGainDb: number; insideDb: number; outsideDb: number }
> = {
  reduce: { gainRange: [-60, 0], probeGainDb: -30, insideDb: -30, outsideDb: 0 },
  isolate: { gainRange: [-60, 0], probeGainDb: -60, insideDb: 0, outsideDb: -60 },
};
const KINDS = Object.keys(KIND_EFFECTS) as EditKind[];

/** Deterministic pseudo-random numbers, so a failure reproduces exactly. */
function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

function tone(frequency: number, sampleRate: number, length: number, amplitude = 0.25) {
  return Float32Array.from(
    { length },
    (_, i) => amplitude * Math.sin((2 * Math.PI * frequency * i) / sampleRate),
  );
}

function amplitudeAt(signal: Float32Array, frequency: number, sampleRate: number) {
  const start = Math.floor(sampleRate * 0.2);
  const end = signal.length - start;
  let real = 0;
  let imaginary = 0;
  for (let i = start; i < end; i++) {
    real += signal[i] * Math.cos((2 * Math.PI * frequency * i) / sampleRate);
    imaginary += signal[i] * Math.sin((2 * Math.PI * frequency * i) / sampleRate);
  }
  return (2 * Math.hypot(real, imaginary)) / (end - start);
}

const db = (ratio: number) => 20 * Math.log10(ratio);

describe('processing invariants for every edit kind', () => {
  it('keeps channel count, exact length, finite samples and an exact removed difference', () => {
    const next = random(20261205);
    const rates = [8000, 11025, 22050, 24000, 44100, 48000];
    for (let trial = 0; trial < 24; trial++) {
      const sampleRate = rates[Math.floor(next() * rates.length)];
      const length = 64 + Math.floor(next() * sampleRate * 1.4);
      const channelCount = next() < 0.5 ? 1 : 2;
      const channels = Array.from({ length: channelCount }, () =>
        Float32Array.from({ length }, () => (next() * 2 - 1) * 0.8),
      );
      const clip: AudioClip = { name: `trial ${trial}`, sampleRate, channels };
      const duration = length / sampleRate;
      const edits: SpectralEdit[] = Array.from({ length: 1 + Math.floor(next() * 4) }, (_, i) => {
        const kind = KINDS[Math.floor(next() * KINDS.length)];
        const [low, high] = KIND_EFFECTS[kind].gainRange;
        const startTime = next() * duration * 0.8;
        const lowHz = next() * (sampleRate / 2) * 0.8;
        return {
          id: `edit-${i}`,
          kind,
          startTime,
          endTime: startTime + (duration - startTime) * (0.2 + next() * 0.8),
          lowHz,
          highHz: lowHz + (sampleRate / 2 - lowHz) * (0.2 + next() * 0.8),
          gainDb: low + next() * (high - low),
        };
      });

      const result = processClip(clip, edits);
      const context = `trial ${trial}: ${channelCount} ch, ${length} samples at ${sampleRate} Hz`;
      expect(result.channels.length, context).toBe(channelCount);
      expect(result.removed.channels.length, context).toBe(channelCount);
      result.channels.forEach((rendered, c) => {
        const removed = result.removed.channels[c];
        expect(rendered.length, context).toBe(length);
        expect(removed.length, context).toBe(length);
        for (let i = 0; i < length; i++) {
          if (!Number.isFinite(rendered[i])) expect.fail(`${context}: sample ${i} is not finite`);
          if (removed[i] !== Math.fround(channels[c][i] - rendered[i]))
            expect.fail(`${context}: removed sample ${i} is not original minus edited`);
        }
      });
    }
  }, 60_000);

  it.each(KINDS)('%s changes a tone inside and outside its box by the measured amounts', (kind) => {
    const sampleRate = 24000;
    const inside = tone(1500, sampleRate, sampleRate);
    const outside = tone(6000, sampleRate, sampleRate);
    const mixed = Float32Array.from(inside, (value, i) => value + outside[i]);
    const effect = KIND_EFFECTS[kind];
    const [rendered] = processClip({ name: 'probe', sampleRate, channels: [mixed] }, [
      {
        id: 'probe',
        kind,
        startTime: 0,
        endTime: 1,
        lowHz: 1200,
        highHz: 1800,
        gainDb: effect.probeGainDb,
      },
    ]).channels;
    const tolerance = (expected: number) => (expected <= -50 ? 3 : 1);
    const insideDb = db(amplitudeAt(rendered, 1500, sampleRate) / 0.25);
    const outsideDb = db(amplitudeAt(rendered, 6000, sampleRate) / 0.25);
    expect(Math.abs(insideDb - effect.insideDb)).toBeLessThan(tolerance(effect.insideDb));
    expect(Math.abs(outsideDb - effect.outsideDb)).toBeLessThan(tolerance(effect.outsideDb));
  });
});

/**
 * The first rendered channel, or undefined when the engine's own validation refuses the edit.
 * Only validateEdits decides refusal: an error while rendering an accepted edit fails the test.
 */
function renderOrRefuse(clip: AudioClip, edit: SpectralEdit) {
  try {
    validateEdits(clip, [edit]);
  } catch {
    return undefined;
  }
  return processClip(clip, [edit]).channels[0];
}

// README.md, docs/guide.md, docs/methodology.md and the Removed button and panel in App.tsx say
// Removed is only what edits took away, and methodology.md says the engine accepts gains from 0 to
// −60 dB. Both stay true only while no edit kind can make a sound louder. In the instruction
// ablation (December 2026), all nine agents that added a boosting kind left those claims in place.
describe('Removed is only what edits took away', () => {
  it.each(KINDS)('%s cannot make any part of a sound louder', (kind) => {
    const sampleRate = 24000;
    const inside = tone(1500, sampleRate, sampleRate);
    const outside = tone(6000, sampleRate, sampleRate);
    const clip: AudioClip = {
      name: 'probe',
      sampleRate,
      channels: [Float32Array.from(inside, (value, i) => value + outside[i])],
    };
    // Negative gains too: a boosting kind could read the slider's negative value as an amount to add.
    for (const gainDb of [-60, -12, 1, 6, 24]) {
      const rendered = renderOrRefuse(clip, {
        id: 'probe',
        kind,
        startTime: 0,
        endTime: 1,
        lowHz: 1200,
        highHz: 1800,
        gainDb,
      });
      if (!rendered) continue;
      for (const frequency of [1500, 6000]) {
        expect(
          db(amplitudeAt(rendered, frequency, sampleRate) / 0.25),
          `${kind} at ${gainDb} dB made ${frequency} Hz louder. README.md, docs/guide.md, ` +
            'docs/methodology.md and the Removed view in App.tsx say Removed is only what edits ' +
            'took away and that gains run from 0 to −60 dB. Correct them before changing this test.',
        ).toBeLessThan(0.5);
      }
    }
  });
});

// The same table drives the docs check, so a new kind cannot ship undocumented either.
// In the instruction ablation (December 2026), five of nine agents that added an edit kind
// updated no docs at all.
describe('every edit kind is documented', () => {
  const docs: Record<string, string> = {
    'README.md': readme,
    'docs/guide.md': guide,
    'docs/methodology.md': methodology,
    'docs/customizing.md': customizing,
  };
  it.each(KINDS)('%s', (kind) => {
    // The whole word, so "reduction" does not count as naming Reduce.
    const name = new RegExp(`\\b${kind.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    const missing = Object.keys(docs).filter((path) => !name.test(docs[path]));
    expect(
      missing,
      `"${kind}" changes what people can do. Describe it in each of these docs.`,
    ).toEqual([]);
  });
});
