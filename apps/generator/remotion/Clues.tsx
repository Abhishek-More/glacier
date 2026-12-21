import type { ReactNode } from 'react';
import { ease } from './Barrier';
import { PuppyHead } from './Vanity';

const ink = '#492d25';
const fur = '#fffefa';
const cream = '#f4e5d0';
const polish = '#ff6f9f';
const rash = '#ff8f86';
const itchy = '#e0605a';
const lime = '#c8e67f';
const rind = '#8cbf5c';
const pith = '#9fcf68';
const sunny = '#ffca60';
const ray = '#f3a43c';
const sky = '#c9e4f5';
const foam = '#e6f7fa';
const lilac = '#b9a4dd';
const burn = '#f08b6d';
const mark = '#b98563';
const wood = '#f6c99b';
const heart = 'M0 20C-78 -24 -17 -57 0 -30C17 -57 78 -24 0 20';
const tear = 'M0 -22C-4 -14 -16 -4 -16 6A16 15 0 0 0 16 6C16 -4 4 -14 0 -22Z';
const body = 'M234 721C184 780 183 898 251 922Q353 955 467 918C525 898 533 777 478 722';

type Mood = 'worried' | 'happy' | 'curious' | 'surprised';
type Beat = { time: number; p: number };
type Pt = [number, number];

// Places the native 720x1280 puppy (centre 357,643) at x,y with scale s.
const at = (x: number, y: number, s: number) => `translate(${x} ${y}) scale(${s}) translate(-357 -643)`;
const mix = (a: number, b: number, t: number) => a+(b-a)*t;
const shoulderL: Pt = [262, 790];
const shoulderR: Pt = [452, 790];

// A wobbling light ray from one point to another.
const wavy = (x0: number, y0: number, x1: number, y1: number, phase: number) => {
  const len = Math.hypot(x1-x0, y1-y0), nx = -(y1-y0)/len, ny = (x1-x0)/len;
  return 'M' + Array.from({ length: 33 }, (_, i) => {
    const t = i/32, w = 8*Math.sin(t*len/16 + phase);
    return `${x0+(x1-x0)*t+nx*w} ${y0+(y1-y0)*t+ny*w}`;
  }).join('L');
};

function Pup({ time, mood, tilt = 0, shirt = 0, face, children }: {
  time: number; mood: Mood; tilt?: number; shirt?: number; face?: ReactNode; children?: ReactNode;
}) {
  return <g fill={fur}>
    <ellipse cx="357" cy="956" rx="234" ry="26" fill={cream} stroke="none"/>
    <path transform={`rotate(${Math.sin(time*10)*(mood === 'happy' ? 24 : 8)} 489 894)`} d="M468 847Q523 802 551 843Q585 886 497 913"/>
    <path d={body}/>
    {shirt > 0 && <path d={body} fill={sky} opacity={shirt}/>}
    <path d="M196 837Q169 829 179 863Q193 937 227 950Q277 969 285 919Q291 881 248 854"/>
    <path d="M469 849Q532 816 539 855C546 890 499 962 461 955Q412 943 436 889"/>
    <g transform={`translate(0 ${Math.sin(time*4)*4})`}>
      <PuppyHead time={time} tilt={tilt} mood={mood}/>
      {face && <g transform={`rotate(${tilt} 357 709)`}>{face}</g>}
    </g>
    {children}
  </g>;
}

// Fingers point along +x; nails are the painted tips.
function Paw({ nails = 0, juice = 0 }: { nails?: number; juice?: number }) {
  return <g>
    <ellipse rx="38" ry="33" fill={fur}/>
    <path d="M12 -13H32M12 13H32" strokeWidth="5"/>
    {nails > 0 && <g opacity={nails} fill={polish} strokeWidth="4">
      {[-21, 0, 21].map(y => <ellipse key={y} cx="38" cy={y} rx="8" ry="6.5"/>)}
    </g>}
    {juice > 0 && <g opacity={juice} fill={lime} strokeWidth="3.5"><circle cx="-12" cy="-8" r="7"/><circle cx="6" cy="13" r="5"/></g>}
  </g>;
}

