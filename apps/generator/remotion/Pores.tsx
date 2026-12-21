import type { ReactNode } from 'react';
import { ease } from './Barrier';
import { PuppyHead } from './Vanity';

const ink = '#492d25';
const fur = '#fffefa';
const skin = '#ffd9c2';
const deep = '#ffc0a6';
const sore = '#ff8f80';
const gel = '#cdeedd';
const film = '#fff3e3';
const pus = '#fff1c9';
const tube = '#fff4d9';
const oil = '#ffd36b';
const grey = '#a99c98';
const plug = '#4d3a35';
const lilac = '#b9a4dd';
const glass = '#e6f7fa';
const no = '#e8645a';
const arm = 'M251 761Q201 778 226 817Q245 849 307 819Q336 795 306 783';
const lift = 'M497 819Q553 760 523 704Q496 660 460 683Q431 701 459 737L449 765';
const drop = 'M0 -57C-7 -40 -42 -10 -42 13A42 39 0 0 0 42 13C42 -10 7 -40 0 -57Z';
const question = 'M-14 -14Q-14 -34 2 -34Q20 -34 18 -16Q16 -6 2 0V10M2 26V28';
const cross = 'M-50 -50L50 50M50 -50L-50 50';
const heart = 'M0 20C-78 -24 -17 -57 0 -30C17 -57 78 -24 0 20';
// Grey filament dots on Apricot's snout bridge, in native puppy coordinates.
const snout = [[333, 600], [357, 595], [381, 598], [345, 612], [369, 610]];

type Mood = 'worried' | 'happy' | 'curious' | 'surprised';
type Beat = { time: number; p: number };

// Places the native 720x1280 puppy (centre 357,643) at x,y with scale s.
const at = (x: number, y: number, s: number) => `translate(${x} ${y}) scale(${s}) translate(-357 -643)`;
const bell = (x: number) => Math.sin(Math.PI*ease(x));

function Pup({ time, mood, tilt = 0, patch = 0, damp = 0, paws = true, face, children }: {
  time: number; mood: Mood; tilt?: number; patch?: number; damp?: number; paws?: boolean; face?: ReactNode; children?: ReactNode;
}) {
  return <g fill={fur}>
    <ellipse cx="357" cy="956" rx="234" ry="26" fill="#f4e5d0" stroke="none"/>
    <path transform={`rotate(${Math.sin(time*10)*(mood === 'happy' ? 24 : 8)} 489 894)`} d="M468 847Q523 802 551 843Q585 886 497 913"/>
    <path d="M234 721C184 780 183 898 251 922Q353 955 467 918C525 898 533 777 478 722"/>
    <g transform={`translate(0 ${Math.sin(time*4)*4})`}>
      <PuppyHead time={time} tilt={tilt} mood={mood} patch={patch} damp={damp}/>
      {face && <g transform={`rotate(${tilt} 357 709)`}>{face}</g>}
    </g>
    <path d="M196 837Q169 829 179 863Q193 937 227 950Q277 969 285 919Q291 881 248 854"/>
    <path d="M469 849Q532 816 539 855C546 890 499 962 461 955Q412 943 436 889"/>
    <path d={arm}/>
    {paws && <path transform="translate(714 0) scale(-1 1)" d={arm}/>}
    {children}
  </g>;
}

// Right paw raised to the cheek at reach 1, resting low at 0.
const Paw = ({ reach }: { reach: number }) => <path transform={`translate(${24-58*reach} ${120-132*reach})`} d={lift}/>;

const Dots = ({ fade = 1 }: { fade?: number }) => <g fill={grey} stroke="none" opacity={fade}>
  {snout.map(([x, y]) => <circle key={`${x}:${y}`} cx={x} cy={y} r="3.6"/>)}
</g>;

// Skin cross section: deep layer with a lighter top band; surface at y=0.
function Slab({ w, h }: { w: number; h: number }) {
  return <g>
    <rect x={-w/2} width={w} height={h} rx="24" fill={deep}/>
    <rect x={-w/2} width={w} height="46" rx="20" fill={skin}/>
  </g>;
}

