import type { ReactNode } from 'react';
import { ease } from './Barrier';
import { PuppyHead } from './Vanity';

const ink = '#492d25';
const fur = '#fffefa';
const orange = '#ffa563';
const navy = '#56679f';
const sky = '#c9e4f5';
const spot = '#ff8f8a';
const red = '#ff6f61';
const sand = '#ffd27a';
const grit = '#b07a4a';
const peach = '#ffcab4';
const flesh = '#ffe3cf';
const keratin = '#ffc94d';
const lav = '#d2bdf5';
const mint = '#b8dea0';
const pale = '#eadaca';
const arm = 'M251 761Q201 778 226 817Q245 849 307 819Q336 795 306 783';
const lift = 'M497 819Q553 760 523 704Q496 660 460 683Q431 701 459 737L449 765';
const heart = 'M0 20C-78 -24 -17 -57 0 -30C17 -57 78 -24 0 20';
const splat = 'M-30 -10Q-20 -40 6 -30Q36 -38 34 -6Q48 20 16 30Q-10 44 -26 24Q-46 10 -30 -10Z';
const grains = [[-34, -30], [-8, -38], [22, -30], [38, -6], [-38, 30], [36, 40], [-20, 50], [12, 52]];
const back = [[284, 760], [424, 742], [330, 832], [452, 842], [388, 800]];

type Mood = 'worried' | 'happy' | 'curious' | 'surprised';
type Beat = { time: number; p: number };

// Places the native 720x1280 puppy (centre 357,643) at x,y with scale s.
const at = (x: number, y: number, s: number) => `translate(${x} ${y}) scale(${s}) translate(-357 -643)`;
const polar = (r: number, deg: number) => `${r*Math.sin(deg*Math.PI/180)} ${-r*Math.cos(deg*Math.PI/180)}`;
const wedge = (r: number, a0: number, a1: number) => `M0 0L${polar(r, a0)}A${r} ${r} 0 ${a1-a0 > 180 ? 1 : 0} 1 ${polar(r, a1)}Z`;

function Pup({ time, mood, tilt = 0, arms = true, children }: {
  time: number; mood: Mood; tilt?: number; arms?: boolean; children?: ReactNode;
}) {
  return <g fill={fur}>
    <ellipse cx="357" cy="956" rx="234" ry="26" fill="#f4e5d0" stroke="none"/>
    <path transform={`rotate(${Math.sin(time*10)*(mood === 'happy' ? 24 : 8)} 489 894)`} d="M468 847Q523 802 551 843Q585 886 497 913"/>
    <path d="M234 721C184 780 183 898 251 922Q353 955 467 918C525 898 533 777 478 722"/>
    <g transform={`translate(0 ${Math.sin(time*4)*4})`}><PuppyHead time={time} tilt={tilt} mood={mood}/></g>
    <path d="M196 837Q169 829 179 863Q193 937 227 950Q277 969 285 919Q291 881 248 854"/>
    <path d="M469 849Q532 816 539 855C546 890 499 962 461 955Q412 943 436 889"/>
    {arms && [1, -1].map(side => <path key={side} transform={`translate(${side < 0 ? 714 : 0} 0) scale(${side} 1)`} d={arm}/>)}
    {children}
  </g>;
}

function Foam({ time, x, y, s = 1, o = 1 }: { time: number; x: number; y: number; s?: number; o?: number }) {
  return <g opacity={o} fill={fur} strokeWidth="4.5" transform={`translate(${x} ${y}) scale(${s})`}>
    {[[-24, 6, 18], [0, -8, 22], [24, 6, 17], [4, 16, 14]].map(([cx, cy, r], i) => <circle key={i} cx={cx} cy={cy} r={r+2*Math.sin(time*5+i*2)}/>)}
  </g>;
}

function Bubble({ r = 18 }: { r?: number }) {
  return <g strokeWidth="4.5"><circle r={r} fill={fur}/><path d={`M${-r*.5} ${-r*.2}Q${-r*.4} ${-r*.55} 0 ${-r*.55}`} stroke={sky} strokeWidth="4"/></g>;
}

function Shower({ time, x, flow }: { time: number; x: number; flow: number }) {
  const pipe = `M668 352H${x+30}Q${x} 352 ${x} 382`;
  return <g>
    {[0, 1, 2, 3, 4].map(i => <path key={i} d={`M${x-48+24*i} 432L${x-90+45*i} 900`} stroke="#7fd0e0" strokeWidth="6" strokeDasharray="20 34" strokeDashoffset={-time*170-i*17} opacity={flow}/>)}
    <path d={pipe} strokeWidth="24"/><path d={pipe} stroke={sky} strokeWidth="11"/>
    <path d={`M${x-62} 424Q${x-52} 380 ${x} 378Q${x+52} 380 ${x+62} 424Z`} fill={sky}/>
  </g>;
}

