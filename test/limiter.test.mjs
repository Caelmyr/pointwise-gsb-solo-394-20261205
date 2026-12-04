import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWorkbench,
  normalizeLimit,
  pcmPeak,
  violatingCodes,
  DEFAULT_LIMIT,
} from '../src/mixing.mjs';
import { quantize } from '../src/wave.mjs';
import { renderScore } from '../src/score.mjs';

// The exact rehearsal fixture from the task brief: 8 kHz / 240 BPM / one beat.
export const FIXTURE = {
  beats: 1,
  bpm: 240,
  rate: 8000,
  sequenceA: '2 1 2 1 2 1 2 1 2 1 2',
  phaseA: 0,
  sequenceB: '2 1 2 1 2 1 2 1 2 1 2 1',
  phaseB: 1,
};
const L = 14300;

test('fixture clock places A and B on the expected frames', () => {
  const wb = buildWorkbench(FIXTURE, L);
  const frames = wb.stems.events.map(e => [e.voice, e.step, e.frame]);
  assert.deepEqual(
    frames.filter(([v]) => v === 0).map(([, , f]) => f),
    [0, 182, 364, 545, 727, 909, 1091, 1273, 1455, 1636, 1818],
  );
  assert.deepEqual(
    frames.filter(([v]) => v === 1).map(([, , f]) => f),
    [4, 171, 338, 504, 671, 838, 1004, 1171, 1338, 1504, 1671, 1838],
  );
  assert.equal(wb.stems.length, 2000);
  // The raw synthesized mix really peaks at 15585 codes, frame 364.
  assert.deepEqual(wb.drafts.uniform.rawPeak, { peak: 15585, frame: 364, code: 15585 });
});

test('draft one scales both voices with one fixed ratio and keeps relative balance', () => {
  const { uniform } = buildWorkbench(FIXTURE, L).drafts;
  assert.ok(uniform.gain > 0 && uniform.gain < 1);
  assert.ok(Math.abs(uniform.gain - 0.9175563813) < 1e-9);
  // Both stems and the mix are the same single scaling of the raw render.
  for (let i = 0; i < uniform.mix.length; i++) {
    assert.ok(Math.abs(uniform.mix[i] - uniform.gain * uniform.rawMix[i]) < 1e-12);
  }
  const raw = renderScore(FIXTURE);
  for (let i = 0; i < uniform.mix.length; i++) {
    assert.ok(Math.abs(uniform.stems[0][i] - uniform.gain * raw.voices[0][i]) < 1e-12);
    assert.ok(Math.abs(uniform.stems[1][i] - uniform.gain * raw.voices[1][i]) < 1e-12);
  }
  // Largest usable ratio: the delivered mix reaches the ceiling and never passes it.
  assert.equal(uniform.peak.peak, L);
  assert.equal(uniform.peak.frame, 364);
  assert.deepEqual(violatingCodes(uniform.mix, L), []);
  assert.deepEqual(violatingCodes(uniform.stems[0], L), []);
  assert.deepEqual(violatingCodes(uniform.stems[1], L), []);
});

test('draft two freezes A sample-for-sample and reports every B strike in onset order', () => {
  const wb = buildWorkbench(FIXTURE, L);
  const seq = wb.drafts.sequential;
  assert.equal(seq.feasible, true);
  assert.equal(seq.referencePeak.peak, 12124);
  assert.equal(seq.referencePeak.frame, 0);
  assert.equal(seq.rows.length, 12);
  // Processing order is the actual B start-sample order.
  assert.deepEqual(seq.rows.map(r => r.startFrame), [4, 171, 338, 504, 671, 838, 1004, 1171, 1338, 1504, 1671, 1838]);
  // The A stem handed to export is exactly the untouched reference render.
  const raw = renderScore(FIXTURE);
  for (let i = 0; i < raw.voices[0].length; i++) assert.equal(seq.stems[0][i], raw.voices[0][i]);
  // The adopted B stem is the sum of the same per-strike scaled one-shots.
  assert.deepEqual(violatingCodes(seq.mix, L), []);
  assert.equal(seq.peak.peak, L);
});