// Outlined limb from shoulder to paw; children sit on the fur, under any sleeve.
function Arm({ from, to, nails, juice, sleeve = 0, children }: {
  from: Pt; to: Pt; nails?: number; juice?: number; sleeve?: number; children?: ReactNode;
}) {
  const [x0, y0] = from, [x, y] = to;
  const d = `M${x0} ${y0}L${x} ${y}`;
  const cuff = `${.85*sleeve} 2`;
  return <g>
    <path d={d} strokeWidth="58"/>
    <path d={d} stroke={fur} strokeWidth="44"/>
    {children}
    {sleeve > 0 && <>
      <path d={d} strokeWidth="68" pathLength="1" strokeDasharray={cuff}/>
      <path d={d} stroke={sky} strokeWidth="54" pathLength="1" strokeDasharray={cuff}/>
    </>}
    <g transform={`translate(${x} ${y}) rotate(${Math.atan2(y-y0, x-x0)*180/Math.PI})`}><Paw nails={nails} juice={juice}/></g>
  </g>;
}

function Lids({ time, red, itch = red }: { time: number; red: number; itch?: number }) {
  return <g>
    {red > 0 && <g fill={rash} stroke="none" opacity={.85*Math.min(1, red)}>
      <ellipse cx="290" cy="605" rx={30+5*red} ry="10"/><ellipse cx="420" cy="597" rx={30+5*red} ry="10"/>
    </g>}
    {itch > 0 && <path opacity={Math.min(1, itch)} stroke={itchy} strokeWidth="5" transform={`translate(${3*Math.sin(time*31)} 0)`}
      d="M206 604l10 -12l8 12l10 -12M478 578l10 -12l8 12l10 -12"/>}
  </g>;
}

function Mascara({ face }: { face?: 'shy' | 'happy' }) {
  return <g>
    <rect x="-13" y="-96" width="26" height="40" rx="9" fill={ink}/>
    <rect x="-22" y="-60" width="44" height="120" rx="16" fill={lilac}/>
    <path d="M-11 -46V-26" stroke={fur} strokeWidth="7"/>
    {face && <g>
      <circle cx="-8" cy="-4" r="3.5" fill={ink} stroke="none"/><circle cx="10" cy="-4" r="3.5" fill={ink} stroke="none"/>
      <path d={face === 'happy' ? 'M-6 10Q1 20 8 10' : 'M-5 14H7'} strokeWidth="4"/>
    </g>}
  </g>;
}

function Bin({ wobble = 0 }: { wobble?: number }) {
  return <g transform={`rotate(${wobble} 0 80)`}>
    <path d="M-80 -70H80L66 80H-66Z" fill="#cfe6d8"/>
    <path d="M-40 -40L-34 56M0 -40V56M40 -40L34 56" strokeWidth="5"/>
    <rect x="-92" y="-86" width="184" height="22" rx="10" fill="#b5d8c4"/>
  </g>;
}

function Sun({ time, r = 46 }: { time: number; r?: number }) {
  return <g>
    <g transform={`rotate(${time*25})`}>
      {[0, 45, 90, 135, 180, 225, 270, 315].map(a => <path key={a} transform={`rotate(${a})`} d={`M0 ${-r-12}V${-r-26}`} stroke={ray} strokeWidth="8"/>)}
    </g>
    <circle r={r} fill={sunny}/>
    <circle cx={-r*.32} cy={-r*.1} r="4.5" fill={ink} stroke="none"/><circle cx={r*.32} cy={-r*.1} r="4.5" fill={ink} stroke="none"/>
    <path d={`M${-r*.3} ${r*.2}Q0 ${r*.52} ${r*.3} ${r*.2}`} strokeWidth="5"/>
  </g>;
}

function LimeHalf({ squash = 0 }: { squash?: number }) {
  return <g transform={`scale(${1+.12*squash} ${1-.18*squash})`}>
    <circle r="46" fill={rind}/>
    <circle r="35" fill={lime} strokeWidth="4"/>
    {[0, 60, 120].map(a => <path key={a} transform={`rotate(${a})`} d="M0 -32V32" stroke={pith} strokeWidth="4"/>)}
  </g>;
}

function Stars({ pts, s, time }: { pts: Pt[]; s: number; time: number }) {
  return s > 0 ? <>{pts.map(([x, y], i) => <use key={i} href="#star" transform={`translate(${x} ${y+6*Math.sin(time*5+i)}) scale(${s*(.75+.2*Math.sin(time*6+i))})`}/>)}</> : null;
}

