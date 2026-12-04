import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sampleClock,wrapTicks} from '../src/clock.mjs';
import {readPart} from '../src/part.mjs';
import {combineEvents,partEvents} from '../src/events.mjs';
import {pulse,renderClicks} from '../src/click.mjs';
import {quantize,toWave} from '../src/wave.mjs';
import {decodeScore,encodeScore,example,renderScore,scoreOf} from '../src/score.mjs';
const bars=1920;
const clock=sampleClock(8000,123);
const event=(voice,strength,frame=0)=>({voice,strength,frame});

test('clock preserves the absolute frame count after one hundred twenty bars',()=>{
  assert.equal(clock.framesAt(bars),15610);
  assert.equal(clock.framesAt(120*bars),1873171);
  assert.notEqual(clock.framesAt(120*bars),120*clock.framesAt(bars));
});
test('clock preserves fractional ticks until the sample rounding step',()=>{
  assert.equal(clock.framesAt(1920,7),2230);
  assert.notEqual(clock.framesAt(1920,7),clock.framesAt(Math.round(1920/7)));
});
test('clock wraps a negative phase to the positive bar interval',()=>{
  assert.equal(wrapTicks(-1,bars),1919);
  assert.equal(wrapTicks(1920,bars),0);
});
test('clock uses the chosen native sample rate for one beat',()=>{
  assert.equal(sampleClock(44100,120).framesAt(480),22050);
});
test('clock rejects unsupported rate, tempo or denominator',()=>{
  assert.throws(()=>sampleClock(500,123),/sample rate/);
  assert.throws(()=>sampleClock(8000,29),/tempo/);
  assert.throws(()=>clock.framesAt(1,0),/rational/);
});

test('part preserves a rest between a heavy and a regular pulse',()=>{
  assert.deepEqual(readPart('2 0 1',0,bars),{strengths:[2,0,1],phase:0});
});
test('part accepts leading and repeated whitespace',()=>{
  assert.deepEqual(readPart(' 1  2\t0\n2 ',0,bars).strengths,[1,2,0,2]);
});
test('part rejects ad-hoc compact or fractional strengths',()=>{
  assert.throws(()=>readPart('101',0,bars),/strengths/);
  assert.throws(()=>readPart('1 .5',0,bars),/strengths/);
});
test('part excludes phases equal to the total bar length',()=>{
  assert.throws(()=>readPart('1 2',-bars,bars),/phase/);
  assert.throws(()=>readPart('1 2',bars,bars),/phase/);
});
test('part accepts at most twelve steps at the allowed phase edge',()=>{
  assert.equal(readPart('1 '.repeat(12),1919,bars).strengths.length,12);
  assert.throws(()=>readPart('1 '.repeat(13),0,bars),/strengths/);
});

test('events keeps the phased late pulse at tick nineteen nineteen',()=>{
  const last=partEvents(readPart('2 1 1',639,bars),bars,0,clock).at(-1);
  assert.deepEqual(last,{voice:0,step:3,numerator:5757,denominator:3,frame:15602,strength:1});
});
test('events wraps pulse identity and never treats a rest as a trigger',()=>{
  const hits=partEvents(readPart('2 0 1',-1,bars),bars,0,clock);
  assert.equal(hits.length,2);
  assert.equal(hits[0].step,3);
  assert.equal(hits[1].strength,2);
});
test('events respects the rational seventh division under a wrapped phase',()=>{
  const hits=partEvents(readPart('2 1 1 1 1 1 1',1919,bars),bars,0,clock);
  const first=hits[0];
  assert.equal(first.numerator,1913);
  assert.equal(first.denominator,7);
  assert.equal(first.frame,2222);
  assert.equal(hits.at(-1).step,1);
});
test('events keeps both voices at a simultaneous pickup',()=>{
  const hits=combineEvents([readPart('2 0 0',0,bars),readPart('2 0 0 0 0',0,bars)],bars,clock);
  assert.deepEqual(hits.map(hit=>[hit.frame,hit.voice]),[[0,0],[0,1]]);
});
test('events orders nonaligned divisions by exact musical position',()=>{
  const hits=combineEvents([readPart('1 1 1',0,bars),readPart('1 1 1 1 1',0,bars)],bars,clock);
  assert.deepEqual(hits.map(hit=>hit.frame),[0,0,3122,5203,6244,9366,10407,12488]);
});