function Pump({ tint, press = 0, children }: { tint: string; press?: number; children?: ReactNode }) {
  return <g>
    <g transform={`translate(0 ${12*press})`}>
      <path d="M0 -92V-122H34" strokeWidth="10" fill="none"/>
      <rect x="-16" y="-130" width="32" height="16" rx="6" fill={fur}/>
    </g>
    <rect x="-22" y="-104" width="44" height="18" rx="6" fill={fur}/>
    <rect x="-48" y="-90" width="96" height="150" rx="28" fill={tint}/>
    <rect x="-30" y="-52" width="60" height="62" rx="10" fill={fur}/>
    {children ?? <path d="M-16 -32H16M-16 -12H8" strokeWidth="5"/>}
  </g>;
}

// A five minute dial: one turn is five minutes, so two minutes sits at 144 degrees.
function Timer({ hand, zone = 0, ring = 0 }: { hand: number; zone?: number; ring?: number }) {
  return <g>
    <rect x="-15" y="-76" width="30" height="18" rx="6" fill={mint}/>
    <circle r="60" fill={fur}/>
    {zone > 0 && <path d={wedge(48, 144, 359.9)} fill={mint} stroke="none" opacity={zone}/>}
    {[0, 72, 144, 216, 288].map(a => <path key={a} d={`M${polar(54, a)}L${polar(46, a)}`} strokeWidth="5"/>)}
    <path d={`M0 0L${polar(36, hand)}`}/>
    <circle r="5" fill={ink} stroke="none"/>
    {ring > 0 && [-60, -35, 35, 60].map(a => <path key={a} d={`M${polar(78, a)}L${polar(94, a)}`} opacity={ring} stroke="#f38a48" strokeWidth="7"/>)}
  </g>;
}

function Towel({ tint, trim, children }: { tint: string; trim: string; children?: ReactNode }) {
  return <g>
    <path d="M-62 0H62V168Q62 186 44 186H-44Q-62 186 -62 168Z" fill={tint}/>
    <path d="M-56 150H56" stroke={trim} strokeWidth="10"/>
    <path d="M-62 0H62V34Q0 48 -62 34Z" fill={tint}/>
    {children}
  </g>;
}

function Rail({ x0, x1 }: { x0: number; x1: number }) {
  return <g>
    <path d={`M${x0} 420H${x1}`} strokeWidth="14"/>
    {[x0, x1].map(x => <circle key={x} cx={x} cy="420" r="11" fill={pale}/>)}
  </g>;
}

function Jar({ shades = 0 }: { shades?: number }) {
  return <g>
    <path d="M-50 -48H50V38Q50 62 26 62H-26Q-50 62 -50 38Z" fill={sand}/>
    <g fill={grit} stroke="none">{grains.map(([x, y], i) => <circle key={i} cx={x} cy={y} r="4.5"/>)}</g>
    <rect x="-58" y="-76" width="116" height="32" rx="10" fill={lav}/>
    <g fill={ink} stroke="none"><circle cx="-17" cy="6" r="5"/><circle cx="17" cy="6" r="5"/></g>
    {shades > 0 ? <g opacity={shades}>
      <path d="M-38 -2H38" strokeWidth="5"/>
      <path d="M-34 -2Q-34 18 -18 18Q-4 18 -4 -2ZM4 -2Q4 18 18 18Q34 18 34 -2Z" fill={ink} strokeWidth="4"/>
    </g> : <path d="M-30 -14L-8 -4M30 -14L8 -4" strokeWidth="5"/>}
    <path d={shades > .5 ? 'M-10 26Q0 36 10 26' : 'M-10 30Q0 22 10 30'} strokeWidth="5"/>
  </g>;
}

function Pad() {
  return <g>
    <rect x="-64" y="-34" width="128" height="68" rx="26" fill={sand}/>
    <g fill={grit} stroke="none">{[[-40, -12], [-18, 10], [4, -14], [26, 8], [44, -10], [-46, 14], [14, 20]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r="5"/>)}</g>
  </g>;
}