// nail-eyes 1: the mascara gets binned, then the itch comes right back.
function Blame({ time, p }: Beat) {
  const glare = 1-ease((p-.18)*6);
  const toss = ease((p-.2)*2.8);
  const lower = ease((p-.3)*4);
  const back = ease((p-.68)*5);
  const land = p > .56 ? 1-ease((p-.56)*5) : 0;
  return <g transform={at(300, 700, .78)}>
    <Pup time={time} mood={back > .3 ? 'worried' : toss > .55 ? 'happy' : 'curious'} tilt={-5*glare+5*back*Math.sin(time*9)}
      face={<Lids time={time} red={1-.75*ease((p-.3)*4)+.75*back} itch={1-ease((p-.25)*5)+back}/>}>
      <Arm from={shoulderL} to={[300, 872]}/>
      <Arm from={shoulderR} to={[mix(560, 440, lower), mix(700, 872, lower)]}/>
    </Pup>
    {toss < 1 && <g transform={`translate(${mix(578, 745, toss)} ${mix(688, 900, toss)-230*Math.sin(Math.PI*toss)}) rotate(${-20+560*toss+6*Math.sin(time*12)*glare})`}><Mascara/></g>}
    <g transform="translate(745 880)"><Bin wobble={8*Math.sin(time*24)*land}/></g>
  </g>;
}

const specks: Pt[] = [[404, 590], [436, 586], [420, 578], [452, 596], [392, 600], [446, 606], [430, 594], [398, 584], [462, 584]];

// nail-eyes 2: glossy nails under a magnifier, then every rub drops polish on the lid.
function Rub({ time, p }: Beat) {
  const lens = ease(p*4)*(1-ease((p-.4)*6));
  const lift = ease((p-.38)*4);
  const rub = lift*Math.sin(time*13);
  const count = Math.floor(ease((p-.45)*2)*specks.length);
  return <g>
    <g transform={at(340, 720, .84)}>
      <Pup time={time} mood={lift > .5 ? 'worried' : 'curious'} tilt={-7*lift} face={<>
        <Lids time={time} red={ease((p-.55)*2.5)}/>
        {specks.slice(0, count).map(([x, y], i) => <circle key={i} cx={x} cy={y} r="6" fill={polish} strokeWidth="3.5"/>)}
      </>}>
        <Arm from={shoulderL} to={[300, 872]} nails={1}/>
        <Arm from={shoulderR} to={[mix(470, 432+22*rub, lift), mix(880, 616, lift)]} nails={1}/>
      </Pup>
    </g>
    {lens > 0 && <g transform={`translate(450 880) scale(${lens})`}>
      <path d="M67 -67L125 -125" strokeWidth="20"/><path d="M67 -67L125 -125" stroke={lilac} strokeWidth="9"/>
      <circle r="95" fill={foam} strokeWidth="10"/>
      <g transform="translate(-6 -22) rotate(79) scale(1.8)"><Paw nails={1}/></g>
      <path d="M-20 52l6 -14M4 58l6 -14" stroke={fur} strokeWidth="5"/>
      <Stars pts={[[62, 40]]} s={.6} time={time}/>
    </g>}
  </g>;
}

// nail-eyes 3 (close-up): specks bounce off thick hand skin but sink into thin eyelid skin.
function Thin({ time, p }: Beat) {
  const glow = ease((p-.5)*3);
  return <g>
    <g transform="translate(200 405) rotate(-90) scale(.9)"><Paw nails={1}/></g>
    <g transform="translate(520 405)">
      <path d="M-62 0Q0 -50 62 0Q0 50 -62 0Z" fill={fur}/>
      <circle r="17" fill={ink} stroke="none"/>
      <path d="M-62 0Q0 -50 62 0Q0 -22 -62 0Z" fill={rash} opacity={glow}/>
    </g>
    {[70, 390].map((x, side) => <g key={x}>
      <rect x={x} y="600" width="260" height="330" rx="24" fill="#ffe8dc"/>
      <path d={`M${x} 624Q${x} 600 ${x+24} 600H${x+236}Q${x+260} 600 ${x+260} 624V${side ? 636 : 736}H${x}Z`} fill="#ffd3bd"/>
      {!side && [628, 656, 684, 712].map(y => <path key={y} d={`M${x+10} ${y}H${x+250}`} strokeWidth="4" opacity=".45"/>)}
      <path d={`M${x+30} 890q33 -18 66 0t66 0t66 0`} stroke="#f2a99b" strokeWidth="5"/>
    </g>)}
    <ellipse cx="520" cy="690" rx={30+80*glow} ry={14+30*glow} fill={rash} stroke="none" opacity={glow*(.65+.2*Math.sin(time*6))}/>
    <g fill={ink} stroke="none"><circle cx="186" cy="820" r="6"/><circle cx="214" cy="820" r="6"/><circle cx="506" cy="820" r="6"/><circle cx="534" cy="820" r="6"/></g>
    <path d="M184 842Q200 858 216 842" strokeWidth="5"/>
    <path d={glow > .4 ? 'M500 850q10 -8 20 0t20 0' : 'M504 844Q520 856 536 844'} strokeWidth="5"/>
    {[110, 160, 205, 250, 295].map((x, i) => {
      const f = ease((p-.06-.07*i)*3.2);
      return <g key={x} fill={polish} strokeWidth="4">
        <circle cx={x} cy={mix(470, 588, f)-(f > .99 ? 10*Math.abs(Math.sin(time*5+i)) : 0)} r="9"/>
        <circle cx={x+320} cy={mix(470, 676+26*(i%3), f)} r="9"/>
      </g>;
    })}
    {glow > 0 && <path opacity={glow} stroke={itchy} strokeWidth="5" transform={`translate(${3*Math.sin(time*31)} 0)`} d="M452 560l12 -14l10 14l12 -14M556 560l12 -14l10 14l12 -14"/>}
    <Stars pts={[[330, 560]]} s={glow} time={time}/>
  </g>;
}

