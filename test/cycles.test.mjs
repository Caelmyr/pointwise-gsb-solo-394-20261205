import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reduce,lcmFractions,modFraction,roundFraction} from '../src/fraction.mjs';
import {minimalShift,analyzeCycles,loopEvents,renderLoop,describeAnalysis,fmtTicks} from '../src/cycles.mjs';
import {renderScore,scoreOf,example,encodeScore,decodeScore} from '../src/score.mjs';
import {sampleClock} from '../src/clock.mjs';
import {pulse} from '../src/click.mjs';
import {toWave} from '../src/wave.mjs';

const parts=scoreOf(example).parts;
const at120=sampleClock(8000,120);
const at123=sampleClock(8000,123);
const plain=events=>events.map(e=>[Number(e.tickNum)/Number(e.tickDen),e.voice,e.step,e.strength,e.frame]);

test('fraction finds the least common multiple of fractions',()=>{
  assert.deepEqual(lcmFractions([1n,2n],[1n,3n]),[1n,1n]);
  assert.deepEqual(lcmFractions([300n,1n],[900n,1n]),[900n,1n]);
  assert.deepEqual(lcmFractions([1800n,1n],[123n,1n]),[73800n,1n]);
  assert.deepEqual(lcmFractions([2n,3n],[4n,5n]),[4n,1n]);
});
test('fraction reduces, takes remainders and rounds halves up',()=>{
  assert.deepEqual(reduce(480000n,59040n),[1000n,123n]);
  assert.deepEqual(modFraction([1200n,1n],[900n,1n]),[300n,1n]);
  assert.equal(roundFraction(25n,10n),3n);
  assert.equal(roundFraction(24n,10n),2n);
});

test('cycles finds the smallest step shift that keeps every strength',()=>{
  assert.equal(minimalShift([2,0,1,2,0,1]),3);
  assert.equal(minimalShift([2,0,1,1]),4);
  assert.equal(minimalShift([1,1,1,1]),1);
  assert.equal(minimalShift([2,0,1,1,0,1]),6);
});

test('cycles resets the score numbering at the least common cycle multiple',()=>{
  const a=analyzeCycles(parts,at120);
  assert.deepEqual(a.teacher.ticks,[1800n,1n]);
  assert.deepEqual(a.short.ticks,[900n,1n]);
  assert.deepEqual(a.voices[0].effective,[300n,1n]);
  assert.deepEqual(a.voices[1].effective,[900n,1n]);
});
test('cycles needs no extra wait when the sample grid already divides the reset',()=>{
  const a=analyzeCycles(parts,at120);
  assert.deepEqual(a.perTick,[25n,3n]);
  assert.deepEqual(a.teacher.outTicks,[1800n,1n]);
  assert.equal(a.teacher.samples,15000n);
  assert.deepEqual(a.short.outTicks,[900n,1n]);
  assert.equal(a.short.samples,7500n);
});
test('cycles waits for the sample clock phase before truncating at 123 BPM',()=>{
  const a=analyzeCycles(parts,at123);
  assert.deepEqual(a.perTick,[1000n,123n]);
  assert.deepEqual(a.teacher.ticks,[1800n,1n]);
  assert.deepEqual(a.teacher.outTicks,[73800n,1n]);
  assert.equal(a.teacher.samples,600000n);
  assert.deepEqual(a.short.outTicks,[36900n,1n]);
  assert.equal(a.short.samples,300000n);
});
test('cycles re-judges the short loop after one repeated strength changes',()=>{
  const edited=scoreOf({...example,sequenceA:'2 0 1 1 0 1'}).parts;
  const a=analyzeCycles(edited,at120);
  assert.deepEqual(a.voices[0].effective,[600n,1n]);
  assert.deepEqual(a.short.ticks,[1800n,1n]);
  assert.deepEqual(a.teacher.ticks,[1800n,1n]);
});

test('cycles lists every trigger of the short loop with step and sample',()=>{
  const a=analyzeCycles(parts,at120);
  assert.deepEqual(plain(loopEvents(parts,a.short.outTicks,a.perTick)),[
    [153,0,3,1,1275],[253,0,4,2,2108],[433,1,3,1,3608],
    [453,0,6,1,3775],[553,0,1,2,4608],[658,1,4,1,5483],
    [753,0,3,1,6275],[853,0,4,2,7108],[883,1,1,2,7358],
  ]);
});
test('cycles lists every trigger of the teacher loop across three and two cycles',()=>{
  const a=analyzeCycles(parts,at120);
  const events=loopEvents(parts,a.teacher.outTicks,a.perTick);
  assert.equal(events.length,18);
  assert.equal(events.filter(e=>e.voice===0).length,12);
  assert.equal(events.filter(e=>e.voice===1).length,6);
  const byTick=Object.fromEntries(events.map(e=>[Number(e.tickNum)/Number(e.tickDen),e]));
  assert.deepEqual([byTick[1053].step,byTick[1053].frame],[6,8775]);
  assert.deepEqual([byTick[1783].voice,byTick[1783].step,byTick[1783].frame],[1,1,14858]);
});
test('cycles never restarts one voice when the other completes a cycle',()=>{
  const a=analyzeCycles(parts,at120);
  const ticks=loopEvents(parts,a.teacher.outTicks,a.perTick)
    .filter(e=>e.voice===1).map(e=>Number(e.tickNum)/Number(e.tickDen));
  assert.deepEqual(ticks,[433,658,883,1333,1558,1783]);
});
test('cycles wraps a large positive phase back into its own cycle',()=>{
  const shifted=scoreOf({...example,phaseA:590}).parts;
  const a=analyzeCycles(shifted,at120);
  const ticks=loopEvents(shifted,a.short.outTicks,a.perTick)
    .filter(e=>e.voice===0).map(e=>Number(e.tickNum)/Number(e.tickDen));
  assert.deepEqual(ticks,[190,290,490,590,790,890]);
});