// Magnifier close-up: everything inside is clipped to the glass.
function Lens({ id, x, y, r, children }: { id: string; x: number; y: number; r: number; children: ReactNode }) {
  const handle = `M${x+r*.72} ${y+r*.72}l70 70`;
  return <g>
    <clipPath id={id}><circle cx={x} cy={y} r={r}/></clipPath>
    <path d={handle} strokeWidth="32"/><path d={handle} stroke={lav} strokeWidth="18"/>
    <circle cx={x} cy={y} r={r} fill="#fff3e3"/>
    <g clipPath={`url(#${id})`}>{children}</g>
    <circle cx={x} cy={y} r={r} strokeWidth="24"/><circle cx={x} cy={y} r={r} stroke="#ffb47d" strokeWidth="11"/>
  </g>;
}

// Upper arm skin in cross section, surface at y 0. Keratin stacks in each follicle, then domes above it.
function Skin({ xs, stack = 1, plug = 1, sore = 0, coat = 0, deep = 260 }: {
  xs: number[]; stack?: number; plug?: number; sore?: number; coat?: number; deep?: number;
}) {
  const h = 64*plug;
  const cap = `M-48 4Q-46 ${-h} 0 ${-h}Q46 ${-h} 48 4`;
  return <g>
    <rect x="-320" y="0" width="640" height={deep} fill={flesh} stroke="none"/>
    <rect x="-320" y="0" width="640" height="54" fill={peach} stroke="none"/>
    {sore > 0 && <rect x="-320" y="0" width="640" height="54" fill={red} opacity={.5*sore} stroke="none"/>}
    <path d="M-320 54H320" stroke="#ffb59a" strokeWidth="4" strokeDasharray="10 14"/>
    <path d="M-320 0H320"/>
    {xs.map((x, i) => <g key={i} transform={`translate(${x} 0)`}>
      <path d="M-30 -2Q-30 130 -16 186Q0 212 16 186Q30 130 30 -2" fill="#ffd9c6"/>
      <ellipse cy="200" rx="26" ry="16" fill="#ffb59a"/>
      <path d="M0 192Q-8 150 2 124Q10 106 -4 98" strokeWidth="5"/>
      {[0, 1, 2, 3].map(k => {
        const f = ease(stack*4.4-k-i*.15);
        return f > 0 && <rect key={k} x="-22" y={84-26*k-140*(1-f)} width="44" height="22" rx="10" fill={keratin} strokeWidth="4.5" opacity={f}/>;
      })}
      {h > 1 && <path d={`${cap}Z`} fill={keratin}/>}
      {h > 30 && <>
        <g fill={ink} stroke="none"><circle cx="-12" cy={-h*.5} r="4"/><circle cx="12" cy={-h*.5} r="4"/></g>
        <path d={`M-8 ${-h*.5+14}H8`} strokeWidth="4"/>
      </>}
      {coat > 0 && <path d={cap} stroke={fur} strokeWidth="12" opacity={.85*coat}/>}
      {sore > .1 && <path d="M-80 -24l10 -12l8 12l10 -12M52 -30l10 -12l8 12l10 -12" stroke={red} strokeWidth="4.5" opacity={sore}/>}
    </g>)}
    {coat > 0 && <rect x="-320" y="-8" width="640" height="14" rx="7" fill={fur} stroke="none" opacity={.8*coat}/>}
  </g>;
}

// back-wash 1: lather, rinse in a blink, grab the navy towel.
function Rinse({ time, p }: Beat) {
  const lather = ease(p*4);
  const flow = ease((p-.3)*6)*(1-ease((p-.66)*5));
  const rinse = ease((p-.36)*5);
  const grab = ease((p-.66)*3.5);
  return <g>
    <Shower time={time} x={360} flow={flow}/>
    <g transform="translate(118 460) scale(.75)"><Timer hand={30*ease((p-.3)*3)}/></g>
    <g transform={at(360, 720, .8)}>
      <Pup time={time} mood={rinse > .5 ? 'happy' : 'curious'} tilt={-5*lather*(1-rinse)} arms={false}>
        <path d={arm}/>
        {[[214, 772], [500, 776], [250, 864], [462, 866]].map(([x, y], i) => <Foam key={i} time={time} x={x} y={y+170*rinse} s={lather*(i > 1 ? .7 : .95)} o={1-rinse}/>)}
        <g transform={`translate(0 ${-18*Math.abs(Math.sin(time*6))*(1-rinse)})`}>
          <g transform="translate(486 650) rotate(-24) scale(.55)"><Pump tint={orange}/></g>
          <path d={lift}/>
        </g>
      </Pup>
    </g>
    <Rail x0={556} x1={664}/>
    <g transform={`translate(${610-180*grab} ${424+240*grab}) rotate(${-40*grab+3*Math.sin(time*2)})`}><Towel tint={navy} trim="#8fa0d6"/></g>
  </g>;
}

