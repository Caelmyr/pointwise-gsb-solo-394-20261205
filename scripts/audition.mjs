// Renders the user's rehearsal score to real WAV files and prints the trigger
// tables for cross-checking. Run: node scripts/audition.mjs
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {renderScore,scoreOf} from '../src/score.mjs';
import {describeAnalysis,fmtTicks} from '../src/cycles.mjs';
import {toWave} from '../src/wave.mjs';

const score={
  mode:'cycles',beats:4,bpm:120,rate:8000,
  sequenceA:'2 0 1 2 0 1',phaseA:-47,cycleA:600,
  sequenceB:'2 0 1 1',phaseB:-17,cycleB:900,
};
const out=new URL('../out/',import.meta.url).pathname;
mkdirSync(out,{recursive:true});

function table(events,length) {
  return events.map((e,i)=>{
    const tick=fmtTicks([e.tickNum,e.tickDen]);
    const placed=((e.frame%length)+length)%length;
    const sample=placed===e.frame?String(e.frame):`${e.frame} -> ${placed}`;
    return `${String(i+1).padStart(3)}  ${e.voice===0?'A':'B'}  tick ${tick.padStart(5)}  step ${e.step}  strength ${e.strength}  sample ${sample}`;
  }).join('\n');
}

function checkWav(path,rate,samples) {
  const b=readFileSync(path);
  const ok=b.toString('latin1',0,4)==='RIFF'&&b.readUInt32LE(24)===rate&&b.readUInt32LE(40)===samples*2
    &&b.length===44+samples*2;
  if(!ok) throw new Error(`WAV check failed for ${path}`);
  return b.length;
}

for(const bpm of [120,123]) {
  const input={...score,bpm};
  const result=renderScore(input);
  const {lines}=describeAnalysis(scoreOf(input).parts,scoreOf(input).clock);
  console.log(`\n=== ${bpm} BPM · 8000 Hz ===`);
  console.log(lines.join('\n'));
  for(const kind of ['teacher','short']) {
    const loop=result.loops[kind];
    const path=`${out}meter-strip-${kind}-${bpm}bpm.wav`;
    writeFileSync(path,Buffer.from(toWave(input.rate,loop.mix)));
    const bytes=checkWav(path,input.rate,loop.length);
    const rows=table(loop.events,loop.length);
    writeFileSync(`${out}meter-strip-${kind}-${bpm}bpm.triggers.txt`,rows+'\n');
    console.log(`\n-- ${kind} loop: score reset ${fmtTicks(loop.ticks)} ticks -> output ${fmtTicks(loop.outTicks)} ticks = ${loop.length} samples (${bytes} bytes) -> ${path}`);
    console.log(loop.events.length<=20?rows:`${rows.split('\n').slice(0,6).join('\n')}\n … (${loop.events.length} triggers total, full table in meter-strip-${kind}-${bpm}bpm.triggers.txt)\n${rows.split('\n').slice(-3).join('\n')}`);
  }
}
