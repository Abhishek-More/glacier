import type { ReactNode } from 'react';
import { ease } from './Barrier';
import { PuppyHead } from './Vanity';

const ink = '#492d25';
const fur = '#fffefa';
const peach = '#ffd9c4';
const mint = '#bfe6cf';
const lilac = '#dbcbf8';
const grape = '#b9a4dd';
const oil = '#ffbc53';
const teal = '#a1e1ef';
const lap = 'M251 761Q201 778 226 817Q245 849 307 819Q336 795 306 783';
const flip = 'matrix(-1 0 0 1 714 0)';
const drop = 'M0 -20C-3 -14 -15 -4 -15 5A15 14 0 0 0 15 5C15 -4 3 -14 0 -20Z';
const heart = 'M0 20C-78 -24 -17 -57 0 -30C17 -57 78 -24 0 20';
const spots = [[288, 521], [322, 528], [356, 517], [390, 525], [424, 516]];
const foam = [[268, 492, 18], [310, 472, 15], [362, 478, 20], [420, 470, 15], [462, 498, 17], [296, 548, 13], [452, 552, 14]];
const strands = [200, 360, 520];
const pores = [190, 360, 530];
const trio = [0, 1, 2];
const six = [0, 1, 2, 3, 4, 5];
type Mood = 'worried' | 'happy' | 'curious' | 'surprised';
type Beat = { step: number; time: number; p: number };

function Pup({ time, mood, tilt = 0, x = 0, s = 1, shirt = fur, wet = 0, face, children }: {
  time: number; mood: Mood; tilt?: number; x?: number; s?: number; shirt?: string; wet?: number; face?: ReactNode; children?: ReactNode;
}) {
  return <g transform={`translate(${357+x} 956) scale(${s}) translate(-357 -956)`} fill={fur}>
    <ellipse cx="357" cy="956" rx="234" ry="26" fill="#f4e5d0" stroke="none"/>
    <path transform={`rotate(${Math.sin(time*10)*8} 489 894)`} d="M468 847Q523 802 551 843Q585 886 497 913"/>
    <path d="M234 721C184 780 183 898 251 922Q353 955 467 918C525 898 533 777 478 722" fill={shirt}/>
    {wet > 0 && <g fill="#93cdb2" stroke="none" opacity={wet}>
      <ellipse cx="300" cy="884" rx="32" ry="22"/><ellipse cx="412" cy="834" rx="26" ry="18"/><ellipse cx="352" cy="800" rx="22" ry="13"/>
    </g>}
    <g transform={`translate(0 ${Math.sin(time*4)*4})`}>
      <PuppyHead time={time} tilt={tilt} mood={mood}/>
      <g transform={`rotate(${tilt} 357 709)`}>{face}</g>
    </g>
    <path d="M196 837Q169 829 179 863Q193 937 227 950Q277 969 285 919Q291 881 248 854"/>
    <path d="M469 849Q532 816 539 855C546 890 499 962 461 955Q412 943 436 889"/>
    {children}
  </g>;
}

// Outlined tube arm; the open shoulder end hides inside the body.
function Arm({ x, y, to }: { x: number; y: number; to: string }) {
  const d = `M${x} ${y}${to}`;
  return <g fill="none">
    <path d={d} stroke={ink} strokeWidth="60"/>
    <path d={d} stroke={fur} strokeWidth="46"/>
    <circle cx={x} cy={y} r="31" fill={fur} stroke="none"/>
  </g>;
}

function Hug({ y }: { y: number }) {
  return <>{[-1, 1].map(side => <path key={side} transform={`translate(355 ${y}) scale(${side} 1)`} d="M137 -36Q92 -69 57 -31Q30 2 72 21Q104 37 139 15"/>)}</>;
}

function Tuft({ shine }: { shine: number }) {
  return <g>
    <path d="M258 500Q290 452 352 468Q410 448 456 492Q418 480 390 496Q356 480 322 497Q290 488 258 500Z" fill="#d09965" strokeWidth="5.5"/>
    <path d="M296 478Q318 466 340 472" fill="none" stroke="#fff3df" strokeWidth="7" opacity={shine}/>
  </g>;
}