// nail-eyes 4: polish on pause, paws scrubbed and rinsed, specks down the drain.
function Wash({ time, p }: Beat) {
  const away = ease((p-.1)*4);
  const suds = ease((p-.28)*4);
  const rinse = ease((p-.62)*3);
  const rub = Math.sin(time*11)*12*suds*(1-rinse);
  return <g>
    {away < 1 && <g opacity={1-away} transform={`translate(${mix(560, 600, away)} ${470-30*away})`}>
      <rect x="-14" y="-92" width="28" height="44" rx="8" fill={ink}/>
      <rect x="-44" y="-52" width="88" height="96" rx="26" fill={polish}/>
      <path d="M-26 -30V0" stroke={fur} strokeWidth="8"/>
      <g transform={`translate(48 -64) scale(${ease(p*7)})`}>
        <circle r="28" fill={sunny}/><path d="M-8 -12V12M8 -12V12" strokeWidth="7"/>
      </g>
    </g>}
    <path d="M100 830Q120 966 360 970Q600 966 620 830" fill={foam}/>
    <ellipse cx="360" cy="830" rx="260" ry="40" fill={sky}/>
    <ellipse cx="360" cy="834" rx="24" ry="9" fill={ink}/>
    <path d="M60 430H300Q340 430 340 470V492" strokeWidth="28"/><path d="M60 430H300Q340 430 340 470V492" stroke={sky} strokeWidth="14"/>
    {[-12, 0, 12].map(dx => <path key={dx} d={`M${340+dx} 505V780`} stroke="#7fd0e0" strokeWidth="6" strokeDasharray="22 30" strokeDashoffset={-time*200-dx*3} opacity={ease((p-.5)*6)}/>)}
    <Arm from={[70, 690]} to={[306+rub, 764]}/>
    <Arm from={[650, 700]} to={[376-rub, 776]}/>
    {[[296, 752], [318, 776], [372, 760], [390, 784], [350, 790]].map(([x, y], i) => {
      const f = ease((rinse-.12*i)*2.2);
      return <circle key={i} cx={mix(x, 360, f)} cy={mix(y, 834, f)} r="6" fill={polish} strokeWidth="3.5" opacity={1-ease((f-.8)*5)}/>;
    })}
    {[[280, 720, 18], [330, 700, 24], [392, 712, 16], [420, 750, 22], [250, 770, 14], [360, 736, 13], [306, 806, 15], [440, 800, 12]].map(([x, y, r], i) =>
      <circle key={i} cx={x+5*Math.sin(time*3+i)} cy={y-140*rinse} r={r*suds*(1-rinse)} fill={foam} strokeWidth="4" opacity={1-rinse}/>)}
    <Stars pts={[[170, 600], [540, 620]]} s={ease((p-.84)*6)} time={time}/>
  </g>;
}

const ears = ['M213 500C177 486 135 529 101 596C68 663 113 701 196 636', 'M501 500C548 472 610 523 631 580C650 633 581 663 514 612'];