// Hydrocolloid patch side view: backing film over gel, sitting on y=0.
function Patch({ w, children }: { w: number; children?: ReactNode }) {
  return <g>
    <rect x={-w/2} y="-54" width={w} height="20" rx="9" fill={film}/>
    <rect x={-w/2} y="-36" width={w} height="36" rx="10" fill={gel}/>
    {children}
  </g>;
}

function Clock({ deg, ring = 0 }: { deg: number; ring?: number }) {
  const hand = (len: number, a: number) => `M0 0L${len*Math.sin(a*Math.PI/180)} ${-len*Math.cos(a*Math.PI/180)}`;
  return <g>
    <rect x="-15" y="-76" width="30" height="18" rx="6" fill="#b8dea0"/>
    <circle r="60" fill={fur}/>
    {[0, 90, 180, 270].map(a => <path key={a} transform={`rotate(${a})`} d="M0 -54V-46" strokeWidth="5"/>)}
    <path d={hand(24, deg/12)}/><path d={hand(38, deg)}/>
    <circle r="5" fill={ink} stroke="none"/>
    {ring > 0 && [-60, -35, 35, 60].map(a => <path key={a} transform={`rotate(${a})`} d="M0 -78V-94" opacity={ring} stroke="#f38a48" strokeWidth="7"/>)}
  </g>;
}

function Lens({ r, children }: { r: number; children?: ReactNode }) {
  const k = r*.7;
  return <g>
    <path d={`M${k} ${k}L${k+60} ${k+60}`} strokeWidth="24"/>
    <path d={`M${k} ${k}L${k+60} ${k+60}`} stroke={lilac} strokeWidth="11"/>
    {children}
    <circle r={r} strokeWidth="22"/>
    <circle r={r} stroke={lilac} strokeWidth="10"/>
  </g>;
}

function Mirror({ children }: { children?: ReactNode }) {
  return <g>
    <rect x="-16" y="160" width="32" height="70" rx="10" fill={lilac}/>
    <rect x="-70" y="222" width="140" height="22" rx="11" fill={lilac}/>
    <circle r="176" fill={lilac}/>
    <circle r="152" fill={glass}/>
    {children}
    <path d="M-104 -84Q-80 -118 -40 -130" stroke={fur} strokeWidth="13"/>
  </g>;
}

const Stars = ({ time, spots, grow }: { time: number; spots: number[][]; grow: number }) => <>
  {grow > 0 && spots.map(([x, y], i) => <use key={i} href="#star" transform={`translate(${x} ${y+6*Math.sin(time*5+i)}) scale(${grow*(.7+.2*Math.sin(time*6+i*2))})`}/>)}
</>;

// patch-myth 1: patch on a deep bump, the clock spins, nothing happens.
function Bump({ time, p }: Beat) {
  const press = bell((p-.02)*3.2);
  const checks = ease((p-.3)*1.6);
  const deg = 360*4*checks;
  const lens = ease((p-.45)*5);
  return <g>
    <g transform="translate(130 420) scale(.85)">
      <Clock deg={deg} ring={checks > 0 && checks < 1 ? Math.max(0, Math.cos(deg*Math.PI/180))**30 : 0}/>
    </g>
    <g transform={at(300, 730, .78)}>
      <Pup time={time} mood={p > .62 ? 'worried' : 'curious'} tilt={-4*press+3*Math.sin(time*2)*checks} patch={ease((p-.14)*6)} paws={false}>
        <Paw reach={press}/>
      </Pup>
    </g>
    {lens > 0 && <g transform={`translate(565 ${475+6*Math.sin(time*2)}) scale(${lens})`}>
      <Lens r={96}>
        <circle r="96" fill={glass} stroke="none"/>
        <path d="M-96 0A96 96 0 0 0 96 0Z" fill={deep}/>
        <ellipse cy="48" rx="38" ry={24+3*Math.sin(time*6)} fill={sore} strokeWidth="5"/>
        <rect x="-62" y="-16" width="124" height="16" rx="7" fill={gel} strokeWidth="5"/>
        <path d={drop} transform={`translate(${6*Math.sin(time*3)} -50) scale(.4)`} strokeDasharray="10 12" opacity={ease((p-.6)*4)}/>
      </Lens>
    </g>}
  </g>;
}

