import {sampleClock,ticksPerBeat} from './clock.mjs';
import {readPart} from './part.mjs';
import {combineEvents} from './events.mjs';
import {renderClicks} from './click.mjs';

export const key='meter-strip/score-v1';
export const example={beats:4,bpm:123,rate:8000,sequenceA:'2 1 1',phaseA:639,sequenceB:'2 0 1 1 0',phaseB:0};

export function scoreOf(input) {
  const {beats,bpm,rate,sequenceA,phaseA,sequenceB,phaseB}=input??{};
  if(!Number.isInteger(beats)||beats<1||beats>8) throw new Error('A bar must contain 1 to 8 whole beats.');
  const clock=sampleClock(rate,bpm);
  const span=beats*ticksPerBeat;
  const parts=[readPart(sequenceA,phaseA,span),readPart(sequenceB,phaseB,span)];
  return {settings:{beats,bpm,rate,sequenceA,phaseA,sequenceB,phaseB},span,parts,clock};
}

export function renderScore(input) {
  const {settings,span,parts,clock}=scoreOf(input);
  const events=combineEvents(parts,span,clock);
  return {settings,span,events,length:clock.framesAt(span),...renderClicks(settings.rate,clock.framesAt(span),events)};
}

export function encodeScore(input) {
  return JSON.stringify({version:1,settings:scoreOf(input).settings});
}

export function decodeScore(text) {
  if(text===null) return {...example};
  const saved=JSON.parse(text);
  if(saved?.version!==1) throw new Error('This saved score uses a different version.');
  return scoreOf(saved.settings).settings;
}