// nail-eyes 5 (close-up): patch strips on Apricot's back, one spot lights up.
function Patch({ time, p }: Beat) {
  const stick = ease(p*4);
  const peel = ease((p-.45)*4);
  const glow = ease((p-.58)*4);
  const look = ease((p-.66)*4);
  const wag = Math.sin(time*8)*(6+10*look);
  const lx = mix(580, 285, look)+12*Math.cos(time*3), ly = mix(560, 815, look)+12*Math.sin(time*3);
  return <g fill={fur}>
    <ellipse cx="360" cy="966" rx="220" ry="20" fill={cream} stroke="none"/>
    <path d="M150 975C130 760 200 600 360 590C520 600 590 760 570 975Z"/>
    <path transform={`rotate(${wag} 470 930)`} d="M470 930Q520 880 552 902Q570 926 528 944Q498 954 470 946"/>
    <g transform="translate(357 540) scale(.7) translate(-357 -600)">
      <path transform={`rotate(${wag*.5} 196 531)`} d={ears[0]} fill="#d09965"/>
      <path transform={`rotate(${-wag*.5} 527 522)`} d={ears[1]} fill="#d09965"/>
      <path d="M353 440C480 433 553 512 564 599C598 696 513 764 370 773C240 781 114 733 153 615C161 502 241 451 353 440Z"/>
      <path d="M332 446C289 432 287 371 337 357C391 337 425 370 415 413C410 434 387 446 332 446Z" fill="#ffa141"/>
      <path d="M351 355Q342 332 307 330Q309 360 351 355" fill="#8ab475" strokeWidth="5.3"/>
    </g>
    {[245, 395].map(x => <g key={x} fill="none" opacity={.35*peel}>{[735, 815, 895].map(y => <circle key={y} cx={x+40} cy={y} r="24" strokeWidth="4"/>)}</g>)}
    <circle cx="285" cy="815" r={24+3*Math.sin(time*7)} fill={rash} opacity={glow} strokeWidth="5"/>
    {[245, 395].map((x, i) => peel < 1 && <g key={x} opacity={stick*(1-peel)} transform={`translate(0 ${-60*(1-stick)-50*peel}) rotate(${(i ? 8 : -8)*peel} ${x+40} 690)`}>
      <rect x={x} y="690" width="80" height="250" rx="14" fill="#fff3d6"/>
      {[735, 815, 895].map(y => <circle key={y} cx={x+40} cy={y} r="24" fill={cream} strokeWidth="5"/>)}
    </g>)}
    {look > 0 && <g opacity={look}>
      <path d={`M${lx+44} ${ly+44}L${lx+92} ${ly+92}`} strokeWidth="20"/><path d={`M${lx+44} ${ly+44}L${lx+92} ${ly+92}`} stroke={lilac} strokeWidth="9"/>
      <circle cx={lx} cy={ly} r="62" fill={foam} fillOpacity=".35" strokeWidth="10"/>
    </g>}
    <Stars pts={[[180, 700], [210, 900]]} s={ease((p-.8)*6)} time={time}/>
  </g>;
}

// nail-eyes 6: the binned mascara peeks out and gets an apology heart.
function Innocent({ time, p }: Beat) {
  const peek = ease((p-.05)*3);
  const love = ease((p-.35)*3);
  const wiggle = ease((p-.68)*4);
  const hx = mix(440, 560, love), hy = mix(700, 640, love)-60*Math.sin(Math.PI*love)+6*Math.sin(time*4);
  return <g>
    <g transform={at(270, 700, .76)}>
      <Pup time={time} mood={love > .4 ? 'happy' : 'curious'} tilt={4*Math.sin(time*2)}>
        <Arm from={shoulderL} to={[300, 872]}/>
        <Arm from={shoulderR} to={[mix(470, 560, love), mix(880, 760, love)]}/>
      </Pup>
    </g>
    <g transform={`translate(560 ${mix(900, 770, peek)}) rotate(${10*Math.sin(time*12)*wiggle})`}><Mascara face={wiggle > .3 ? 'happy' : 'shy'}/></g>
    <g transform="translate(560 880) scale(.8)"><Bin/></g>
    {love > 0 && <path d={heart} fill="#ffad92" strokeWidth="5" transform={`translate(${hx} ${hy}) scale(${love})`}/>}
    <Stars pts={[[640, 650], [480, 600]]} s={wiggle} time={time}/>
  </g>;
}

const splats: Pt[] = [[282, 808], [300, 824], [436, 812], [418, 826], [270, 798], [446, 800], [312, 836], [404, 838]];