// back-wash 2: from behind, the spots stay while the calendar flips.
function Stuck({ time, p }: Beat) {
  const sway = 3*Math.sin(time*2.4);
  const droop = 48-34*ease(p*2);
  const page = (p*4)%1;
  return <g>
    <ellipse cx="360" cy="958" rx="220" ry="24" fill="#f4e5d0" stroke="none"/>
    <g transform={`rotate(${sway} 360 940)`} fill={fur}>
      <path transform={`rotate(${8*Math.sin(time*5)} 360 900)`} d="M346 900Q330 958 362 972Q392 962 374 900" fill="#d09965"/>
      <path d="M232 656Q360 612 488 656Q556 700 548 900Q360 960 172 900Q164 700 232 656Z"/>
      <path d="M360 676Q350 780 360 890M262 700Q292 748 334 726M458 700Q428 748 386 726" stroke={pale}/>
      {back.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={12+3*Math.sin(time*4+i)} fill={spot} strokeWidth="4.5"/>)}
      <g transform={`rotate(${-2*sway} 360 640)`}>
        <circle cx="360" cy="530" r="126"/>
        <path d="M336 420Q350 396 362 418Q376 394 390 418" strokeWidth="6"/>
        {[-1, 1].map(s => <ellipse key={s} transform={`rotate(${-s*droop} ${360+s*116} 500)`} cx={360+s*116} cy="560" rx="40" ry="76" fill="#d09965"/>)}
      </g>
    </g>
    <g transform="translate(592 430)">
      <rect x="-62" y="-56" width="124" height="120" rx="14" fill={fur}/>
      <rect x="-62" y="-56" width="124" height="34" rx="12" fill={spot}/>
      <circle cy="22" r="16" fill={spot} strokeWidth="4.5"/>
      <g transform={`translate(0 -22) scale(1 ${Math.cos(Math.PI*page)})`}>
        <rect x="-58" y="0" width="116" height="84" rx="10" fill={fur}/>
        <circle cy="44" r="16" fill={spot} strokeWidth="4.5"/>
      </g>
      <path d="M-30 -68V-44M30 -68V-44" strokeWidth="8"/>
    </g>
  </g>;
}

// back-wash 3: magnified pore. Rinsed bubbles never arrive; lingering ones reach the bacteria.
const germs = [[344, 600], [378, 664], [350, 726]];
function Pore({ time, p }: Beat) {
  const sweep = ease((p-.14)*4);
  const gone = ease((p-.22)*6);
  const fight = ease((p-.62)*3);
  const fade = 1-ease((p-.9)*8);
  return <g>
    <Lens id="bc-pore" x={360} y={650} r={250}>
      <rect x="100" y="480" width="520" height="430" fill={flesh} stroke="none"/>
      <rect x="100" y="480" width="520" height="56" fill={peach} stroke="none"/>
      <path d="M100 480H318M402 480H620"/>
      <path d="M318 478Q318 660 338 772Q360 808 382 772Q402 660 402 478" fill="#ffd9c6"/>
      <ellipse cx="360" cy="800" rx="30" ry="18" fill="#ffb59a"/>
      <path d="M360 790Q350 640 368 520Q374 470 360 430" strokeWidth="5"/>
      {germs.map(([x, y], i) => {
        const s = 1-.9*ease(fight*1.4-i*.2);
        return <g key={i} opacity={s} transform={`translate(${x+5*Math.sin(time*7+i*2)} ${y}) rotate(${10*Math.sin(time*4+i)}) scale(${s})`}>
          <path d="M20 0Q34 -8 40 4" strokeWidth="4"/>
          <ellipse rx="22" ry="15" fill="#b9d98a" strokeWidth="5"/>
          <g fill={ink} stroke="none"><circle cx="-8" cy="-2" r="3"/><circle cx="6" cy="-2" r="3"/></g>
          <path d="M-12 -10L-4 -6M10 -10L2 -6" strokeWidth="3.5"/>
        </g>;
      })}
      {[0, 1, 2].map(i => {
        const land = ease((p-.02-i*.04)*7);
        return <g key={i} opacity={1-gone} transform={`translate(${250+100*i+320*gone} ${400+56*land})`}><Bubble/></g>;
      })}
      {sweep > 0 && sweep < 1 && <g opacity={Math.sin(Math.PI*sweep)} transform={`translate(${80+600*sweep} 452)`}>
        <path d="M-150 0Q-110 -30 -70 0Q-30 30 10 0" stroke="#7fd0e0" strokeWidth="18"/>
        <use href="#water" transform="translate(-30 -10) scale(.45)"/>
      </g>}
      {[0, 1, 2].map(i => {
        const t = ease((p-.38-i*.06)*3);
        const k = Math.min(1, t*2), m = Math.max(0, t*2-1);
        const [tx, ty] = germs[i];
        return t > 0 && <g key={i} opacity={fade} transform={`translate(${250+100*i+(360-250-100*i)*k+(tx+18-360)*m} ${400+90*k+(ty-30-490)*m}) scale(${1-.35*m})`}><Bubble/></g>;
      })}
      {fight > .3 && germs.map(([x, y], i) => <use key={i} href="#star" transform={`translate(${x+40} ${y-24}) scale(${.45*fight*(.8+.2*Math.sin(time*6+i))})`}/>)}
    </Lens>
    <g transform="translate(608 432) scale(.6)"><Timer hand={300*ease((p-.4)*2)} zone={ease((p-.4)*4)} ring={fight}/></g>
    <g transform={at(116, 904, .24)}><Pup time={time} mood={fight > .5 ? 'happy' : 'curious'}/></g>
  </g>;
}