// patch-myth 2: the gel pad sips fluid and puffs up; a vacuum gets crossed out.
function Sponge({ time, p }: Beat) {
  const sip = ease((p-.06)*1.7);
  const flow = 1-ease((p-.6)*5);
  const vac = ease((p-.55)*4)*(1-ease((p-.9)*8));
  const nope = ease((p-.68)*5);
  return <g>
    <ellipse cx="360" cy="905" rx={170*(1-.75*sip)} ry={30*(1-.5*sip)} fill="#a1e1ef"/>
    {[0, 1, 2].map(i => {
      const f = (time*.6+i/3)%1;
      return <use key={i} href="#water" opacity={flow*ease(f*6)*ease((1-f)*6)} transform={`translate(${300+60*i+8*Math.sin(time*4+i)} ${880-230*f}) scale(.32)`}/>;
    })}
    <g transform={`translate(360 ${640+4*Math.sin(time*3)}) scale(${1+.08*sip} ${1+.16*sip}) translate(0 -90)`}>
      <rect x="-150" y="-90" width="300" height="180" rx="34" fill={gel}/>
      <rect x="-150" y="-90" width="300" height="42" rx="20" fill={film}/>
      <ellipse cy="38" rx={40+70*sip} ry={18+24*sip} fill={fur} stroke="none" opacity={.9*sip}/>
      <g fill={ink} stroke="none"><circle cx="-42" cy="6" r="7"/><circle cx="42" cy="6" r="7"/></g>
      <g fill="#ffb3a7" stroke="none"><ellipse cx="-74" cy="28" rx="18" ry="10"/><ellipse cx="74" cy="28" rx="18" ry="10"/></g>
      {flow > .5 ? <ellipse cy="40" rx="10" ry={10+4*Math.sin(time*9)} fill="#ff9f97" strokeWidth="5"/> : <path d="M-14 34Q0 50 14 34" strokeWidth="5"/>}
    </g>
    <Stars time={time} spots={[[160, 470], [570, 760]]} grow={ease((p-.4)*3)*(1-vac)}/>
    {vac > 0 && <g opacity={vac} transform={`translate(${740-210*vac} ${420+5*Math.sin(time*20)*(1-nope)})`}>
      <path d="M30 -14Q60 -100 120 -104" strokeWidth="26"/>
      <path d="M30 -14Q60 -100 120 -104" stroke="#c9c3cf" strokeWidth="13"/>
      <rect x="-46" y="-18" width="92" height="36" rx="12" fill="#c9c3cf"/>
      <path d={cross} transform="scale(.9)" stroke={no} strokeWidth="13" pathLength="1" strokeDasharray={`${nope} 1`}/>
    </g>}
  </g>;
}

// patch-myth 3: cross section of an opened, draining spot under the patch.
function Drain({ time, p }: Beat) {
  const land = ease((p-.05)*4);
  const soak = ease((p-.32)*1.8);
  const calm = ease((p-.72)*3);
  return <g transform="translate(360 640)">
    <Slab w={540} h={300}/>
    <ellipse cy="80" rx="120" ry="78" fill={sore} stroke="none" opacity={.55*(1-.65*calm)}/>
    <path d="M-28 0Q-14 60 -10 140H10Q14 60 28 0Z" fill={pus}/>
    <ellipse cy="-4" rx={34*(1-soak)} ry={16*(1-soak)} fill={pus} strokeWidth={5*(1-soak)}/>
    {land > .95 && [0, 1, 2].map(i => {
      const f = (time*.8+i/3)%1;
      return <use key={i} href="#water" opacity={(1-calm)*ease(f*5)*ease((1-f)*5)} transform={`translate(${6*Math.sin(time*5+i)} ${120-140*f}) scale(.2)`}/>;
    })}
    <g transform={`translate(0 ${-280*(1-land)})`}>
      <Patch w={360}>
        <ellipse cy="-18" rx={20+100*soak} ry={6+8*soak} fill={fur} stroke="none" opacity={soak}/>
      </Patch>
    </g>
    <Stars time={time} spots={[[-210, -130], [210, -150]]} grow={calm}/>
  </g>;
}