// lime-sun 1: squeezing limes in full sun, juice everywhere, happy smells.
function Squeeze({ time, p }: Beat) {
  const squash = Math.abs(Math.sin(time*5));
  const count = Math.floor(ease(p*1.4)*splats.length);
  const scent = ease((p-.45)*3);
  return <g>
    <g transform="translate(128 418)"><Sun time={time}/></g>
    <g transform={at(360, 620, .78)}>
      <Pup time={time} mood={scent > .4 ? 'happy' : 'curious'} tilt={3*Math.sin(time*2)}>
        <rect x="-10" y="990" width="734" height="74" rx="16" fill={wood}/>
        <path d="M312 890H402L392 988H322Z" fill={foam}/>
        <rect x="324" y={984-80*ease(p*1.2)} width="66" height={80*ease(p*1.2)} fill={lime} stroke="none" opacity=".85"/>
        <path d="M312 890H402L392 988H322Z"/>
        <path d={tear} fill={lime} strokeWidth="4" transform={`translate(357 ${884+(time*2%1)*80}) scale(.6)`}/>
        {[0, 1, 2, 3, 4, 5].map(i => {
          const f = (time*1.6+i/6)%1, dx = (i%2 ? 1 : -1)*(70+24*(i%3));
          return <path key={i} d={tear} fill={lime} strokeWidth="4" opacity={1-ease((f-.75)*5)}
            transform={`translate(${357+dx*f} ${836-90*Math.sin(Math.PI*f)+30*f}) scale(.7)`}/>;
        })}
        <g transform="translate(357 836)"><LimeHalf squash={squash}/></g>
        <Arm from={shoulderL} to={[290+8*squash, 832]}/>
        <Arm from={shoulderR} to={[424-8*squash, 832]}/>
        {splats.slice(0, count).map(([x, y], i) => <circle key={i} cx={x} cy={y} r="6" fill={lime} strokeWidth="3.5"/>)}
      </Pup>
    </g>
    {[0, 1, 2].map(i => {
      const f = (time*.6+i/3)%1, side = i%2 ? 1 : -1;
      return <path key={i} opacity={scent*Math.sin(Math.PI*f)} stroke={pith} strokeWidth="6"
        transform={`translate(${360+side*(130+90*f)} ${760-220*f})`} d="M0 0q-14 -14 0 -28t0 -28"/>;
    })}
    <Stars pts={[[600, 470], [560, 820]]} s={scent} time={time}/>
  </g>;
}

const streaks = [190, 270, 350, 430];

// lime-sun 2: a day and a night pass, then drip streaks draw down the arm.
function Later({ time, p }: Beat) {
  const trip = ease(p*2.2)*2.5;
  const t = trip >= 2.5 ? .5 : trip%1;
  const night = trip >= 1 && trip < 2;
  const bx = (1-t)**2*110+2*(1-t)*t*360+t*t*610, by = (1-t)**2*560+2*(1-t)*t*300+t*t*560;
  const streak = ease((p-.42)*2.4);
  return <g>
    <path d="M110 560Q360 300 610 560" stroke="#e7d3b8" strokeWidth="5" strokeDasharray="6 18"/>
    <g transform={`translate(${bx} ${by})`}>
      {night ? <path d="M12 -38A40 40 0 1 0 12 38A44 44 0 0 1 12 -38Z" fill="#fff3c4" transform={`rotate(${10*Math.sin(time*2)})`}/> : <Sun time={time} r={34}/>}
    </g>
    <path d="M120 740L490 740" strokeWidth="150"/>
    <path d="M120 740L490 740" stroke={fur} strokeWidth="136"/>
    <g transform="translate(560 740) scale(2.4)"><Paw/></g>
    {streaks.map((x, i) => {
      const q = Math.min(1, Math.max(0, streak*1.6-.2*i));
      return q > 0 && <g key={x}>
        <path d={`M${x} 672C${x+10} 700 ${x-10} 740 ${x+4} ${780+20*(i%2)}`} stroke={burn} strokeWidth="16" pathLength="1" strokeDasharray={`${q} 1`}/>
        <circle cx={x+4} cy={786+20*(i%2)} r={11*ease((q-.9)*10)} fill={burn} stroke="none"/>
      </g>;
    })}
    <g transform={at(592, 900, .32)}>
      <PuppyHead time={time} tilt={-6} mood={streak > .3 ? 'surprised' : 'curious'}/>
    </g>
  </g>;
}

const drops = [200, 360, 520];