function Bump({ x, y, k }: { x: number; y: number; k: number }) {
  return k > 0 ? <g transform={`translate(${x} ${y}) scale(${k})`} strokeWidth="4">
    <circle r="8" fill="#ffc6b3"/><circle cx="-2" cy="-2" r="2.6" fill={fur} stroke="none"/>
  </g> : null;
}

function Bumps({ show }: { show: (i: number) => number }) {
  return <>{spots.map(([x, y], i) => <Bump key={i} x={x} y={y} k={show(i)}/>)}</>;
}

function Band() {
  return <g>
    <path d="M262 486Q356 448 452 480L456 510Q356 478 260 516Z" fill="#ff9e8a" strokeWidth="5.5"/>
    <path d="M276 498Q356 468 444 494" fill="none" stroke="#fff3df" strokeWidth="5"/>
  </g>;
}

function Sweat({ time, on }: { time: number; on: number }) {
  return <>{trio.map(i => {
    const k = (time*1.2 + i/3) % 1;
    const side = i === 1 ? 1 : -1;
    return <path key={i} d={drop} fill={teal} transform={`translate(${357+side*(170+70*k)} ${500-70*Math.sin(k*Math.PI)+40*k}) rotate(${side*20}) scale(${on*.9*Math.sin(k*Math.PI)})`}/>;
  })}</>;
}

function Tin({ x, y }: { x: number; y: number }) {
  return <g transform={`translate(${x} ${y})`}>
    <path d="M-62 -18V22Q-62 42 0 42Q62 42 62 22V-18" fill={oil}/>
    <ellipse cy="-18" rx="62" ry="20" fill="#ffd98a"/>
    <path d="M-30 -22Q-6 -40 22 -20Q-4 -12 -30 -22Z" fill="#c8874a" strokeWidth="4.5"/>
    <path d="M-44 6V18" stroke="#fff3df" strokeWidth="7"/>
  </g>;
}

function Tube() {
  return <g>
    <path d="M-50 -78H50L40 56H-40Z" fill={mint}/>
    <rect x="-28" y="56" width="56" height="30" rx="9" fill="#8ab475"/>
    <circle cy="-14" r="24" fill={fur} strokeWidth="5"/>
    <path d="M-11 -14L-3 -5L12 -22" fill="none" strokeWidth="5.5"/>
  </g>;
}

// Skin cross-section with pores that plug and dome into whiteheads.
function Skin({ at, plug, dome }: { at: number[]; plug: number; dome: number }) {
  const top = 'M40 770' + at.map(x => `H${x-42}Q${x-16} 770 ${x-16} 812V870Q${x} 892 ${x+16} 870V812Q${x+16} 770 ${x+42} 770`).join('') + 'H680';
  return <g>
    <path d={`${top}V990H40Z`} fill={peach} stroke="none"/>
    <path d="M40 934Q360 908 680 934" stroke="#f3b9a0" strokeWidth="5"/>
    {plug > 0 && at.map(x => <path key={x} d={`M${x-16} ${872-58*plug}V870Q${x} 892 ${x+16} 870V${872-58*plug}Z`} fill={oil} stroke="none"/>)}
    <path d={top}/>
    {dome > 0 && at.map(x => <path key={x} d={`M${x-36} 771Q${x} ${771-56*dome} ${x+36} 771`} fill="#fff6df"/>)}
  </g>;
}

function bez(a: number, b: number, c: number, d: number, t: number) {
  const u = 1 - t;
  return u*u*u*a + 3*u*u*t*b + 3*u*t*t*c + t*t*t*d;
}