// back-wash 4: foamy wait while the hand sweeps into the two to five minute zone.
function Wait({ time, p }: Beat) {
  const hand = 300*ease((p-.06)*1.35);
  const zone = ease((hand-144)/30);
  const check = ease((p-.42)*3);
  const rinse = ease((p-.86)*7);
  return <g>
    <g transform="translate(500 500) scale(1.5)"><Timer hand={hand} zone={ease(p*4)} ring={zone*(.6+.4*Math.sin(time*9))}/></g>
    <g transform={at(250, 720, .72)}>
      <Pup time={time} mood={zone > .5 ? 'happy' : 'curious'} tilt={4*Math.sin(time*1.6)}>
        {[[214, 772], [500, 776], [250, 864], [462, 866]].map(([x, y], i) => <Foam key={i} time={time} x={x} y={y+180*rinse} s={i > 1 ? .7 : .95} o={1-rinse}/>)}
      </Pup>
    </g>
    <g transform="translate(590 860) scale(.85)">
      <Pump tint={orange}>
        <path d="M-16 -32H16" strokeWidth="5"/>
        <path d="M-14 -16L-2 -4L18 -34" stroke="#5aa86b" strokeWidth="8" pathLength="1" strokeDasharray={`${check} 1`}/>
      </Pump>
    </g>
  </g>;
}

// back-wash 5: foam bleaches the navy towel; the white towel shrugs it off.
function Towels({ time, p }: Beat) {
  const fly = ease((p-.06)*3.2);
  const bleach = ease((p-.36)*3);
  const fly2 = ease((p-.56)*4);
  const shine = ease((p-.8)*5);
  const toss = (t: number, x: number) => `translate(${300+(x-300)*t} ${800-260*t-180*Math.sin(Math.PI*t)})`;
  return <g>
    <Rail x0={120} x1={600}/>
    <g transform={`translate(240 424) rotate(${2*Math.sin(time*2)+6*bleach*Math.sin(time*14)*(1-shine)})`}>
      <Towel tint={navy} trim="#8fa0d6">
        <path transform={`translate(10 134) scale(${.8*bleach})`} d={splat} fill="#efe2c4" stroke="none"/>
        <g fill={fur} stroke="none"><circle cx="-20" cy="66" r="6"/><circle cx="20" cy="66" r="6"/></g>
        {bleach > .4 ? <ellipse cy="88" rx="9" ry="11" stroke={fur} strokeWidth="4.5"/> : <path d="M-10 84Q0 94 10 84" stroke={fur} strokeWidth="4.5"/>}
      </Towel>
    </g>
    <g transform={`translate(480 424) rotate(${2*Math.sin(time*2+1)})`}>
      <Towel tint={fur} trim={sky}>
        <g fill={ink} stroke="none"><circle cx="-20" cy="72" r="6"/><circle cx="20" cy="72" r="6"/></g>
        <path d="M-12 90Q0 104 12 90" strokeWidth="4.5"/>
      </Towel>
    </g>
    {fly < 1 && fly > 0 && <g transform={toss(fly, 240)}><Foam time={time} x={0} y={0} s={.8}/></g>}
    {fly2 > 0 && <g transform={toss(fly2, 480)} opacity={1-ease((p-.78)*6)}><Foam time={time} x={0} y={0} s={.8}/></g>}
    {shine > 0 && [[402, 470], [560, 560], [470, 650]].map(([x, y], i) => <use key={i} href="#star" transform={`translate(${x} ${y}) scale(${.55*shine*(.8+.2*Math.sin(time*6+i))})`}/>)}
    <g transform={at(330, 850, .42)}><Pup time={time} mood={shine > .3 ? 'happy' : bleach > .3 ? 'surprised' : 'curious'}/></g>
  </g>;
}

