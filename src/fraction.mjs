// Exact rational arithmetic on BigInt pairs, used so loop lengths and sample
// positions never accumulate rounding error.

export function gcd(a,b) {
  a=a<0n?-a:a; b=b<0n?-b:b;
  while(b) [a,b]=[b,a%b];
  return a;
}

export function lcm(a,b) {
  return a/gcd(a,b)*b;
}

export function reduce(num,den=1n) {
  if(den<=0n) throw new Error('Fraction denominator must be positive.');
  const g=gcd(num,den)||1n;
  return [num/g,den/g];
}

export function addFractions([an,ad],[bn,bd]) {
  return reduce(an*bd+bn*ad,ad*bd);
}

export function compareFractions([an,ad],[bn,bd]) {
  const d=an*bd-bn*ad;
  return d<0n?-1:d>0n?1:0;
}

// Least positive T that is an integer multiple of both positive fractions.
export function lcmFractions([an,ad],[bn,bd]) {
  return reduce(lcm(an*bd,bn*ad),ad*bd);
}

// Remainder of t modulo a positive period p, as a fraction in [0,p).
export function modFraction([tn,td],[pn,pd]) {
  return reduce((tn*pd)%(pn*td),td*pd);
}

// Round n/d to the nearest integer, halves rounded up. n must be >= 0.
export function roundFraction(num,den) {
  return (2n*num+den)/(2n*den);
}