function Hairline({ step, time, p }: Beat) {
  const wave = Math.sin(time*5);
  if (step === 1) return <g>
    <Pup time={time} mood={p > .45 ? 'happy' : 'curious'} tilt={-3*wave} face={<Tuft shine={ease(p*2)}/>}>
      <Tin x={330} y={880}/>
      <path d={lap}/>
      <Arm x={465} y={800} to={`Q650 660 ${405+70*wave} 494`}/>
    </Pup>
    {[0, 1].map(i => <use key={i} href="#star" transform={`translate(${i ? 556 : 176} ${i ? 438 : 440}) scale(${.6*ease((p-.4-i*.15)*5)*(1+.12*Math.sin(time*6+i))})`}/>)}
  </g>;

  if (step === 2) return <Pup time={time} mood="surprised" tilt={4} face={<><Tuft shine={1}/><Bumps show={i => ease((p-.12-i*.1)*6)}/></>}>
    <Tin x={330} y={880}/>
    <path d={lap}/>
    <Arm x={465} y={800} to={`Q640 650 ${476+6*Math.sin(time*9)} ${552+5*Math.sin(time*18)}`}/>
    <path transform={`translate(565 452) scale(${.9+.19*Math.sin(time*8)})`} d="M0 0L16 -19M22 21L48 11" stroke="#f38a48" strokeWidth="9"/>
  </Pup>;

  if (step === 3) {
    const rub = Math.sin(time*14);
    const done = ease((p-.62)*4);
    const hx = 390 + 70*rub*(1-done) + 150*done;
    const hy = 508 + 170*done;
    return <Pup time={time} mood="worried" tilt={-2*rub*(1-done)} face={<>
      <Tuft shine={1}/>
      <Bumps show={() => 1 + .14*done*Math.sin(time*9)}/>
      {done < 1 && foam.map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r*(1-done)*(1+.1*Math.sin(time*8+i))} fill={fur} strokeWidth="5"/>)}
    </>}>
      <path d={lap}/>
      <Arm x={465} y={800} to={`Q650 660 ${hx} ${hy}`}/>
      <g transform={`translate(${hx} ${hy-6}) rotate(${14*rub*(1-done)}) scale(${1-done})`}>
        <rect x="-44" y="-34" width="88" height="66" rx="14" fill={lilac}/>
        <path d="M-26 -12H26M-26 8H16" stroke={grape} strokeWidth="5"/>
      </g>
    </Pup>;
  }

  if (step === 4) return <g>
    <Skin at={strands} plug={ease(p*1.6-.25)} dome={ease((p-.62)*4)}/>
    {strands.map((x, i) => {
      const d = `M${x+40} 352C${x+110} 430 ${x-70} 560 ${x} 690`;
      const k = (time*.45 + i*.37) % 1;
      const t = Math.min(1, k/.72);
      const s = ease(k*8)*(1-ease((k-.9)*10));
      return <g key={x}>
        <path d={d} stroke={ink} strokeWidth="34"/>
        <path d={d} stroke="#d09965" strokeWidth="21"/>
        <path d={`M${x+47} 384Q${x+50} 400 ${x+47} 414`} stroke="#f2c49a" strokeWidth="6"/>
        <path d={drop} fill={oil} transform={`translate(${bez(x+40, x+110, x-70, x, t)} ${bez(352, 430, 560, 690, t) + 100*ease((k-.72)/.28)}) scale(${s})`}/>
      </g>;
    })}
  </g>;

  if (step === 5) {
    const out = ease(p*3);
    const pick = ease((p-.15)*4);
    const wash = ease((p-.5)*4);
    const y = 846 + 5*Math.sin(time*4);
    return <g>
      <Pup time={time} mood={p > .3 ? 'happy' : 'curious'} face={<><Tuft shine={1}/><Bumps show={() => 1}/></>}>
        {out < 1 && <g opacity={1-out} transform={`translate(${-150*out} ${-30*out}) rotate(${-30*out} 330 880)`}><Tin x={330} y={880}/></g>}
        <g transform={`translate(355 ${y}) scale(${pick})`}><Tube/></g>
        <Hug y={y}/>
      </Pup>
      <g transform={`translate(572 ${410+6*Math.sin(time*3)}) rotate(-8) scale(${wash})`}>
        <path d="M-68 -40Q0 -54 68 -40Q78 0 68 40Q0 54 -68 40Q-78 0 -68 -40Z" fill="#cfe9f7"/>
        <path d="M-44 -16Q-50 0 -44 16M44 -16Q50 0 44 16" stroke="#9fc9df" strokeWidth="5"/>
        {[[-86, -28, 14], [84, -46, 11], [72, 50, 15], [-58, 54, 10]].map(([x, by, r], i) => <circle key={i} cx={x} cy={by+5*Math.sin(time*4+i)} r={r} fill={fur} strokeWidth="5"/>)}
      </g>
    </g>;
  }

  const joy = ease((p-.6)*4);
  return <g>
    <g transform="translate(150 414)">
      <rect x="-88" y="-66" width="176" height="136" rx="18" fill={fur}/>
      <path d="M-88 -30V-48Q-88 -66 -70 -66H70Q88 -66 88 -48V-30Z" fill="#ffb174"/>
      <path d="M-46 -78V-56M46 -78V-56"/>
      {six.map(i => {
        const cx = (i%3 - 1)*56;
        const cy = i < 3 ? -2 : 44;
        return <g key={i} transform={`translate(${cx} ${cy})`}>
          <rect x="-20" y="-17" width="40" height="34" rx="8" strokeWidth="4.5"/>
          <path d="M-10 0L-3 8L11 -9" transform={`scale(${ease((p-.05-i*.11)*6)})`} stroke="#8ab475" strokeWidth="6"/>
        </g>;
      })}
    </g>
    <Pup time={time} mood={joy > .5 ? 'happy' : 'curious'} tilt={3*Math.sin(time*3)} face={<><Tuft shine={1}/><Bumps show={i => 1-ease((p-.22-i*.1)*5)}/></>}>
      <path d={lap}/>
      <Arm x={465} y={800} to={`Q640 700 ${590+16*Math.sin(time*7)*joy} ${560-80*joy}`}/>
    </Pup>
    {[0, 1].map(i => <use key={i} href="#star" transform={`translate(${i ? 470 : 640} ${i ? 372 : 404}) scale(${.5*ease((joy-i*.3)*3)*(1+.12*Math.sin(time*6+i))})`}/>)}
  </g>;
}