// patch-myth 4: blackhead and deep closed bump leave the patch little to drink.
function Empty({ time, p }: Beat) {
  const land = ease((p-.04)*3.5);
  const look = ease((p-.38)*3);
  return <g>
    {[-1, 1].map(s => <g key={s} transform={`translate(${360+s*160} 650)`}>
      <Slab w={280} h={250}/>
      {s < 0 ? <>
        <path d="M-30 0Q-16 70 -12 160H12Q16 70 30 0Z" fill={tube}/>
        <path d="M-30 0Q-22 50 -18 90H18Q22 50 30 0Z" fill="#efe2c8"/>
        <ellipse cy="2" rx="30" ry="12" fill={plug}/>
      </> : <ellipse cy="150" rx="74" ry={52+4*Math.sin(time*6)} fill={sore}/>}
      <g transform={`translate(0 ${-220*(1-land)})`}>
        <Patch w={220}>
          <g fill={ink} stroke="none"><circle cx="-24" cy="-18" r="4.5"/><circle cx="24" cy="-18" r="4.5"/></g>
          <path d={look > .5 ? 'M-10 -6Q0 -14 10 -6' : 'M-10 -11Q0 -3 10 -11'} strokeWidth="4"/>
        </Patch>
      </g>
      {look > 0 && <g opacity={look}>
        <path d={question} transform={`translate(${-40+s*10} ${-120+6*Math.sin(time*4+s)}) scale(${look*1.3})`} strokeWidth="7"/>
        <path d={drop} transform={`translate(${44} ${-116+6*Math.sin(time*3+s)}) scale(.42)`} strokeDasharray="10 12"/>
      </g>}
    </g>)}
  </g>;
}

// patch-myth 5: no popping; wash, pat dry, press the patch on.
function Prep({ time, p }: Beat) {
  const pinch = 1-ease((p-.2)*8);
  const nope = ease((p-.06)*6);
  const wash = bell((p-.22)*3.4);
  const towel = bell((p-.48)*4.2);
  const press = bell((p-.68)*3.4);
  const patch = ease((p-.8)*6);
  const mood = p < .22 ? 'worried' : p < .5 ? 'curious' : 'happy';
  return <g transform={at(360, 725, .84)}>
    <Pup time={time} mood={mood} tilt={-5*towel} patch={patch} damp={ease((p-.26)*6)*(1-ease((p-.56)*6))} paws={false}>
      <Paw reach={press}/>
      {pinch > 0 && <g opacity={pinch} transform="translate(-38 36)">
        {[-1, 1].map(s => <ellipse key={s} cx={470+s*(54-14*Math.abs(Math.sin(time*7)))} cy="662" rx="22" ry="30"/>)}
        <path d={cross} transform="translate(470 662)" stroke={no} strokeWidth="14" pathLength="1" strokeDasharray={`${nope} 1`}/>
      </g>}
      {wash > 0 && [[214, 540], [512, 512], [176, 700], [560, 730]].map(([x, y], i) => <use key={i} href="#water" opacity={wash} transform={`translate(${x} ${y-24*Math.abs(Math.sin(time*6+i))}) scale(${.45*wash})`}/>)}
      {towel > 0 && <g opacity={towel} transform={`translate(${520-78*towel} ${697+10*Math.sin(time*14)}) rotate(-14)`}>
        <rect x="-50" y="-56" width="100" height="112" rx="18" fill={lilac}/>
        <path d="M-50 30H50" stroke={fur} strokeWidth="8"/>
      </g>}
      <Stars time={time} spots={[[560, 520], [170, 560]]} grow={ease((p-.88)*8)}/>
    </Pup>
  </g>;
}

