export function readPart(sequence,phase,span) {
  if(typeof sequence!=='string') throw new Error('Enter strengths using 0, 1 and 2.');
  const words=sequence.trim().split(/\s+/);
  if(words.length<2||words.length>12||!words.every(word=>/^[012]$/.test(word))) {
    throw new Error('A voice needs 2 to 12 space-separated strengths using 0, 1 and 2.');
  }
  if(!Number.isInteger(phase)||Math.abs(phase)>=span) throw new Error('Voice phase must be a whole tick smaller than one bar in either direction.');
  return {strengths:words.map(Number),phase};
}