function GymSkin({ step, time, p }: Beat) {
  if (step === 1) {
    const go = ease((p-.5)*5);
    const hx = 562 + 22*go;
    const hy = (640 - 70*Math.sin(time*6))*(1-go) + 818*go;
    return <Pup time={time} mood={go > .5 ? 'happy' : 'curious'} shirt={mint} wet={1} face={<Band/>}>
      <Sweat time={time} on={1-go}/>
      <path d={lap}/>
      {go > 0 && <g transform={`translate(${hx} ${hy+50}) scale(${go})`}>
        <path d="M10 -6V-40L20 -54H40L48 -40V-6" fill={fur} strokeWidth="5"/>
        <path d="M-24 -6Q-24 -50 0 -50Q24 -50 24 -6" fill="none" strokeWidth="6"/>
        <path d="M-48 -8H48L54 82H-54Z" fill="#f2d3a6"/>
      </g>}
      <Arm x={465} y={800} to={`Q600 ${740+60*go} ${hx} ${hy}`}/>
      {go < 1 && <g transform={`translate(${hx} ${hy}) scale(${1-go})`}>
        <rect x="-58" y="-8" width="116" height="16" rx="8" fill="#e8e0f5"/>
        {[-1, 1].map(side => <rect key={side} x={side*46-13} y="-36" width="26" height="72" rx="10" fill={grape}/>)}
      </g>}
    </Pup>;
  }

  if (step === 2) {
    const dusk = ease(p*3);
    return <g>
      <g transform={`translate(124 ${446-24*dusk}) scale(${dusk})`}><path d="M0 -50A50 50 0 1 0 40 30A46 46 0 0 1 0 -50Z" fill="#ffe39a"/></g>
      {[[232, 372], [70, 560]].map(([x, y], i) => <use key={i} href="#star" transform={`translate(${x} ${y}) scale(${.35*dusk*(1+.2*Math.sin(time*5+i*2))})`}/>)}
      <Pup time={time} mood="surprised" tilt={7*ease(p*2)} shirt={mint} wet={.7}>
        <path d={lap}/><path d={lap} transform={flip}/>
      </Pup>
      <g transform="translate(606 742)">
        <path d="M0 66V206M-40 208H40"/>
        <clipPath id="breakouts-mirror"><circle r="52"/></clipPath>
        <circle r="66" fill={lilac}/>
        <circle r="52" fill="#e6f6fa"/>
        <g clipPath="url(#breakouts-mirror)">
          <path d="M-46 70Q-52 -6 0 -20Q52 -6 46 70" fill={fur}/>
          <path d="M0 -10V60" stroke="#e8d9c8" strokeWidth="4"/>
          {[[-16, 10], [14, 2], [-4, 30], [22, 30]].map(([x, y], i) => <Bump key={i} x={x} y={y} k={ease((p-.25-i*.12)*6)}/>)}
        </g>
        <circle r="52"/>
      </g>
    </g>;
  }

  if (step === 3) {
    const shrug = Math.sin(time*5);
    const fine = ease((p-.5)*5);
    const aim = Math.sin(time*7);
    return <g>
      <Pup time={time} x={70} s={.86} mood={fine > .5 ? 'curious' : 'worried'} tilt={-6} shirt={mint} wet={.6} face={<Band/>}>
        <path d={lap} transform={flip}/>
        <Arm x={262} y={800} to={`Q170 ${800-10*aim} 128 ${790-12*aim}`}/>
      </Pup>
      <ellipse cx="118" cy="946" rx="66" ry="12" fill="#f4e5d0" stroke="none"/>
      <g transform={`translate(118 ${878-5*Math.abs(shrug)})`}>
        <path d="M-30 -44Q-34 -92 0 -92Q34 -92 30 -44" strokeWidth="26"/>
        <path d="M-30 -44Q-34 -92 0 -92Q34 -92 30 -44" stroke={lilac} strokeWidth="13"/>
        {[-1, 1].map(side => <path key={side} d={`M${side*54} -4L${side*74} ${-18-10*shrug}`}/>)}
        <circle r="58" fill={grape}/>
        <path d="M-36 -26Q-28 -42 -12 -44" stroke={lilac} strokeWidth="8"/>
        <circle cx="-18" cy="-4" r="4.5" fill={ink}/><circle cx="18" cy="-4" r="4.5" fill={ink}/>
        <path d="M-10 12Q0 21 10 12"/>
      </g>
      {[[62, 770], [184, 784]].map(([x, y], i) => <use key={i} href="#star" transform={`translate(${x} ${y}) scale(${.45*ease((fine-i*.3)*3)*(1+.1*Math.sin(time*6+i))})`}/>)}
    </g>;
  }

  if (step === 4) {
    const b = 612 + 140*ease(p*2.2);
    const sink = ease((p-.38)*3);
    const edge = `C560 ${b+18} 470 ${b-18} 360 ${b}S150 ${b+18} 40 ${b}`;
    return <g>
      <Skin at={pores} plug={ease((p-.5)*3)} dome={ease((p-.78)*5)}/>
      {pores.map((x, i) => trio.map(j => {
        const top = b + 26 + (j === 1 ? 6 : 0);
        return <g key={`${i}-${j}`} transform={`translate(${x+(j-1)*44*(1-sink)} ${top+(832-top)*sink+3*Math.sin(time*5+i+j)*(1-sink)}) scale(${1-.45*sink})`}>
          {j === 2 ? <circle r="9" fill="#b07a52"/> : <path d={drop} fill={j ? oil : teal}/>}
        </g>;
      }))}
      <path d={`M40 360H680V${b}${edge}Z`} fill={mint} stroke="none"/>
      <g fill="#93cdb2" stroke="none"><ellipse cx="180" cy="470" rx="64" ry="34"/><ellipse cx="480" cy="520" rx="74" ry="40"/><ellipse cx="330" cy="430" rx="40" ry="22"/></g>
      <path d="M40 392H680" stroke="#9fd3b8" strokeWidth="5" strokeDasharray="16 18"/>
      <path d={`M680 ${b}${edge}`}/>
    </g>;
  }

  if (step === 5) {
    const plan = ease((p-.48)*5);
    const swipe = 400 + 44*Math.sin(time*8);
    const pipe = 'M410 360V352Q410 342 420 342H680';
    return <g>
      {plan < 1 && <g opacity={1-plan}>
        <path d={pipe} strokeWidth="22"/>
        <path d={pipe} stroke="#cfe9f7" strokeWidth="9"/>
        <path d="M360 384Q410 336 460 384Z" fill="#cfe9f7"/>
        {six.map(i => {
          const k = (time*1.6 + i*.17) % 1;
          return <path key={i} d={drop} fill={teal} transform={`translate(${360+20*i} ${398+110*k}) scale(${.6*ease(k*6)*(1-ease((k-.75)*5))})`}/>;
        })}
      </g>}
      <g transform={`translate(112 878) scale(${plan})`}>
        <rect x="-62" y="-36" width="124" height="72" rx="14" fill={lilac}/>
        <path d="M-20 -36Q0 -14 20 -36"/>
        <path d="M-62 4H62" stroke={grape} strokeWidth="5"/>
      </g>
      <g transform={`translate(642 940) scale(${plan})`}>
        <rect x="-36" y="-30" width="72" height="56" rx="14" fill={lilac}/>
        <ellipse cy="-30" rx="36" ry="10" fill={fur}/>
      </g>
      <Pup time={time} x={60} s={.86} mood="happy" shirt={plan > .5 ? lilac : mint} wet={1-plan} face={plan < 1 && <g opacity={1-plan}>
        {[[280, 474, 16], [440, 470, 13], [364, 460, 11]].map(([x, y, r], i) => <circle key={i} cx={x} cy={y+3*Math.sin(time*5+i)} r={r} strokeWidth="5"/>)}
      </g>}>
        <path d={lap}/>
        {plan > 0 ? <>
          <Arm x={465} y={800} to={`Q520 900 ${swipe} 846`}/>
          <g transform={`translate(${swipe} 846) scale(${plan})`}><circle r="26" fill={fur}/><circle r="13" stroke={grape} strokeWidth="4.5"/></g>
        </> : <path d={lap} transform={flip}/>}
      </Pup>
    </g>;
  }

  const y = 838 + 6*Math.sin(time*4);
  return <g>
    <Pup time={time} mood="happy" tilt={3*Math.sin(time*3)} shirt={lilac}>
      <g transform={`translate(355 ${y}) rotate(${4*Math.sin(time*3)})`}>
        <rect x="-12" y="-90" width="24" height="18" rx="5" fill="#ffb174"/>
        <path d="M-46 -38L-30 -74H30L46 -38Z" fill={teal}/>
        <rect x="-46" y="-38" width="92" height="112" rx="8" fill={fur}/>
        <path d={drop} transform="translate(0 20) scale(1.1)" fill={teal}/>
      </g>
      <Hug y={y}/>
    </Pup>
    {[-1, 1].map(side => <g key={side} transform={`translate(${360+222*side} ${410+12*Math.sin(time*5+side)}) rotate(${side*15}) scale(${ease(p*4+side*.5-.5)})`}>
      <path d={heart} fill="#ffad92" strokeWidth="5"/>
    </g>)}
  </g>;
}

export function Breakouts({ camera, step, time, p }: { camera: string; step: number; time: number; p: number }) {
  return <g fill="none" stroke={ink} strokeWidth="6.8" strokeLinecap="round" strokeLinejoin="round">
    {camera === 'hairline' ? <Hairline step={step} time={time} p={p}/> : camera === 'gym-skin' ? <GymSkin step={step} time={time} p={p}/> : null}
  </g>;
}