// patch-myth 6: the paw bonks off the patch; the clock is back.
function Guard({ time, p }: Beat) {
  const reach = p < .5 ? Math.abs(Math.sin(p/.5*2*Math.PI)) : 0;
  const bonk = reach > .9 ? (reach-.9)*10 : 0;
  const pop = ease((p-.5)*5);
  const deg = 360*5*ease((p-.55)*2);
  return <g>
    {pop > 0 && <g transform={`translate(140 440) scale(${.85*pop}) rotate(${6*Math.sin(time*18)*pop})`}>
      <Clock deg={deg} ring={Math.max(0, Math.cos(deg*Math.PI/180))**30*pop}/>
    </g>}
    <g transform={at(390, 730, .82)}>
      <Pup time={time} mood={pop > .5 ? 'surprised' : reach > .6 ? 'curious' : 'happy'} tilt={-10*pop+3*bonk} patch={1} paws={false}>
        <Paw reach={reach*.9}/>
        {bonk > 0 && <g opacity={bonk} transform="translate(-38 36)" stroke="#ffa141" strokeWidth="7">
          <path d="M520 612L556 590M530 646L572 646M520 680L556 702"/>
        </g>}
      </Pup>
    </g>
  </g>;
}

// nose-dots 1: leaning into the mirror, spotting dots, squeezing.
function Squeeze({ time, p }: Beat) {
  const lean = ease(p*3);
  const pinch = ease((p-.55)*4);
  const shake = 4*Math.sin(time*30)*pinch;
  return <g>
    <g transform={`translate(360 ${490+4*Math.sin(time*2)})`}>
      <Mirror>
        <g transform={`translate(${shake} ${20-20*lean}) scale(${.9+.15*lean})`}>
          <ellipse cy="30" rx="128" ry="96" fill={fur}/>
          <g fill={ink} stroke="none"><ellipse cx="-92" cy="-56" rx="11" ry="13"/><ellipse cx="92" cy="-62" rx="11" ry="13"/></g>
          <ellipse cy="-6" rx="96" ry="42" fill={sore} stroke="none" opacity={.5*pinch}/>
          <path d="M-36 52Q-42 26 0 26Q42 26 36 52Q12 86 -36 52Z" fill={ink}/>
          <g fill={grey} stroke="none" opacity={ease((p-.12)*4)}>
            {[-60, -30, 0, 30, 60].flatMap(x => [-26, 0].map(y => <circle key={`${x}:${y}`} cx={x} cy={y} r="5.5"/>))}
          </g>
          {pinch > 0 && [-1, 1].map(s => <ellipse key={s} cx={s*(150-70*pinch)} cy="-12" rx="30" ry="38" fill={fur} opacity={ease(pinch*4)}/>)}
        </g>
      </Mirror>
    </g>
    <g transform={`${at(360, 865-20*lean, .4)} rotate(${-6*lean} 357 643)`}>
      <Pup time={time} mood={pinch > .3 ? 'worried' : lean > .5 ? 'surprised' : 'curious'} face={<Dots fade={ease((p-.12)*4)}/>}/>
    </g>
  </g>;
}

// nose-dots 2: flat, evenly spaced, light grey; the blackhead suspect is ruled out.
function Inspect({ time, p }: Beat) {
  const lensX = 120+480*ease(p*1.9);
  const lensOn = 1-ease((p-.48)*6);
  const space = ease((p-.4)*2.8);
  const suspect = ease((p-.62)*5);
  const strike = ease((p-.78)*6);
  return <g>
    <rect x="90" y="380" width="540" height="360" rx="40" fill={skin}/>
    {[450, 560, 670].flatMap(y => [0, 1, 2, 3, 4, 5].map(c => {
      const x = 150+84*c;
      const near = ease(1-Math.abs(x-lensX)/90)*lensOn;
      return <circle key={`${x}:${y}`} cx={x} cy={y} r={9*(1+.8*near)} fill={grey} stroke="none"/>;
    }))}
    {[0, 1, 2, 3, 4].map(c => {
      const q = ease(space*5-c);
      return q > 0 && <path key={c} transform={`translate(${150+84*c} 560)`} d="M18 0H66M28 -9L18 0L28 9M56 -9L66 0L56 9" stroke="#ffa141" strokeWidth="5" opacity={q}/>;
    })}
    {lensOn > 0 && <g opacity={lensOn} transform={`translate(${lensX} ${560+20*Math.sin(time*3)})`}><Lens r={72}/></g>}
    {suspect > 0 && <g transform={`translate(360 ${870+5*Math.sin(time*4)}) scale(${suspect})`}>
      <ellipse rx="48" ry="58" fill="#efe2c8"/>
      <path d="M-46 -26Q-44 -62 0 -62Q44 -62 46 -26Q0 -10 -46 -26Z" fill={plug}/>
      <g fill={ink} stroke="none"><circle cx="-16" cy="6" r="5"/><circle cx="16" cy="6" r="5"/></g>
      <path d="M-24 -8L-8 0M24 -8L8 0M-10 28Q0 20 10 28" strokeWidth="4.5"/>
      <path d={cross} transform="scale(1.1)" stroke={no} strokeWidth="13" pathLength="1" strokeDasharray={`${strike} 1`}/>
    </g>}
    <Stars time={time} spots={[[120, 400], [600, 720]]} grow={strike}/>
  </g>;
}

