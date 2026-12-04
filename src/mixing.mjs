import { scoreOf } from './score.mjs';
import { combineEvents } from './events.mjs';
import { renderClicks, pulse } from './click.mjs';
import { quantize } from './wave.mjs';

/**
 * Peak-limited mixing for the two Meter Strip voices.
 *
 * The rehearsal device speaks signed 16-bit PCM codes, so a ceiling `limit`
 * is an integer code magnitude: every exported sample must satisfy
 * |quantize(sample)| <= limit. All gain decisions are made in floating point
 * *before* PCM quantization -- the mixes are never hard-clipped after the fact.
 */
export const PCM_SCALE = 32768;
export const DEFAULT_LIMIT = 14300;
export const DRAFTS = ['uniform', 'sequential'];

export function normalizeLimit(value) {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 32768) {
    throw new Error('峰值上限必须是 1 到 32768 之间的整数（16 位 PCM 码值）。');
  }
  return n;
}

export function normalizeDraft(value) {
  if (value !== 'uniform' && value !== 'sequential') {
    throw new Error('Choose the uniform or the per-strike B draft.');
  }
  return value;
}

/** Peak of a float track after the same rounding used by the WAV writer. */
export function pcmPeak(samples) {
  let peak = 0;
  let frame = -1;
  let code = 0;
  for (let i = 0; i < samples.length; i++) {
    const q = quantize(samples[i]);
    const magnitude = Math.abs(q);
    if (magnitude > peak) {
      peak = magnitude;
      frame = i;
      code = q;
    }
  }
  return { peak, frame, code };
}

function scaleTrack(source, gain) {
  const out = new Float64Array(source.length);
  for (let i = 0; i < source.length; i++) out[i] = source[i] * gain;
  return out;
}

/**
 * Render the raw, unlimted A and B stems on the single-bar frame grid.
 * Both drafts are always derived from this one render of the same score.
 */
export function renderStems(input) {
  const parsed = scoreOf(input);
  const events = combineEvents(parsed.parts, parsed.span, parsed.clock);
  const length = parsed.clock.framesAt(parsed.span);
  const { voices } = renderClicks(parsed.settings.rate, length, events);
  return {
    settings: parsed.settings,
    span: parsed.span,
    length,
    events,
    voiceA: voices[0],
    voiceB: voices[1],
  };
}

function mixOf(a, b) {
  const mix = new Float64Array(a.length);
  for (let i = 0; i < a.length; i++) mix[i] = a[i] + b[i];
  return mix;
}

/**
 * Draft one -- uniform ratio.
 *
 * A and B are multiplied by ONE fixed gain, so their original relative
 * dynamics are untouched. The gain is the largest value in [0,1] for which
 * every sample of the scaled sum stays inside the ceiling. When the raw mix
 * already fits, the gain stays exactly 1 (no unnecessary attenuation).
 */
export function uniformDraft(stems, limitValue) {
  const limit = normalizeLimit(limitValue);
  const ceiling = limit / PCM_SCALE;
  const rawMix = mixOf(stems.voiceA, stems.voiceB);
  const rawPeak = pcmPeak(rawMix);

  let gain = 1;
  for (let i = 0; i < rawMix.length; i++) {
    const sample = rawMix[i];
    if (sample !== 0) gain = Math.min(gain, ceiling / Math.abs(sample));
  }
  gain = Math.max(0, gain);

  const mix = scaleTrack(rawMix, gain);
  const stemA = scaleTrack(stems.voiceA, gain);
  const stemB = scaleTrack(stems.voiceB, gain);
  return {
    kind: 'uniform',
    label: '档一 · 两声部同一比例',
    limit,
    gain,
    rawPeak,
    peak: pcmPeak(mix),
    rawMix,
    mix,
    stems: [stemA, stemB],
  };
}

/**
 * Draft two -- A is the frozen accompaniment reference; only B is reduced,
 * one whole strike at a time.
 *
 * B strikes are visited in their actual onset sample order. The running mix
 * starts as the untouched A stem and accumulates already-adopted B strikes at
 * their chosen ratios. For the strike in hand, every sample of its complete
 * pulse that lands on the bar grid and overlaps the running mix is checked on
 * both polarities; the returned ratio is the largest value in [0,1] that keeps
 * the whole strike inside the ceiling. A strike that already fits keeps r = 1.
 *
 * If the A reference alone exceeds the PCM ceiling, this draft cannot be
 * delivered: no amount of B reduction can repair the reference.
 */