test('draft two pinpoints the first frame limiting B third strike as frame 364', () => {
  const seq = buildWorkbench(FIXTURE, L).drafts.sequential;
  const b3 = seq.rows.find(r => r.step === 3);
  assert.equal(b3.startFrame, 338);
  assert.equal(b3.strength, 2);
  assert.equal(b3.limitFrame, 364, 'must scan the whole tail, not the beat or onset');
  assert.equal(b3.preFrame, 364);
  assert.equal(b3.preCode, 15585);
  assert.equal(b3.prePeak, 15585);
  assert.ok(Math.abs(b3.ratio - 0.628723) < 2e-6, `ratio was ${b3.ratio}`);
  assert.equal(b3.postFrame, 364);
  assert.equal(b3.postCode, 14300);
  assert.equal(b3.postPeak, 14300);
  assert.ok(b3.ratio < 1 && b3.ratio > 0.6 && b3.ratio < 0.7);
});

test('draft two records the other two constrained B accents with their own frames', () => {
  const rows = buildWorkbench(FIXTURE, L).drafts.sequential.rows;
  const b5 = rows.find(r => r.step === 5);
  assert.equal(b5.startFrame, 671);
  assert.equal(b5.limitFrame, 727);
  assert.equal(b5.prePeak, 15142);
  assert.equal(b5.postPeak, 14300);
  assert.ok(Math.abs(b5.ratio - 0.720958) < 2e-6);
  const b11 = rows.find(r => r.step === 11);
  assert.equal(b11.startFrame, 1671);
  assert.equal(b11.limitFrame, 1671); // its own onset lobe meets A step 10's tail
  assert.equal(b11.prePeak, 15281);
  assert.equal(b11.postPeak, 14300);
  assert.ok(Math.abs(b11.ratio - 0.919081) < 2e-6);
  // Every unconstrained strike keeps the original loudness and has no limit frame.
  for (const step of [1, 2, 4, 6, 7, 8, 9, 10, 12]) {
    const row = rows.find(r => r.step === step);
    assert.equal(row.ratio, 1, `B${step} should stay at original loudness`);
    assert.equal(row.limitFrame, null, `B${step} should have no limiting frame`);
    assert.equal(row.prePeak, row.postPeak, `B${step} peaks must agree before/after`);
  }
  assert.equal(rows.filter(r => r.ratio < 1).length, 3);
});

test('a ceiling above the raw peak leaves both drafts at full loudness', () => {
  const wb = buildWorkbench(FIXTURE, 32767);
  assert.equal(wb.drafts.uniform.gain, 1);
  assert.equal(wb.drafts.uniform.peak.peak, 15585);
  const seq = wb.drafts.sequential;
  assert.equal(seq.feasible, true);
  assert.ok(seq.rows.every(r => r.ratio === 1 && r.limitFrame === null));
  const raw = renderScore(FIXTURE);
  for (let i = 0; i < raw.mix.length; i++) assert.ok(Math.abs(seq.mix[i] - raw.mix[i]) < 1e-12, 'full-gain adoption keeps the raw mix within summation order rounding');
});

test('when A alone crosses the ceiling draft two is declared undeliverable', () => {
  const wb = buildWorkbench(FIXTURE, 12000);
  const uniform = wb.drafts.uniform;
  assert.ok(uniform.gain < 1);
  assert.equal(uniform.peak.peak, 12000);
  assert.deepEqual(violatingCodes(uniform.mix, 12000), []);
  const seq = wb.drafts.sequential;
  assert.equal(seq.feasible, false);
  assert.match(seq.reason, /A/);
  assert.match(seq.reason, /12124/);
  assert.match(seq.reason, /12000/);
  assert.deepEqual(seq.rows, []);
  // The frozen reference itself is still exposed for inspection.
  assert.equal(seq.stems[0].length, wb.stems.voiceA.length);
  assert.equal(pcmPeak(seq.stems[0]).peak, 12124);
});

