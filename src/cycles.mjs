import {ticksPerBeat} from './clock.mjs';
import {reduce,lcmFractions,modFraction,roundFraction,addFractions,compareFractions} from './fraction.mjs';
import {pulse} from './click.mjs';

export const labels=['A','B'];

// Smallest step shift (1..n) that leaves the strength sequence unchanged.
// The voice's audible pattern therefore repeats every shift/n of its cycle.
export function minimalShift(strengths) {
  const n=strengths.length;
  for(let shift=1;shift<=n;shift++) {
    let same=true;
    for(let i=0;i<n&&same;i++) if(strengths[i]!==strengths[(i+shift)%n]) same=false;
    if(same) return shift;
  }
}

// First mismatching step for every shift smaller than the minimal one, as
// concrete evidence of why the voice cannot reset any earlier.
export function shiftWitnesses(strengths,shift) {
  const found=[];
  for(let s=1;s<shift;s++) {
    for(let i=0;i<strengths.length;i++) {
      const j=(i+s)%strengths.length;
      if(strengths[i]!==strengths[j]) {found.push({shift:s,step:i+1,left:strengths[i],right:strengths[j]});break;}
    }
  }
  return found;
}

export function fmtTicks([num,den]) {
  return den===1n?String(num):`${num}/${den} (${Number(num)/Number(den)})`;
}

// Loop analysis for independently cycling voices.
// parts: [{strengths, phase, cycle}], clock: {rate, bpm}.
export function analyzeCycles(parts,clock) {
  const voices=parts.map(part=>{
    const steps=part.strengths.length;
    const shift=minimalShift(part.strengths);
    return {
      cycle:part.cycle,steps,shift,
      effective:reduce(BigInt(shift)*BigInt(part.cycle),BigInt(steps)),
      witnesses:shiftWitnesses(part.strengths,shift),
    };
  });
  const whole=voices.map(v=>[BigInt(v.cycle),1n]);
  const teacherTicks=whole.reduce(lcmFractions);
  const shortTicks=voices.map(v=>v.effective).reduce(lcmFractions);
  const perTick=reduce(BigInt(clock.rate)*60n,BigInt(clock.bpm)*BigInt(ticksPerBeat));
  const align=ticks=>lcmFractions(ticks,[perTick[1],1n]);
  const samples=ticks=>(ticks[0]*perTick[0])/(ticks[1]*perTick[1]);
  const teacherOut=align(teacherTicks),shortOut=align(shortTicks);
  return {
    voices,perTick,phaseTicks:perTick[1],
    teacher:{ticks:teacherTicks,outTicks:teacherOut,samples:samples(teacherOut)},
    short:{ticks:shortTicks,outTicks:shortOut,samples:samples(shortOut)},
  };
}

// Every trigger of every voice inside [0, outTicks), placed at the nearest
// sample of its exact accumulated time from the common start.
export function loopEvents(parts,outTicks,perTick) {
  const [limitNum,limitDen]=outTicks,[p,q]=perTick;
  const events=[];
  parts.forEach((part,voice)=>{
    const steps=BigInt(part.strengths.length),cycle=BigInt(part.cycle),phase=BigInt(part.phase);
    part.strengths.forEach((strength,i)=>{
      if(strength===0) return;
      // Step i sounds at i*cycle/steps + phase (mod cycle), as an exact fraction.
      // Reduce the first occurrence into [0, cycle) so no in-cycle image is missed.
      const period=cycle*steps;
      let num=((BigInt(i)*cycle+phase*steps)%period+period)%period;
      const den=steps;
      for(;num*limitDen<limitNum*den;num+=period) {
        const [tickNum,tickDen]=reduce(num,den);
        events.push({
          voice,step:i+1,strength,tickNum,tickDen,
          frame:Number(roundFraction(num*p,den*q)),
        });
      }
    });
  });
  events.sort((a,b)=>compareFractions([a.tickNum,a.tickDen],[b.tickNum,b.tickDen])||a.voice-b.voice);
  return events;
}

// Render one machine loop. A pulse whose tail crosses the end seam is spliced
// onto the head, so the buffer loops seamlessly; nothing is tiled per cycle.
export function renderLoop(rate,length,events) {
  if(!Number.isInteger(length)||length<=0) throw new Error('Need a positive loop length in samples.');
  const voices=[new Float64Array(length),new Float64Array(length)];
  for(const {frame,voice,strength} of events) {
    const wave=pulse(rate,voice,strength);
    const start=((frame%length)+length)%length;
    for(let i=0;i<wave.length;i++) voices[voice][(start+i)%length]+=wave[i];
  }
  const mix=voices[0].map((x,i)=>x+voices[1][i]);
  return {voices,mix};
}