// back-wash 6: Apricot in the white towel, navy towel off duty.
function DayOff({ time, p }: Beat) {
  const glow = ease(p*3);
  const love = ease((p-.5)*3);
  return <g>
    <g transform={at(300, 720, .8)}>
      <Pup time={time} mood="happy" arms={false}>
        <path d="M196 768Q357 736 518 768L536 930Q357 968 178 930Z" fill={fur}/>
        <path d="M186 900Q357 936 528 900" stroke={sky} strokeWidth="10"/>
        {[1, -1].map(side => <path key={side} transform={`translate(${side < 0 ? 714 : 0} 0) scale(${side} 1) translate(42 -14)`} d={arm}/>)}
      </Pup>
    </g>
    {[[126, 620], [474, 600], [140, 850], [470, 860]].map(([x, y], i) => <use key={i} href="#star" transform={`translate(${x} ${y+6*Math.sin(time*4+i)}) scale(${glow*(.5+.15*Math.sin(time*6+i*2))})`}/>)}
    <Rail x0={540} x1={650}/>
    <g transform={`translate(595 424) rotate(${2*Math.sin(time*1.4)})`}>
      <Towel tint={navy} trim="#8fa0d6">
        <path d="M-30 74Q-20 82 -10 74M10 74Q20 82 30 74" stroke={fur} strokeWidth="4.5"/>
        <path d="M-8 98Q0 104 8 98" stroke={fur} strokeWidth="4.5"/>
      </Towel>
    </g>
    {[0, 1, 2].map(i => {
      const f = (time*.4+i/3)%1;
      return <path key={i} transform={`translate(${612+40*f} ${470-110*f}) scale(${.6+.6*f})`} opacity={Math.sin(Math.PI*f)} d="M-9 -9H9L-9 9H9" strokeWidth="5"/>;
    })}
    {love > 0 && [[300, 470], [380, 420]].map(([x, y], i) => <path key={i} d={heart} fill="#ffad92" strokeWidth="5" transform={`translate(${x} ${y-30*love+8*Math.sin(time*4+i)}) scale(${love*(i ? .6 : .85)})`}/>)}
  </g>;
}

// Bumps along Apricot's raised arm, in native puppy coordinates.
const bumps = [[516, 790], [530, 758], [520, 734], [540, 784], [506, 808]];
const Bumps = ({ s = 1, o = 1 }: { s?: number; o?: number }) => <g opacity={o}>
  {bumps.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={6*s} fill={flesh} strokeWidth="3.5"/>)}
</g>;

// arm-bumps 1: rough bumps pop up, the gritty jar arrives, Apricot grabs it.
function Feel({ time, p }: Beat) {
  const pop = ease((p-.08)*4);
  const jar = ease((p-.4)*3);
  const grab = ease((p-.72)*4);
  return <g>
    <g transform={at(300, 720, .86)}>
      <Pup time={time} mood={grab > .5 ? 'happy' : jar > .4 ? 'surprised' : 'curious'} tilt={8*pop*(1-grab)} arms={false}>
        <path d={arm}/>
        <path d={lift}/>
        <Bumps s={pop}/>
        <path d="M566 740l8 -8l6 8l8 -8M560 800l8 -8l6 8l8 -8" fill="none" strokeWidth="4.5" opacity={pop*(.6+.4*Math.sin(time*8))}/>
      </Pup>
    </g>
    <g transform={`translate(${760-200*jar-90*grab} ${560+90*grab+6*Math.sin(time*5)}) rotate(${-10*grab})`}><Jar/></g>
    {jar > 0 && [[600, 450], [660, 600]].map(([x, y], i) => <use key={i} href="#star" transform={`translate(${x} ${y}) scale(${.55*jar*(1-grab)*(.8+.2*Math.sin(time*7+i))})`}/>)}
  </g>;
}