test('phase changes reorder and wrap B and the scan follows actual frames', () => {
  const zeroPhase = buildWorkbench({ ...FIXTURE, phaseB: 0 }, L);
  assert.equal(zeroPhase.drafts.sequential.rows[0].startFrame, 0);
  assert.ok(zeroPhase.drafts.sequential.feasible);
  assert.deepEqual(violatingCodes(zeroPhase.drafts.sequential.mix, L), []);

  const wrapped = buildWorkbench({ ...FIXTURE, phaseB: -1 }, L);
  const wrows = wrapped.drafts.sequential.rows;
  const frames = wrows.map(r => r.startFrame);
  assert.deepEqual(frames, [...frames].sort((a, b) => a - b), 'rows stay in actual sample order');
  const wrappedFirstStep = wrows.find(r => r.step === 1);
  assert.equal(wrappedFirstStep.startFrame, 1996, 'negative one-tick phase wraps B step 1 to the bar edge and processes last');
  assert.equal(frames[0], 163, 'the unwrapped step 2 is the earliest B onset after the wrap');
  assert.deepEqual(violatingCodes(wrapped.drafts.uniform.mix, L), []);
  assert.equal(wrapped.drafts.sequential.feasible, true);
  assert.deepEqual(violatingCodes(wrapped.drafts.sequential.mix, L), []);
});

test('the two drafts always derive from the same score render', () => {
  const wb = buildWorkbench(FIXTURE, L);
  assert.equal(wb.drafts.uniform.limit, L);
  assert.equal(wb.drafts.sequential.limit, L);
  assert.equal(wb.drafts.uniform.rawMix.length, wb.stems.length);
  assert.equal(wb.drafts.sequential.mix.length, wb.stems.length);
  assert.deepEqual(wb.settings.sequenceA, FIXTURE.sequenceA);
  assert.deepEqual(wb.settings.sequenceB, FIXTURE.sequenceB);
  assert.equal(wb.settings.phaseB, 1);
});

test('limit input validation accepts PCM code range and rejects junk', () => {
  assert.equal(normalizeLimit('14300'), 14300);
  assert.equal(normalizeLimit(DEFAULT_LIMIT), 14300);
  for (const bad of [0, -1, 32769, 1.5, 'abc', null, undefined, NaN]) {
    assert.throws(() => buildWorkbench(FIXTURE, bad), /峰值上限/);
  }
});

test('every feasible draft stays inside the ceiling across varied scores and limits', () => {
  const scores = [
    FIXTURE,
    { ...FIXTURE, phaseB: 1900 % 480, sequenceB: '2 1 2 1 2 1 2 1 2 1 2 1' },
    { beats: 4, bpm: 123, rate: 8000, sequenceA: '2 1 1', phaseA: 639, sequenceB: '2 0 1 1 0', phaseB: 0 },
    { beats: 2, bpm: 240, rate: 44100, sequenceA: '2 2 2 2', phaseA: 10, sequenceB: '2 1 2 1 2 1 2 1', phaseB: -7 },
    { beats: 1, bpm: 30, rate: 48000, sequenceA: '2 0 2 0 2', phaseA: 0, sequenceB: '1 1 1 1 1 1 1', phaseB: 3 },
  ];
  for (const score of scores) {
    for (const limit of [1, 1000, 12124, 14300, 20000, 32768]) {
      const wb = buildWorkbench(score, limit);
      // The device ceiling binds the delivered MIXES (and draft-one's shared scaling).
      assert.deepEqual(violatingCodes(wb.drafts.uniform.mix, limit), [], `uniform mix ${limit}`);
      if (wb.drafts.sequential.feasible) {
        assert.deepEqual(violatingCodes(wb.drafts.sequential.mix, limit), [], `seq mix ${limit}`);
        // The frozen A reference was the feasibility gate, so its own codes fit.
        assert.deepEqual(violatingCodes(wb.drafts.sequential.stems[0], limit), [], `seq A stem ${limit}`);
        for (const row of wb.drafts.sequential.rows) {
          assert.ok(row.ratio >= 0 && row.ratio <= 1);
          if (row.limitFrame !== null) assert.ok(row.prePeak > limit);
          assert.ok(row.postPeak <= limit);
        }
      } else {
        assert.ok(wb.drafts.sequential.reason.includes('无法交付'));
      }
    }
  }
});

test('quantized outputs are finite int16-ready values without saturation clipping', () => {
  const wb = buildWorkbench(FIXTURE, L);
  for (const track of [wb.drafts.uniform.mix, ...wb.drafts.uniform.stems, wb.drafts.sequential.mix, ...wb.drafts.sequential.stems]) {
    for (const sample of track) {
      const q = quantize(sample);
      assert.ok(Number.isInteger(q));
      assert.ok(q >= -32768 && q <= 32767);
    }
  }
  assert.equal(pcmPeak(new Float64Array([0.1, -0.2])).peak, Math.abs(quantize(-0.2)));
});