function voiceReason(index,voice) {
  const label=labels[index];
  const why=voice.witnesses.map(w=>`shift ${w.shift} breaks at step ${w.step}: ${w.left}≠${w.right}`).join('; ');
  if(voice.shift<voice.steps) {
    return `${label} repeats every ${voice.shift} steps (${fmtTicks(voice.effective)} ticks) — ${why}; shift ${voice.shift} matches`;
  }
  return `${label} has no shorter repeat — ${why} — so it needs its whole ${voice.cycle}-tick cycle`;
}

// Where a voice sits inside its own cycle at a given tick, honouring its
// phase: the score position is (tick - phase) mod cycle.
function positionAt(part,tick) {
  return modFraction(addFractions(tick,[BigInt(-part.phase),1n]),[BigInt(part.cycle),1n]);
}

function homePosition(part) {
  return positionAt(part,[0n,1n]);
}

function stepAt(part,pos) {
  const into=Number(pos[0])/Number(pos[1])/part.cycle*part.strengths.length;
  return Math.min(part.strengths.length,Math.floor(into)+1);
}

// Candidate reset points below the limit that fail, with each other voice's
// score position as the concrete reason. Points are [tick, note] pairs.
function failedResets(parts,periods,limit) {
  const points=[];
  periods.forEach((period,i)=>{
    for(let tick=period;compareFractions(tick,limit)<0;tick=addFractions(tick,period)) {
      const others=[];
      parts.forEach((part,j)=>{
        if(j===i) return;
        const pos=positionAt(part,tick);
        if(compareFractions(pos,homePosition(part))!==0) {
          others.push(`${labels[j]} is only at ${fmtTicks(pos)}/${part.cycle} of its cycle`);
        }
      });
      if(others.length) points.push([tick,`at ${fmtTicks(tick)} ${others.join('; ')}`]);
    }
  });
  points.sort((a,b)=>compareFractions(a[0],b[0]));
  const shown=points.slice(0,8).map(([,note])=>note);
  if(points.length>shown.length) shown.push('…');
  return shown.join('; ');
}

// Human-readable explanation of both ensemble loops and the sample clock.
export function describeAnalysis(parts,clock) {
  const a=analyzeCycles(parts,clock);
  const cycles=a.voices.map(v=>v.cycle);
  const lines=[];
  const teacherWhy=failedResets(parts,cycles.map(c=>[BigInt(c),1n]),a.teacher.ticks);
  lines.push(`Teacher loop (score reset): ${fmtTicks(a.teacher.ticks)} ticks → machine output ${fmtTicks(a.teacher.outTicks)} ticks = ${a.teacher.samples} samples.`);
  lines.push(`Both voices must complete whole cycles so their step numbering returns to the score's start (${a.voices.map((v,i)=>`${labels[i]} ${v.cycle}`).join(', ')}); the first shared reset is ${fmtTicks(a.teacher.ticks)}. Shorter candidates fail: ${teacherWhy}.`);
  const shortWhy=failedResets(parts,a.voices.map(v=>v.effective),a.short.ticks);
  lines.push(`Short loop (event reset): ${fmtTicks(a.short.ticks)} ticks → machine output ${fmtTicks(a.short.outTicks)} ticks = ${a.short.samples} samples.`);
  const seating=parts.map((part,i)=>{
    const pos=positionAt(part,a.short.ticks);
    if(compareFractions(pos,homePosition(part))===0) return null;
    return `at the reset ${labels[i]} sits at ${fmtTicks(pos)}/${part.cycle} of its cycle (step ${stepAt(part,pos)}; started at step ${stepAt(part,homePosition(part))})`;
  }).filter(Boolean);
  lines.push(`Only each voice's hits, rests and strengths must recur in order. ${a.voices.map((v,i)=>voiceReason(i,v)).join('. ')}. The first common multiple of ${a.voices.map(v=>fmtTicks(v.effective)).join(' and ')} is ${fmtTicks(a.short.ticks)}${shortWhy?` — shorter candidates fail: ${shortWhy}`:''}.${seating.length?` Numbering differs there: ${seating.join('; ')}.`:' Both voices also happen to be back at their starting steps there.'}`);
  const [p,q]=a.perTick;
  const stretched=compareFractions(a.teacher.ticks,a.teacher.outTicks)!==0||compareFractions(a.short.ticks,a.short.outTicks)!==0;
  lines.push(`Sample clock: ${p}/${q} samples per tick at ${clock.bpm} BPM · ${clock.rate} Hz, so the tick and sample grids realign every ${q} tick${q===1n?'':'s'}. ${stretched?`The machine repeats one whole number of samples, so the outputs wait for that phase: teacher ${fmtTicks(a.teacher.ticks)} → ${fmtTicks(a.teacher.outTicks)} ticks, short ${fmtTicks(a.short.ticks)} → ${fmtTicks(a.short.outTicks)} ticks.`:'Both resets already qualify — no extra wait before truncating.'}`);
  lines.push('Both loops are taken from the same start (tick 0). Triggers land on the nearest sample of their exact accumulated time; only tails crossing the seam are spliced onto the head, never tiled per cycle.');
  return {analysis:a,lines};
}