// arm-bumps 2: the gritty pad scrubs, the bumps swell red.
function Rub({ time, p }: Beat) {
  const rub = ease(p*6)*(1-ease((p-.9)*8));
  const raw = ease((p-.12)*1.6);
  const x = 320+180*Math.sin(time*9)*rub;
  return <g>
    <path d="M40 568Q300 530 540 566V762Q300 790 40 772" fill={fur}/>
    <ellipse cx="590" cy="664" rx="88" ry="104" fill={fur}/>
    <path d="M640 600Q664 620 656 646M652 676Q670 696 650 720" strokeWidth="5"/>
    <path d="M90 596Q110 588 130 594M240 590Q262 582 282 588" stroke={pale} strokeWidth="5"/>
    {[0, 1, 2].flatMap(r => [0, 1, 2, 3, 4, 5].map(c => {
      const bx = 92+72*c+(r%2)*34, by = 620+52*r;
      return <g key={`${r}${c}`} transform={`translate(${bx} ${by})`}>
        {raw > 0 && <circle r={18*raw} fill="#ffb3a7" stroke="none" opacity=".7"/>}
        <circle r={8+4*raw} fill={flesh} strokeWidth="3.5"/>
        <circle r={8+4*raw} fill={red} opacity={raw} stroke="none"/>
      </g>;
    }))}
    {raw > .3 && <path d="M150 548l10 -12l8 12l10 -12M400 540l10 -12l8 12l10 -12" stroke={red} strokeWidth="5" opacity={raw}/>}
    {[0, 1, 2, 3].map(i => {
      const f = (time*1.6+i/4)%1;
      return <circle key={i} cx={x+(i%2 ? 1 : -1)*(40+90*f)} cy={520-80*f+120*f*f} r="5" fill={grit} stroke="none" opacity={rub*(1-f)}/>;
    })}
    <g transform={`translate(${x} 540) rotate(${8*Math.sin(time*9)})`}><Pad/></g>
    <g transform={at(560, 872, .34)}><Pup time={time} mood={raw > .5 ? 'surprised' : 'worried'} tilt={-6}/></g>
  </g>;
}

// arm-bumps 3: zoom into the skin, keratin stacks and plugs three follicles.
function Plug({ time, p }: Beat) {
  const plug = ease((p-.5)*2.5);
  return <g>
    <g transform="translate(118 430)">
      <rect x="-70" y="-30" width="140" height="60" rx="30" fill={fur}/>
      {[-40, -10, 22, 48].map((x, i) => <circle key={i} cx={x} cy={i%2 ? 8 : -6} r="5" fill={flesh} strokeWidth="3"/>)}
      <circle cx="22" cy="8" r="20" stroke="#ffb47d" strokeWidth="5"/>
      <path d="M38 22L130 140" strokeWidth="4" strokeDasharray="6 12" strokeDashoffset={-time*40}/>
    </g>
    <Lens id="bc-plug" x={360} y={640} r={250}>
      <g transform="translate(360 580)"><Skin xs={[-150, 0, 150]} stack={ease((p-.08)*2.2)} plug={plug} deep={320}/></g>
    </Lens>
    <g opacity={plug}>
      <text x="606" y="400" fontSize="36" stroke="none" fill={ink}>keratin</text>
      <path d="M600 418Q590 470 528 508" strokeWidth="5"/>
    </g>
    <g transform={at(108, 912, .24)}><Pup time={time} mood={plug > .5 ? 'surprised' : 'curious'}/></g>
  </g>;
}

// arm-bumps 4: the pad scrapes the plugs raw, then retires to a shelf.
function Skip({ time, p }: Beat) {
  const rubs = ease(p*5)*(1-ease((p-.44)*5));
  const up = ease((p-.46)*3);
  const sore = ease(p*3)*(1-.6*ease((p-.62)*2));
  return <g>
    <path d="M476 422H664" strokeWidth="12"/>
    <path d="M500 422V446M640 422V446" strokeWidth="8"/>
    <Lens id="bc-skip" x={360} y={704} r={250}>
      <g transform="translate(360 644)"><Skin xs={[-180, 0, 180]} plug={.8+.25*sore} sore={sore} deep={320}/></g>
    </Lens>
    <g transform={`translate(${360+160*Math.sin(time*9)*rubs+205*up} ${600-214*up}) rotate(${(1-up)*8*Math.sin(time*9)})`}><Pad/></g>
    <g transform={at(120, 440, .26)}><Pup time={time} mood={up > .6 ? 'happy' : 'worried'} tilt={-6*rubs}/></g>
  </g>;
}

