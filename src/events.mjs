import {wrapTicks} from './clock.mjs';

export function partEvents(part,span,voice,clock) {
  const count=part.strengths.length;
  const limit=clock.framesAt(span);
  const events=[];
  for(const [i,strength] of part.strengths.entries()) {
    if(strength===0) continue;
    const numerator=wrapTicks(i*span+part.phase*count,span*count);
    const frame=Math.min(limit-1,clock.framesAt(numerator,count));
    events.push({voice,step:i+1,numerator,denominator:count,frame,strength});
  }
  return events.sort((a,b)=>a.numerator-b.numerator);
}

export function combineEvents(parts,span,clock) {
  return parts.flatMap((part,voice)=>partEvents(part,span,voice,clock)).sort((a,b)=>
    a.numerator*b.denominator-b.numerator*a.denominator||a.voice-b.voice);
}