export function sequentialDraft(stems, limitValue) {
  const limit = normalizeLimit(limitValue);
  const ceiling = limit / PCM_SCALE;
  const referencePeak = pcmPeak(stems.voiceA);

  if (referencePeak.peak > limit) {
    return {
      kind: 'sequential',
      label: '档二 · A 参照，B 逐击限幅',
      limit,
      feasible: false,
      reason: `参照声部 A 自己的实际 PCM 峰为 ${referencePeak.peak}（第 ${referencePeak.frame} 帧，码值 ${referencePeak.code}），已超过上限 ±${limit}；A 一个样本也不能动，所以这一档无法交付。`,
      referencePeak,
      rows: [],
      mix: stems.voiceA,
      stems: [stems.voiceA, new Float64Array(stems.length)],
      peak: referencePeak,
    };
  }

  const running = Float64Array.from(stems.voiceA);
  const adoptedB = new Float64Array(stems.length);
  const hits = stems.events
    .filter(event => event.voice === 1)
    .sort((x, y) => x.frame - y.frame || x.numerator - y.numerator || x.step - y.step);

  const rows = [];
  for (const hit of hits) {
    // The exact one-shot pulse that was added to the raw B stem.
    const wave = pulse(stems.settings.rate, 1, hit.strength);
    const start = hit.frame;
    const end = Math.min(stems.length, start + wave.length);

    let ratio = 1;
    let limitFrame = null;
    let ratioFrame = -1;
    let prePeak = 0;
    let preFrame = -1;
    let preCode = 0;

    for (let frame = start; frame < end; frame++) {
      const offset = frame - start;
      const strikeSample = wave[offset];
      const existing = running[frame];
      const prospective = existing + strikeSample;

      const prospectiveCode = quantize(prospective);
      const magnitude = Math.abs(prospectiveCode);
      if (magnitude > prePeak) {
        prePeak = magnitude;
        preFrame = frame;
        preCode = prospectiveCode;
      }
      if (limitFrame === null && magnitude > limit) limitFrame = frame;

      // Largest r >= 0 satisfying -C <= existing + r*strikeSample <= C.
      let bound = null;
      if (strikeSample > 0) bound = (ceiling - existing) / strikeSample;
      else if (strikeSample < 0) bound = (-ceiling - existing) / strikeSample;
      if (bound !== null && Number.isFinite(bound) && bound < ratio) {
        ratio = bound;
        ratioFrame = frame;
      }
    }

    ratio = Math.min(1, Math.max(0, ratio));

    let postPeak = 0;
    let postFrame = -1;
    let postCode = 0;
    for (let frame = start; frame < end; frame++) {
      const offset = frame - start;
      const value = running[frame] + ratio * wave[offset];
      const code = quantize(value);
      const magnitude = Math.abs(code);
      if (magnitude > postPeak) {
        postPeak = magnitude;
        postFrame = frame;
        postCode = code;
      }
    }

    // Adopt this strike: the same ratio scales the complete one-shot tail.
    for (let frame = start; frame < end; frame++) {
      const contribution = ratio * wave[frame - start];
      adoptedB[frame] += contribution;
      running[frame] += contribution;
    }

    rows.push({
      step: hit.step,
      startFrame: hit.frame,
      numerator: hit.numerator,
      denominator: hit.denominator,
      strength: hit.strength,
      duration: wave.length,
      ratio,
      ratioFrame: ratioFrame < 0 ? null : ratioFrame,
      limitFrame,
      prePeak,
      preFrame,
      preCode,
      postPeak,
      postFrame,
      postCode,
    });
  }

  return {
    kind: 'sequential',
    label: '档二 · A 参照，B 逐击限幅',
    limit,
    feasible: true,
    reason: null,
    referencePeak,
    rows,
    mix: running,
    stems: [stems.voiceA, adoptedB],
    peak: pcmPeak(running),
    limitedCount: rows.filter(row => row.ratio < 1).length,
  };
}

/** Build both deliverable drafts from one score and one shared ceiling. */
export function buildWorkbench(input, limitValue) {
  const limit = normalizeLimit(limitValue);
  const stems = renderStems(input);
  const uniform = uniformDraft(stems, limit);
  const sequential = sequentialDraft(stems, limit);
  return {
    settings: stems.settings,
    limit,
    stems,
    drafts: { uniform, sequential },
  };
}

/** Assert the delivered PCM-ready tracks really respect the ceiling. */
export function violatingCodes(track, limit) {
  const frames = [];
  for (let i = 0; i < track.length; i++) {
    if (Math.abs(quantize(track[i])) > limit) frames.push(i);
  }
  return frames;
}