test('click mixes overlapping beats as an actual addition',()=>{
  const r=renderClicks(8000,500,[event(0,2),event(1,2)]);
  assert.equal(r.voices[0][0],.37);
  assert.equal(r.voices[1][0],.37);
  assert.equal(r.mix[0],.74);
});
test('click chooses a stronger amplitude for an accent',()=>{
  assert.equal(pulse(8000,0,2)[0],.37);
  assert.equal(pulse(8000,0,1)[0],.22);
});
test('click applies distinct voice frequencies and ends at zero',()=>{
  const a=pulse(8000,0,1),b=pulse(8000,1,1);
  assert.notEqual(a[3],b[3]);
  assert.equal(a.length,192);
  assert.ok(Math.abs(a.at(-1))===0);
});
test('click leaves rests and the other stem truly silent',()=>{
  const r=renderClicks(8000,100,[event(0,1,5),event(1,0)]);
  assert.ok(r.voices[1].every(v=>v===0));
  assert.ok(r.voices[0].slice(0,5).every(v=>v===0));
  assert.notEqual(r.voices[0][5],0);
});
test('click renders only the final valid frames of a one-shot preview',()=>{
  const r=renderClicks(8000,16,[event(1,1,15)]);
  assert.ok(r.mix.slice(0,-1).every(v=>v===0));
  assert.equal(r.mix.at(-1),.22);
});

test('wave PCM quantization saturates without sign reversal',()=>{
  assert.equal(quantize(2),32767);
  assert.equal(quantize(-2),-32768);
});
test('wave writes little-endian signed mono samples',()=>{
  const d=new DataView(toWave(8000,[-.5,0,.5]));
  assert.equal(d.getInt16(44,true),-16384);
  assert.equal(d.getInt16(46,true),0);
  assert.equal(d.getInt16(48,true),16384);
});
test('wave declares the actual RIFF byte length, rate and payload',()=>{
  const buffer=toWave(44100,[0,0,0,0]);
  const d=new DataView(buffer);
  assert.equal(d.getUint32(4,true),buffer.byteLength-8);
  assert.equal(d.getUint16(22,true),1);
  assert.equal(d.getUint32(24,true),44100);
  assert.equal(d.getUint32(40,true),8);
});
test('wave rejects invalid or nonfinite sample outputs',()=>{
  assert.throws(()=>toWave(8000,[Infinity]),/nonfinite/);
});
test('wave rejects empty buffers and bad sample rates',()=>{
  assert.throws(()=>toWave(-1,[0]),/positive/);
  assert.throws(()=>toWave(8000,[]),/frame count/);
});

test('score rejects a restored part that has no second valid step',()=>{
  const raw=JSON.stringify({version:1,settings:{...example,sequenceA:'1'}});
  assert.throws(()=>decodeScore(raw),/strengths/);
});
test('score serializes and restores both editable phase values',()=>{
  const edited={...example,phaseA:-20,phaseB:42,sequenceA:'0 2 2'};
  assert.deepEqual(decodeScore(encodeScore(edited)),edited);
});
test('score restores the example on an empty device and rejects unknown versions',()=>{
  assert.deepEqual(decodeScore(null),example);
  assert.throws(()=>decodeScore('{"version":3}'),/version/);
});
test('score migrates a version 1 shared-bar save and keeps its phases',()=>{
  const raw=JSON.stringify({version:1,settings:{beats:4,bpm:123,rate:8000,sequenceA:'2 1 1',phaseA:639,sequenceB:'2 0 1 1 0',phaseB:0}});
  const restored=decodeScore(raw);
  assert.equal(restored.mode,'bar');
  assert.equal(restored.phaseA,639);
  assert.equal(restored.sequenceB,'2 0 1 1 0');
  assert.ok(Number.isInteger(restored.cycleA)&&Number.isInteger(restored.cycleB));
});
test('score accepts one through eight whole beats',()=>{
  assert.equal(scoreOf({...example,beats:8}).span,3840);
  assert.throws(()=>scoreOf({...example,beats:0}),/whole beats/);
});
test('score confirms the rendered event and PCM length follow the same clock',()=>{
  const result=renderScore({...example,mode:'bar',bpm:123,sequenceA:'2 1 1',phaseA:639,sequenceB:'2 0 1 1 0',phaseB:0});
  assert.equal(result.events.length,6);
  assert.equal(result.length,15610);
  assert.equal(result.voices[1].length,result.mix.length);
  assert.equal(result.voices[0][15602],.22);
});