// Oil drops climbing a pore channel from a gland at (gx,gy) to the surface.
function Flow({ time, gx, gy, top, n = 5, r = 10 }: { time: number; gx: number; gy: number; top: number; n?: number; r?: number }) {
  return <g fill={oil} strokeWidth="4">
    {Array.from({ length: n }, (_, i) => {
      const f = (time*.35+i/n)%1;
      const x = f < .25 ? gx-(gx-12)*f/.25 : 12-12*ease((f-.25)*4)+4*Math.sin(time*4+i);
      const y = f < .25 ? gy-12*f/.25 : gy-12-(gy-12-top)*(f-.25)/.75;
      return <circle key={i} cx={x} cy={y} r={r*ease(f*8)*ease((1-f)*10)}/>;
    })}
  </g>;
}

// nose-dots 3: scientific close-up of a sebaceous filament channel.
function Channel({ time, p }: Beat) {
  const grow = ease(p*3);
  const sheen = ease((p-.4)*3);
  return <g transform={`translate(360 600) scale(${.55+.45*grow})`}>
    <Slab w={520} h={360}/>
    <path d="M58 180L18 160" strokeWidth="22"/>
    <path d="M58 180L18 160" stroke={oil} strokeWidth="9"/>
    <g fill={oil}><circle cx="92" cy="190" r="36"/><circle cx="132" cy="166" r="30"/><circle cx="128" cy="222" r="30"/></g>
    <path d="M-40 -2Q-30 150 -26 300H26Q30 150 40 -2Z" fill={tube}/>
    <ellipse cy="300" rx="40" ry="26" fill="#f3b9a0"/>
    <path d="M0 300Q-14 180 4 60Q14 -60 -8 -140" strokeWidth="6"/>
    <Flow time={time} gx={70} gy={175} top={4}/>
    <ellipse cy="0" rx="40" ry="10" fill={grey} strokeWidth="5"/>
    <ellipse cy="-14" rx={50+14*Math.sin(time*3)} ry="7" fill={oil} stroke="none" opacity={.6*sheen}/>
    <Stars time={time} spots={[[-170, -90], [190, -110]]} grow={sheen}/>
  </g>;
}

// nose-dots 4: a clogged blackhead plug beside a working filament.
function Compare({ time, p }: Beat) {
  const show = ease(p*4);
  const win = ease((p-.62)*4);
  return <g>
    {[-1, 1].map(s => <g key={s} transform={`translate(${360+s*160} 600) scale(${show})`}>
      <Slab w={280} h={300}/>
      <path d="M-30 -2Q-22 120 -18 240H18Q22 120 30 -2Z" fill={tube}/>
      {s < 0 ? <>
        {[-1, 1].map(i => <circle key={i} cx={8*i} cy={150+10*i-16*Math.abs(Math.sin(time*5+i))} r="10" fill={oil} strokeWidth="4"/>)}
        <path d="M-30 -2Q-22 70 -20 110H20Q22 70 30 -2Z" fill="#efe2c8"/>
        <ellipse cy="-6" rx="34" ry="16" fill={plug}/>
        <g fill={ink} stroke="none"><circle cx="-9" cy="50" r="3.5"/><circle cx="9" cy="50" r="3.5"/></g>
        <path d="M-8 72Q0 64 8 72" strokeWidth="3.5"/>
      </> : <>
        <Flow time={time} gx={0} gy={240} top={4} n={4} r={9}/>
        <ellipse cy="0" rx="28" ry="8" fill={grey} strokeWidth="5"/>
      </>}
    </g>)}
    <Stars time={time} spots={[[520, 540], [640, 600]]} grow={win}/>
  </g>;
}