// arm-bumps 5: urea and lactic acid tags, lotion dollops coat and soften the plugs.
function Soften({ time, p }: Beat) {
  const soft = ease((p-.44)*2);
  const press = Math.sin(time*7)**2*ease((p-.14)*6)*(1-ease((p-.5)*6));
  return <g>
    {[['Urea', 190, 160, .04], ['Lactic acid', 470, 260, .14]].map(([label, x, w, t], i) => {
      const s = ease((p-(t as number))*6);
      return <g key={i} transform={`translate(${x} ${410+8*Math.sin(time*4+i)}) scale(${s})`}>
        <rect x={-(w as number)/2} y="-34" width={w} height="68" rx="34" fill={i ? lav : mint}/>
        <text y="13" fontSize="36" stroke="none" fill={ink}>{label}</text>
      </g>;
    })}
    <Lens id="bc-soft" x={490} y={690} r={170}>
      <g transform="translate(490 660)"><Skin xs={[-80, 80]} plug={.9-.45*soft} coat={soft}/></g>
      {soft > 0 && [-80, 80].flatMap(x => [0, 1].map(k => {
        const f = (time*.8+k/2)%1;
        return <use key={`${x}${k}`} href="#water" opacity={soft*Math.sin(Math.PI*f)} transform={`translate(${490+x+(k ? 20 : -20)} ${650+110*f}) scale(.2)`}/>;
      }))}
    </Lens>
    <g transform="translate(190 740) scale(1.45)"><Pump tint="#bfe3f2" press={press}/></g>
    {[0, 1].map(k => {
      const t = ease((p-.18-k*.12)*3.5);
      return t > 0 && t < 1 && <path key={k} transform={`translate(${239+(490-239)*t} ${563+(640-563)*t-120*Math.sin(Math.PI*t)})`} d="M0 -18C12 -6 16 4 12 12Q0 22 -12 12Q-16 4 0 -18Z" fill={fur} strokeWidth="4.5"/>;
    })}
    {soft > .6 && [[400, 560], [596, 580]].map(([x, y], i) => <use key={i} href="#star" transform={`translate(${x} ${y}) scale(${.4*soft*(.8+.2*Math.sin(time*6+i))})`}/>)}
    <g transform={at(190, 915, .24)}><Pup time={time} mood={soft > .5 ? 'happy' : 'curious'}/></g>
  </g>;
}

// arm-bumps 6: smoother arm, the jar retires in sunglasses.
function Retire({ time, p }: Beat) {
  const glow = ease(p*3);
  const slide = ease((p-.16)*3);
  const shades = ease((p-.48)*5);
  const love = ease((p-.66)*3);
  return <g>
    <g transform="translate(606 416)">
      <g transform={`rotate(${time*20})`}>{[0, 45, 90, 135, 180, 225, 270, 315].map(a => <path key={a} d={`M${polar(46, a)}L${polar(62, a)}`} stroke="#ffb174" strokeWidth="7"/>)}</g>
      <circle r="34" fill="#ffca60"/>
    </g>
    <g transform={at(270, 730, .8)}>
      <Pup time={time} mood="happy" tilt={-4} arms={false}>
        <path d={arm}/>
        <g transform={`rotate(${6*Math.sin(time*3)} 470 800)`}><path d={lift}/><Bumps s={.7} o={.35}/></g>
      </Pup>
    </g>
    {[[440, 690], [470, 800], [380, 650]].map(([x, y], i) => <use key={i} href="#star" transform={`translate(${x} ${y}) scale(${glow*(.45+.15*Math.sin(time*6+i*2))})`}/>)}
    <g transform={`translate(${200*(1-slide)} 0)`}>
      <path d="M490 880L506 846M640 880L620 846" strokeWidth="8"/>
      <path d="M480 846H612L660 770" stroke="#ff9f97" strokeWidth="20"/>
      <path d="M480 846H612L660 770" stroke={fur} strokeWidth="8" strokeDasharray="14 14"/>
      <g transform={`translate(560 ${784+3*Math.sin(time*2)}) rotate(-16)`}><Jar shades={shades}/></g>
    </g>
    {love > 0 && [[150, 520], [420, 470]].map(([x, y], i) => <path key={i} d={heart} fill="#ffad92" strokeWidth="5" transform={`translate(${x} ${y-30*love+8*Math.sin(time*4+i)}) scale(${love*(i ? .6 : .85)})`}/>)}
  </g>;
}

const scenes: Record<string, ((beat: Beat) => ReactNode)[]> = {
  'back-wash': [Rinse, Stuck, Pore, Wait, Towels, DayOff],
  'arm-bumps': [Feel, Rub, Plug, Skip, Soften, Retire],
};

export function BodyCare({ camera, step, time, p }: { camera: string; step: number; time: number; p: number }) {
  const Scene = scenes[camera]?.[step-1];
  return Scene ? <Scene time={time} p={p}/> : null;
}