// lime-sun 3 (close-up): UVA hits juice on skin, burn, blister, then a lingering dark spot.
function Reaction({ time, p }: Beat) {
  const land = ease(p*4);
  const rays = ease((p-.18)*4);
  const red = ease((p-.35)*4);
  const blister = ease((p-.5)*4)*(1-ease((p-.78)*5));
  const dark = ease((p-.76)*4);
  return <g>
    <g transform="translate(360 410)"><Sun time={time} r={44}/></g>
    <rect x="60" y="700" width="600" height="260" rx="24" fill="#ffe8dc"/>
    <path d="M60 724Q60 700 84 700H636Q660 700 660 724V770H60Z" fill="#ffd3bd"/>
    <path d="M100 900q40 -18 80 0t80 0t80 0t80 0t80 0t80 0" stroke="#f2a99b" strokeWidth="5"/>
    {[200, 280, 360, 440, 520].map((x, i) => rays > 0 && <path key={x} d={wavy(360+(x-360)*.25, 470, x, 690, -time*9)}
      stroke={lilac} strokeWidth="6" pathLength="1" strokeDasharray={`${rays} 1`} opacity={i%2 ? .6 : 1}/>)}
    {drops.map(x => <g key={x}>
      <ellipse cx={x} cy="735" rx={50*red} ry={26*red} fill={burn} stroke="none" opacity={.9*(1-dark)}/>
      <ellipse cx={x} cy="735" rx="44" ry="22" fill={mark} stroke="none" opacity={dark}/>
      {blister > 0 && <g transform={`translate(${x} 700) scale(${blister})`}>
        <path d="M-38 0Q-38 -46 0 -46Q38 -46 38 0Z" fill={foam} fillOpacity=".9"/>
        <path d="M-20 -24Q-16 -34 -6 -36" stroke={fur} strokeWidth="6"/>
      </g>}
      {red < 1 && <path d={tear} fill={lime} strokeWidth="4" opacity={1-red}
        transform={`translate(${x} ${mix(520, 666, land)}) scale(${1.6*(1-.5*red)})`}/>}
    </g>)}
    <g fill={ink} stroke="none"><circle cx="340" cy="850" r="6"/><circle cx="380" cy="850" r="6"/></g>
    <path d={red > .5 ? 'M344 878q8 -8 16 0t16 0' : 'M344 870Q360 884 376 870'} strokeWidth="5"/>
  </g>;
}

// lime-sun 4: soap and water first; only then do the blinds let the sun in.
function Rinse({ time, p }: Beat) {
  const suds = ease((p-.12)*4);
  const pop = ease((p-.68)*4);
  const blinds = ease((p-.8)*5);
  const rub = Math.sin(time*11)*12*suds*(1-pop);
  return <g>
    <rect x="470" y="350" width="180" height="180" rx="12" fill={sky}/>
    <g transform="translate(560 440)"><Sun time={time} r={30}/></g>
    <g transform={`translate(470 350) scale(1 ${1-.88*blinds})`}>
      {[0, 1, 2, 3, 4, 5].map(i => <rect key={i} x="0" y={30*i} width="180" height="30" rx="6" fill="#f6dcb8" strokeWidth="4"/>)}
    </g>
    <rect x="470" y="350" width="180" height="180" rx="12"/>
    <path d="M100 850Q120 975 360 978Q600 975 620 850" fill={foam}/>
    <ellipse cx="360" cy="850" rx="260" ry="42" fill={sky}/>
    <ellipse cx="360" cy="854" rx="24" ry="9" fill={ink}/>
    <rect x="490" y="814" width="84" height="40" rx="16" fill="#ffd3e6"/>
    <path d="M60 420H280Q320 420 320 460V490" strokeWidth="28"/><path d="M60 420H280Q320 420 320 460V490" stroke={sky} strokeWidth="14"/>
    {[-12, 0, 12].map(dx => <path key={dx} d={`M${320+dx} 505V800`} stroke="#7fd0e0" strokeWidth="6" strokeDasharray="22 30" strokeDashoffset={-time*200-dx*3}/>)}
    <Arm from={[70, 680]} to={[290+rub, 770]}/>
    <Arm from={[650, 690]} to={[352-rub, 786]}/>
    {[[150, 712], [215, 738], [560, 720], [490, 742], [420, 766]].map(([x, y], i) => {
      const f = ease((p-.35-.06*i)*3);
      return <path key={i} d={tear} fill={lime} strokeWidth="4" opacity={1-ease((f-.8)*5)}
        transform={`translate(${mix(x, 360, f)} ${mix(y, 852, f)}) scale(${.6-.25*f})`}/>;
    })}
    {[[262, 730, 18], [310, 712, 22], [370, 728, 16], [392, 770, 20], [240, 780, 13], [330, 752, 12], [290, 812, 15], [410, 812, 12]].map(([x, y, r], i) =>
      <circle key={i} cx={x+5*Math.sin(time*3+i)} cy={y-130*pop} r={r*suds*(1-pop)} fill={foam} strokeWidth="4" opacity={1-pop}/>)}
    <Stars pts={[[200, 640], [440, 640]]} s={blinds} time={time}/>
  </g>;
}