test('cycles splices only the seam-crossing tail onto the loop head',()=>{
  const a=analyzeCycles(parts,at120);
  const events=loopEvents(parts,a.short.outTicks,a.perTick);
  const {voices}=renderLoop(8000,7500,events);
  const wave=pulse(8000,1,2);
  assert.equal(voices[1][7358],wave[0]);
  for(let i=0;i<50;i++) assert.ok(Math.abs(voices[1][i]-wave[142+i])===0);
  assert.equal(voices[1][50],0);
});
test('cycles loop equals the seamless infinite signal sliced at the seam',()=>{
  for(const [clock,kind] of [[at120,'teacher'],[at120,'short'],[at123,'short']]) {
    const a=analyzeCycles(parts,clock);
    const info=a[kind];
    const length=Number(info.samples);
    const once=renderLoop(8000,length,loopEvents(parts,info.outTicks,a.perTick)).mix;
    const twice=renderLoop(8000,2*length,loopEvents(parts,[info.outTicks[0]*2n,info.outTicks[1]],a.perTick)).mix;
    assert.deepEqual([...twice.slice(0,length)],[...once]);
    assert.deepEqual([...twice.slice(length)],[...once]);
  }
});
test('cycles places repeated triggers by accumulated time, never by tiling',()=>{
  const a=analyzeCycles(parts,at123);
  const frames=loopEvents(parts,a.teacher.outTicks,a.perTick)
    .filter(e=>e.voice===0&&e.step===1).map(e=>e.frame);
  assert.equal(frames.length,123);
  const gaps=new Set(frames.slice(1).map((f,i)=>f-frames[i]));
  assert.deepEqual([...gaps].sort((x,y)=>x-y),[4878,4879]);
});

test('cycles renders both loops of the example score at 120 BPM',()=>{
  const result=renderScore(example);
  assert.equal(result.mode,'cycles');
  assert.equal(result.loops.teacher.length,15000);
  assert.equal(result.loops.short.length,7500);
  assert.equal(result.loops.teacher.events.length,18);
  assert.equal(result.loops.short.events.length,9);
  assert.equal(result.loops.short.voices[1][0],pulse(8000,1,2)[142]);
});
test('cycles exports a WAV whose payload matches the loop length',()=>{
  const result=renderScore(example);
  const buffer=toWave(8000,result.loops.short.mix);
  assert.equal(buffer.byteLength,44+7500*2);
  const d=new DataView(buffer);
  assert.equal(d.getUint32(24,true),8000);
  assert.equal(d.getUint32(40,true),7500*2);
});
test('cycles refuses to render a loop beyond the sample limit',()=>{
  assert.throws(()=>renderScore({...example,cycleA:3840,cycleB:3839}),/limit/);
});

test('cycles explains why neither loop can be shorter',()=>{
  const {lines}=describeAnalysis(parts,at120);
  const text=lines.join('\n');
  assert.match(text,/Teacher loop \(score reset\): 1800 ticks → machine output 1800 ticks = 15000 samples/);
  assert.match(text,/at 600 B is only at 617\/900 of its cycle/);
  assert.match(text,/at 1200 B is only at 317\/900 of its cycle/);
  assert.match(text,/A repeats every 3 steps \(300 ticks\) — shift 1 breaks at step 1: 2≠0; shift 2 breaks at step 1: 2≠1; shift 3 matches/);
  assert.match(text,/B has no shorter repeat — shift 1 breaks at step 1: 2≠0; shift 2 breaks at step 1: 2≠1; shift 3 breaks at step 1: 2≠1/);
  assert.match(text,/A sits at 347\/600 of its cycle \(step 4; started at step 1\)/);
  assert.match(text,/25\/3 samples per tick/);
  assert.match(text,/no extra wait/);
});
test('cycles reports the stretched machine output at 123 BPM',()=>{
  const {lines}=describeAnalysis(parts,at123);
  const text=lines.join('\n');
  assert.match(text,/teacher 1800 → 73800 ticks, short 900 → 36900 ticks/);
  assert.match(text,/1000\/123 samples per tick/);
});
test('cycles formats whole and fractional tick counts',()=>{
  assert.equal(fmtTicks([1800n,1n]),'1800');
  assert.equal(fmtTicks([7n,2n]),'7/2 (3.5)');
});

test('cycles saves and reopens both cycles and phases',()=>{
  const edited={...example,cycleA:480,cycleB:720,phaseA:-5,phaseB:33,bpm:123};
  assert.deepEqual(decodeScore(encodeScore(edited)),edited);
});
test('cycles validates whole cycle lengths within range',()=>{
  for(const cycleA of [0,-3,2.5,3841]) {
    assert.throws(()=>scoreOf({...example,cycleA}),/cycle/);
  }
  assert.throws(()=>scoreOf({...example,mode:'x'}),/mode/);
});