// nose-dots 5: pore strip rips off, skin flushes, the channel refills.
function Strip({ time, p }: Beat) {
  const rip = ease((p-.12)*5);
  const level = Math.max(1-ease((p-.14)*5), ease((p-.42)*1.9));
  const trail = ease((p-.3)*4);
  return <g>
    <g transform={at(240, 770, .62)}>
      <Pup time={time} mood={p < .12 ? 'curious' : p < .45 ? 'surprised' : 'worried'} face={<>
        <Dots fade={level}/>
        <ellipse cx="357" cy="604" rx="64" ry="26" fill={sore} stroke="none" opacity={.5*rip}/>
        <g opacity={1-ease((p-.38)*5)} transform={`translate(357 604) translate(${90*rip} ${-170*rip}) rotate(${-50*rip})`}>
          <rect x="-72" y="-22" width="144" height="44" rx="14" fill="#fffaf0"/>
          {rip > .2 && <g fill={grey} stroke="none">{[-30, 0, 30].map(x => <circle key={x} cx={x} cy="0" r="3.6"/>)}</g>}
        </g>
      </>}/>
    </g>
    {[0, 1, 2].map(i => <circle key={i} cx={300+60*i} cy={690-70*i} r={8+5*i} fill={fur} opacity={ease(trail*3-i)}/>)}
    <g transform={`translate(540 465) scale(${trail})`}>
      <circle r="112" fill={glass}/>
      <path d="M-112 -10A112 112 0 0 0 112 -10Z" fill={deep}/>
      <path d="M-22 -10Q-16 50 -12 100H12Q16 50 22 -10Z" fill={tube}/>
      <rect x="-12" y={96-104*level} width="24" height={104*level} rx="10" fill={oil} stroke="none"/>
      {level > .95 && <ellipse cy="-10" rx="22" ry="7" fill={grey} strokeWidth="4"/>}
      <circle r="112" strokeWidth="10"/>
    </g>
  </g>;
}

// nose-dots 6: dots stay, Apricot is happy, the mirror backs away.
function Leave({ time, p }: Beat) {
  const back = ease((p-.5)*2.2);
  const wave = ease((p-.55)*4);
  return <g>
    <g opacity={1-.7*back} transform={`translate(${150-30*back} ${440-50*back}) scale(${.5*(1-.6*back)})`}>
      <Mirror/>
    </g>
    <g transform={at(400, 735, .8)}>
      <Pup time={time} mood="happy" tilt={4*Math.sin(time*3)} paws={wave === 0} face={<Dots/>}>
        {wave > 0 && <path transform={`translate(${24*(1-wave)} ${-40*wave+12*Math.sin(time*10)*wave}) rotate(${-10*Math.sin(time*10)*wave} 500 760)`} d={lift}/>}
        <Stars time={time} spots={[[298, 588], [416, 582]]} grow={.55*ease(p*4)}/>
      </Pup>
    </g>
    {[[590, 470], [630, 560]].map(([x, y], i) => <path key={i} d={heart} fill="#ffad92" strokeWidth="5" transform={`translate(${x} ${y-30*ease(p*2)+8*Math.sin(time*4+i)}) scale(${ease(p*3)*(i ? .7 : 1)})`}/>)}
  </g>;
}

const scenes: Record<string, ((beat: Beat) => ReactNode)[]> = {
  'patch-myth': [Bump, Sponge, Drain, Empty, Prep, Guard],
  'nose-dots': [Squeeze, Inspect, Channel, Compare, Strip, Leave],
};

export function Pores({ camera, step, time, p }: { camera: string; step: number; time: number; p: number }) {
  const Scene = scenes[camera]?.[step-1];
  return Scene ? <Scene time={time} p={p}/> : null;
}
