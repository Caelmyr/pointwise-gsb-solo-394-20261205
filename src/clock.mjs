export const ticksPerBeat=480;

export function wrapTicks(value,period) {
  return ((value%period)+period)%period;
}

export function sampleClock(rate,bpm) {
  if(![8000,16000,44100,48000].includes(rate)||!Number.isInteger(bpm)||bpm<30||bpm>240) {
    throw new Error('Choose a valid sample rate and a whole tempo from 30 to 240.');
  }
  return {rate,bpm,framesAt(num,den=1) {
    if(!Number.isSafeInteger(num)||num<0||!Number.isSafeInteger(den)||den<=0) throw new Error('Invalid rational beat position.');
    return Math.round((num*rate*60)/(den*bpm*ticksPerBeat));
  }};
}