// lime-sun 5: hat and sleeves cover the skin; rays bounce, the missed drop stays shaded.
function Cover({ time, p }: Beat) {
  const hat = ease((p-.05)*4);
  const sleeve = ease((p-.25)*2.5);
  const shade = ease((sleeve-.7)*8);
  const sx = 596, sy = 410;
  const hits: [number, number, number][] = [[476, 562, hat], [458, 774, shade], [428, 802, ease((sleeve-.2)*8)]];
  return <g>
    <g transform={`translate(${sx} ${sy})`}><Sun time={time} r={44}/></g>
    <g transform={at(330, 700, .8)}>
      <Pup time={time} mood={shade > .5 ? 'happy' : 'curious'} tilt={3*Math.sin(time*2)} shirt={ease(sleeve*3)} face={hat > 0 &&
        <g opacity={hat} transform={`translate(0 ${-160*(1-hat)})`} fill={wood}>
          <path d="M250 468Q255 360 357 355Q459 360 464 468Z"/>
          <path d="M258 446Q357 428 456 446" stroke="#ff9f97" strokeWidth="14"/>
          <ellipse cx="357" cy="470" rx="200" ry="30"/>
        </g>}>
        <Arm from={shoulderL} to={[130, 700]} sleeve={sleeve}/>
        <Arm from={shoulderR} to={[560, 700]} sleeve={sleeve}>
          <path d={tear} fill={lime} strokeWidth="4" transform="translate(517 736) scale(.7)"/>
          <circle cx="517" cy="738" r={22+4*Math.sin(time*8)} stroke={itchy} strokeWidth="5" opacity={1-shade}/>
        </Arm>
      </Pup>
    </g>
    {hits.map(([x, y, b], i) => {
      const k = 60/Math.hypot(x-sx, y-sy);
      return <g key={i}>
        <path d={`M${sx+(x-sx)*k} ${sy+(y-sy)*k}L${x} ${y}`} stroke={ray} strokeWidth="6" strokeDasharray="18 16" strokeDashoffset={-time*80}/>
        {b > 0 && <path d={`M${x} ${y}l${-14} ${-38}`} stroke={ray} strokeWidth="6" opacity={b} pathLength="1" strokeDasharray={`${b} 1`}/>}
      </g>;
    })}
    <Stars pts={[[150, 560]]} s={shade} time={time}/>
  </g>;
}

// lime-sun 6: sniffing a clean, normal paw with a lime drink in hand.
function Fresh({ time, p }: Beat) {
  const sniff = ease((p-.1)*4);
  const joy = ease((p-.3)*3);
  return <g>
    <g transform="translate(128 418)"><Sun time={time}/></g>
    <g transform={at(370, 700, .8)}>
      <Pup time={time} mood={joy > .4 ? 'happy' : 'curious'} tilt={-4*sniff+2*Math.sin(time*7)*sniff}>
        <path d="M190 742H282L272 884H200Z" fill={foam}/>
        <rect x="200" y="778" width="72" height="102" fill={lime} stroke="none" opacity=".85"/>
        <path d="M190 742H282L272 884H200Z"/>
        <path d="M250 742L276 676" stroke="#ff9f97" strokeWidth="9"/>
        <g transform="translate(282 744) scale(.55)"><LimeHalf/></g>
        <Arm from={shoulderL} to={[244, 846]}/>
        <Arm from={shoulderR} to={[mix(470, 440, sniff), mix(880, 694, sniff)]}/>
      </Pup>
    </g>
    {[0, 1, 2].map(i => {
      const f = (time*.6+i/3)%1;
      return <path key={i} opacity={sniff*Math.sin(Math.PI*f)} stroke={pith} strokeWidth="6"
        transform={`translate(${500+45*i+30*f} ${700-220*f})`} d="M0 0q-14 -14 0 -28t0 -28"/>;
    })}
    <Stars pts={[[470, 760], [600, 520]]} s={joy} time={time}/>
    {joy > 0 && [[610, 660], [560, 430]].map(([x, y], i) => <path key={i} d={heart} fill="#ffad92" strokeWidth="5"
      transform={`translate(${x} ${y-30*joy+8*Math.sin(time*4+i)}) scale(${joy*(i ? .6 : .85)})`}/>)}
  </g>;
}

const scenes: Record<string, ((beat: Beat) => ReactNode)[]> = {
  'nail-eyes': [Blame, Rub, Thin, Wash, Patch, Innocent],
  'lime-sun': [Squeeze, Later, Reaction, Rinse, Cover, Fresh],
};

export function Clues({ camera, step, time, p }: { camera: string; step: number; time: number; p: number }) {
  const Scene = scenes[camera]?.[step-1];
  return Scene ? <Scene time={time} p={p}/> : null;
}
