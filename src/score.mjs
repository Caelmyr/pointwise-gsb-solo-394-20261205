import {sampleClock,ticksPerBeat} from './clock.mjs';
import {readPart} from './part.mjs';
import {combineEvents} from './events.mjs';
import {renderClicks} from './click.mjs';
import {analyzeCycles,loopEvents,renderLoop} from './cycles.mjs';

export const key='meter-strip/score-v1';
export const maxCycle=3840;
export const maxSamples=1200000;
export const example={
  mode:'cycles',beats:4,bpm:120,rate:8000,
  sequenceA:'2 0 1 2 0 1',phaseA:-47,cycleA:600,
  sequenceB:'2 0 1 1',phaseB:-17,cycleB:900,
};

export function scoreOf(input) {
  const {mode='bar',beats,bpm,rate,sequenceA,phaseA,cycleA,sequenceB,phaseB,cycleB}=input??{};
  if(mode!=='bar'&&mode!=='cycles') throw new Error('Choose shared-bar or independent-cycle mode.');
  if(!Number.isInteger(beats)||beats<1||beats>8) throw new Error('A bar must contain 1 to 8 whole beats.');
  const clock=sampleClock(rate,bpm);
  const span=beats*ticksPerBeat;
  for(const [cycle,name] of [[cycleA,'A'],[cycleB,'B']]) {
    if(!Number.isInteger(cycle)||cycle<1||cycle>maxCycle) {
      throw new Error(`Voice ${name} needs a whole cycle length from 1 to ${maxCycle} ticks.`);
    }
  }
  const parts=mode==='bar'
    ?[readPart(sequenceA,phaseA,span),readPart(sequenceB,phaseB,span)]
    :[{...readPart(sequenceA,phaseA,cycleA),cycle:cycleA},{...readPart(sequenceB,phaseB,cycleB),cycle:cycleB}];
  return {settings:{mode,beats,bpm,rate,sequenceA,phaseA,cycleA,sequenceB,phaseB,cycleB},span,parts,clock};
}

export function renderScore(input) {
  const {settings,span,parts,clock}=scoreOf(input);
  if(settings.mode==='bar') {
    const events=combineEvents(parts,span,clock);
    const length=clock.framesAt(span);
    return {mode:'bar',settings,span,events,length,...renderClicks(settings.rate,length,events)};
  }
  const analysis=analyzeCycles(parts,clock);
  const loops={};
  for(const kind of ['teacher','short']) {
    const info=analysis[kind];
    const length=Number(info.samples);
    if(length>maxSamples) {
      throw new Error(`The ${kind} loop needs ${length} samples, over the ${maxSamples}-sample limit. Shorten a cycle.`);
    }
    const events=loopEvents(parts,info.outTicks,analysis.perTick);
    loops[kind]={ticks:info.ticks,outTicks:info.outTicks,events,length,...renderLoop(settings.rate,length,events)};
  }
  return {mode:'cycles',settings,parts,analysis,loops};
}

export function encodeScore(input) {
  return JSON.stringify({version:2,settings:scoreOf(input).settings});
}

export function decodeScore(text) {
  if(text===null) return {...example};
  const saved=JSON.parse(text);
  if(saved?.version===1) return scoreOf({...example,...saved.settings,mode:'bar'}).settings;
  if(saved?.version!==2) throw new Error('This saved score uses a different version.');
  return scoreOf(saved.settings).settings;
}
