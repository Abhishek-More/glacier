import type { ReactNode } from 'react';
import { ease } from './Barrier';
import { PuppyHead } from './Vanity';

const ink = '#492d25';
const fur = '#fffefa';
const sting = '#e0503f';
const lilac = '#dbcbf8';
const leaf = '#8ab475';
const orange = '#ffa563';
const gold = '#ffca60';
const skin = '#c98d64';
const melanin = '#7a4a33';
const rainbow = ['#ff8a80', '#ffd166', '#7fd0a0', '#8ab4f8'];
const arm = 'M251 761Q201 778 226 817Q245 849 307 819Q336 795 306 783';
const lift = 'M497 819Q553 760 523 704Q496 660 460 683Q431 701 459 737L449 765';
const cloud = 'M-70 20Q-92 -10 -60 -24Q-56 -60 -14 -52Q10 -80 44 -56Q84 -58 76 -20Q98 4 70 22Z';
const heart = 'M0 20C-78 -24 -17 -57 0 -30C17 -57 78 -24 0 20';
const shield = 'M0 -38L32 -26Q32 18 0 38Q-32 18 -32 -26Z';
const check = 'M-14 0L-4 11L16 -13';

type Mood = 'worried' | 'happy' | 'curious' | 'surprised';
type Beat = { time: number; p: number };

// Places the native 720x1280 puppy (centre 357,643) at x,y with scale s.
const at = (x: number, y: number, s: number) => `translate(${x} ${y}) scale(${s}) translate(-357 -643)`;
const polar = (r: number, deg: number) => `${r*Math.sin(deg*Math.PI/180)} ${-r*Math.cos(deg*Math.PI/180)}`;
const lerp = (a: number, b: number, t: number) => a+(b-a)*t;
const hump = (x: number) => Math.sin(Math.PI*Math.min(1, Math.max(0, x)));

function Pup({ time, mood, tilt = 0, hug = 0, arms = true, face, hold, children }: {
  time: number; mood: Mood; tilt?: number; hug?: number; arms?: boolean; face?: ReactNode; hold?: ReactNode; children?: ReactNode;
}) {
  return <g fill={fur}>
    <ellipse cx="357" cy="956" rx="234" ry="26" fill="#f4e5d0" stroke="none"/>
    <path transform={`rotate(${Math.sin(time*10)*(mood === 'happy' ? 24 : 8)} 489 894)`} d="M468 847Q523 802 551 843Q585 886 497 913"/>
    <path d="M234 721C184 780 183 898 251 922Q353 955 467 918C525 898 533 777 478 722"/>
    <g transform={`translate(0 ${Math.sin(time*4)*4})`}>
      <PuppyHead time={time} tilt={tilt} mood={mood}/>
      {face && <g transform={`rotate(${tilt} 357 709)`}>{face}</g>}
    </g>
    <path d="M196 837Q169 829 179 863Q193 937 227 950Q277 969 285 919Q291 881 248 854"/>
    <path d="M469 849Q532 816 539 855C546 890 499 962 461 955Q412 943 436 889"/>
    {hold}
    {arms && [1, -1].map(side => <path key={side} transform={`translate(${side < 0 ? 714 : 0} 0) scale(${side} 1) translate(${42*hug} ${-14*hug})`} d={arm}/>)}
    {children}
  </g>;
}

function Words({ lines, y = 0, size = 24 }: { lines: string[]; y?: number; size?: number }) {
  return <g fill={ink} stroke="none" fontSize={size}>
    {lines.map((w, i) => <text key={w} y={y+size*1.25*(i-(lines.length-1)/2)}>{w}</text>)}
  </g>;
}

function Jar({ lines, tint }: { lines: string[]; tint: string }) {
  return <g>
    <rect x="-86" y="-120" width="172" height="46" rx="14" fill={orange}/>
    <path d="M-92 -74H92Q108 -74 108 -56V80Q108 104 84 104H-84Q-108 104 -108 80V-56Q-108 -74 -92 -74Z" fill={tint}/>
    <rect x="-84" y="-42" width="168" height="104" rx="16" fill={fur} strokeWidth="5"/>
    <Words lines={lines} y={18}/>
  </g>;
}

function Lens({ r, tint = '#b9a4dd' }: { r: number; tint?: string }) {
  const reach = r*.72+Math.min(r*.73, 90);
  const handle = `M${r*.72} ${r*.72}L${reach} ${reach}`;
  return <g>
    <path d={handle} strokeWidth="26"/><path d={handle} stroke={tint} strokeWidth="13"/>
    <circle r={r} fill="#e6f7fa" fillOpacity=".4" strokeWidth={Math.max(7, r*.06)}/>
    <path d={`M${-r*.62} ${-r*.18}Q${-r*.56} ${-r*.56} ${-r*.18} ${-r*.64}`} stroke={fur} strokeWidth={Math.max(6, r*.07)}/>
  </g>;
}

function SunBall({ x, y, r, time, glow = 1 }: { x: number; y: number; r: number; time: number; glow?: number }) {
  return <g transform={`translate(${x} ${y})`}>
    <g transform={`rotate(${time*20})`} opacity={glow}>
      {[0, 45, 90, 135, 180, 225, 270, 315].map(a => <path key={a} d={`M${polar(r+10, a)}L${polar(r+24, a)}`} stroke="#f5a623" strokeWidth="7"/>)}
    </g>
    <circle r={r} fill={gold}/>
    <g fill={ink} stroke="none"><circle cx={-r*.3} cy={-r*.1} r="4.5"/><circle cx={r*.3} cy={-r*.1} r="4.5"/></g>
    <path d={`M${-r*.22} ${r*.22}Q0 ${r*.42} ${r*.22} ${r*.22}`} strokeWidth="5"/>
  </g>;
}

// Red irritation on both cheeks, in head coordinates.
function Sting({ s, time }: { s: number; time: number }) {
  return s > 0 ? <g opacity={s*(.75+.25*Math.sin(time*12))}>
    {[[254, 671], [470, 657]].map(([x, y]) => <g key={x} transform={`translate(${x} ${y})`}>
      <ellipse rx="40" ry="25" fill="#ff8f84" stroke="none"/>
      <path d="M-27 2l9 -9l9 9l9 -9l9 9l9 -9" stroke={sting} strokeWidth="4.5"/>
    </g>)}
  </g> : null;
}

// Dark patch on the left cheek, in head coordinates; the crown is its "promotion".
function Patch({ dark, crown = 0, fall = 0 }: { dark: number; crown?: number; fall?: number }) {
  return <g>
    <path d="M204 670Q200 644 232 646Q258 638 270 660Q278 690 244 696Q208 700 204 670Z" fill="#a8704f" stroke="none" opacity={.15+.6*dark}/>
    {crown > 0 && <path opacity={1-ease((fall-.75)*4)} transform={`translate(${236-60*fall} ${632+220*fall*fall}) rotate(${-160*fall}) scale(${crown})`} d="M-20 8L-23 -15L-10 -2L0 -19L10 -2L23 -15L20 8Z" fill={gold} strokeWidth="4.5"/>}
  </g>;
}

function Stars({ s, spots, time }: { s: number; spots: number[][]; time: number }) {
  return s > 0 ? <>{spots.map(([x, y], i) => <use key={i} href="#star" transform={`translate(${x} ${y+6*Math.sin(time*5+i)}) scale(${s*(.7+.2*Math.sin(time*6+i))})`}/>)}</> : null;
}

// Moving dashes along a path read as light travelling.
function Ray({ d, color, time, show = 1, width = 8 }: { d: string; color: string; time: number; show?: number; width?: number }) {
  return <path d={d} stroke={color} strokeWidth={width} pathLength={1} strokeDasharray=".12 .05" strokeDashoffset={-time*.5} opacity={show}/>;
}

// hidden-scent 1: unscented jar smells of nothing, then the cheeks sting.
function Sniff({ time, p }: Beat) {
  const sniff = hump(p/.45);
  const s = ease((p-.45)*4);
  return <g>
    <g transform={at(320, 690, .9)}>
      <Pup time={time} mood={p < .45 ? 'curious' : 'worried'} tilt={-5*sniff+3*s*Math.sin(time*25)} face={<Sting s={s} time={time}/>}/>
    </g>
    {sniff > .02 && [0, 1, 2].map(k => <path key={k} d={`M556 ${752+12*k}Q450 ${640+14*k} 344 ${680+8*k}`} stroke="#c9b8e8" strokeWidth="6" strokeDasharray="3 18" strokeDashoffset={-time*70} opacity={sniff}/>)}
    <g transform={`translate(575 ${835+3*Math.sin(time*3)}) scale(.6)`}><Jar lines={['UNSCENTED']} tint="#ffd9e0"/></g>
  </g>;
}

// hidden-scent 2: close-up; a masked fragrance molecule smothers the base smell.
function Mask({ time, p }: Beat) {
  const enter = ease(p*2.2);
  const wrap = ease((p-.42)*3);
  const stink = 1-ease((p-.5)*3);
  return <g>
    <g transform="translate(360 600)">
      <Lens r={230} tint="#ffb3a7"/>
      <path d="M-180 120Q-90 84 0 120Q90 156 180 120" stroke="#f3d9c2" strokeWidth="8"/>
      <g transform={`translate(-20 ${30+6*Math.sin(time*3)})`}>
        {stink > 0 && [-60, 0, 60].map((x, i) => <path key={i} opacity={stink*(1-((time*.9+i*.33)%1))} transform={`translate(${x} ${-80-40*((time*.9+i*.33)%1)})`} d="M0 0q14 -14 0 -28q-14 -14 0 -28" stroke="#8fbf5e" strokeWidth="7"/>)}
        <path d={cloud} transform="scale(1.5)" fill="#b6d98f"/>
        <g fill={ink} stroke="none"><circle cx="-24" cy="-4" r="6"/><circle cx="24" cy="-4" r="6"/></g>
        <path d={`M-16 ${22-8*wrap}Q0 ${12+10*wrap} 16 ${22-8*wrap}`} strokeWidth="5"/>
        {wrap > 0 && <ellipse rx={30+130*wrap} ry={24+86*wrap} fill="#ffc2d1" fillOpacity=".7" strokeWidth="5" strokeDasharray="14 12"/>}
      </g>
      <g opacity={ease(p*5)} transform={`translate(${lerp(250, 30, enter)} ${lerp(-120, -70, enter)+5*Math.sin(time*5)}) rotate(${-14*(1-enter)})`}>
        <path d="M-40 -28L-62 -50M40 -28L62 -50" strokeWidth="8"/>
        <circle cx="-62" cy="-50" r="22" fill="#ff9fb8"/><circle cx="62" cy="-50" r="22" fill="#ff9fb8"/>
        <circle r="48" fill="#ff9fb8"/>
        <path d="M-44 -8Q0 -26 44 -8Q42 14 20 12Q0 4 -20 12Q-42 14 -44 -8Z" fill={ink} stroke="none"/>
        <path d="M44 -6l22 -10M44 -4l20 10" strokeWidth="5"/>
        <g fill={fur} stroke="none"><circle cx="-18" cy="-2" r="6"/><circle cx="18" cy="-2" r="6"/></g>
        <path d="M-12 22Q0 32 12 22" strokeWidth="5"/>
      </g>
      <Stars s={ease((p-.75)*5)} spots={[[-150, -130], [150, -150]]} time={time}/>
    </g>
    <g transform={at(170, 880, .3)}><Pup time={time} mood={wrap > .5 ? 'surprised' : 'curious'} tilt={-6}/></g>
  </g>;
}

// hidden-scent 3: a cute label leaf lifts and scent puffs escape.
function Leafy({ time, p }: Beat) {
  const open = ease((p-.28)*3);
  const ends = [[450, 560], [540, 690], [600, 600]];
  return <g>
    <rect x="252" y="344" width="96" height="28" rx="10" fill={orange}/>
    <rect x="222" y="350" width="34" height="14" rx="5" fill={orange}/>
    <rect x="272" y="372" width="56" height="74" rx="8" fill={orange}/>
    <rect x="170" y="444" width="260" height="472" rx="60" fill="#d7ecc8"/>
    <rect x="200" y="560" width="200" height="286" rx="24" fill={fur}/>
    {[0, 1, 2].map(k => {
      const t = ease((p-.4-.1*k)*2.2);
      if (open < .2) return null;
      const [ex, ey] = ends[k];
      return <g key={k} transform={`translate(${lerp(280+20*k, ex, t)+10*Math.sin(time*3+k)} ${lerp(720, ey, t)}) scale(${.35+.45*t})`}>
        <path d={cloud} fill={lilac}/>
        <path d="M-18 -4Q-4 -20 10 -8Q18 4 2 8" strokeWidth="6"/>
      </g>;
    })}
    <g transform={`translate(300 812) rotate(${-82*open+6*Math.sin(time*3)*(1-open)})`}>
      <path d="M0 0Q-74 -64 0 -210Q74 -64 0 0Z" fill={leaf}/>
      <path d="M0 -16V-176" strokeWidth="5"/>
      <g fill={ink} stroke="none"><circle cx="-20" cy="-110" r="5"/><circle cx="20" cy="-110" r="5"/></g>
      <path d={open > .5 ? 'M-10 -84Q0 -92 10 -84' : 'M-10 -90Q0 -80 10 -90'} strokeWidth="4.5"/>
    </g>
    <g transform={at(560, 870, .34)}><Pup time={time} mood={p > .6 ? 'surprised' : 'curious'} tilt={-8*open}/></g>
  </g>;
}

// hidden-scent 4: swap the unscented jar for fragrance free and read the label.
function Swap({ time, p }: Beat) {
  const out = ease(p*3);
  const inn = ease((p-.18)*3);
  const scan = ease((p-.5)*3);
  const pop = ease((p-.78)*5);
  return <g>
    <g opacity={1-out} transform={`translate(${360-460*out} ${560}) rotate(${-20*out}) scale(1.15)`}><Jar lines={['UNSCENTED']} tint="#ffd9e0"/></g>
    <g transform={`translate(${360+420*(1-inn)} ${560+4*Math.sin(time*3)}) rotate(${16*(1-inn)}) scale(1.2)`}>
      <Jar lines={['FRAGRANCE', 'FREE']} tint="#cfe7f5"/>
      {scan > 0 && scan < 1 && <g transform={`translate(${-70+140*scan} ${22+10*Math.sin(time*8)})`} opacity={hump(scan*1.05)}><Lens r={38}/></g>}
    </g>
    <Stars s={pop} spots={[[176, 470], [548, 456], [580, 620]]} time={time}/>
    <g transform={at(360, 862, .4)}><Pup time={time} mood={pop > .3 ? 'happy' : 'curious'} tilt={6*Math.sin(time*2)}/></g>
  </g>;
}

// hidden-scent 5: scan the ingredients, flag a past trigger, shelve the bottle.
function Shelf({ time, p }: Beat) {
  const scan = ease(p/.5);
  const flag = ease((p-.3)*6);
  const strike = ease((p-.38)*5);
  const hop = ease((p-.52)*2.4);
  const widths = [240, 190, 250, 170, 220, 150];
  return <g>
    <rect x="90" y="440" width="320" height="400" rx="24" fill={fur}/>
    <text x="250" y="494" fontSize="26" fill={ink} stroke="none">INGREDIENTS</text>
    {widths.map((w, i) => <rect key={i} x="120" y={526+50*i} width={w} height="18" rx="9" stroke="none" fill={i === 3 ? (flag > .5 ? '#ff8f84' : '#ead8c6') : '#ead8c6'}/>)}
    {strike > 0 && <path d="M108 685H306" stroke={sting} strokeWidth="8" pathLength={1} strokeDasharray={`${strike} 1`}/>}
    {scan < 1 && <g transform={`translate(${250+40*Math.sin(time*2.4)} ${520+250*scan})`}><Lens r={56}/></g>}
    <rect x="450" y="480" width="214" height="20" rx="6" fill="#e8c7a0"/>
    <path d="M478 500L478 530L506 500M636 500L636 530L608 500" strokeWidth="6"/>
    <g transform={`translate(560 ${lerp(900, 480, hop)-170*hump(hop)}) rotate(${24*hump(hop)})`}>
      <rect x="-14" y="-150" width="28" height="26" rx="6" fill={orange}/>
      <rect x="-50" y="-126" width="100" height="126" rx="26" fill="#ffd9e0"/>
      <rect x="-34" y="-96" width="68" height="62" rx="12" fill={fur} strokeWidth="5"/>
      <g opacity={flag}><circle cy="-65" r="17" fill={sting} strokeWidth="4"/><path d="M0 -74V-64M0 -56V-56" stroke={fur} strokeWidth="6"/></g>
    </g>
    <g transform={at(200, 905, .25)}><Pup time={time} mood={hop > .9 ? 'happy' : flag > .5 ? 'surprised' : 'curious'} tilt={10*hop}/></g>
  </g>;
}

// hidden-scent 6: calm cheeks, a sniff of nothing, hugging the right jar.
function Calm({ time, p }: Beat) {
  const sniff = hump((p-.1)/.4);
  const love = ease((p-.5)*3);
  return <g>
    <g transform={at(357, 690, .9)}>
      <Pup time={time} mood={p > .5 ? 'happy' : 'curious'} hug={1} tilt={4*Math.sin(time*2)} face={<>
        <Sting s={1-ease(p*4)} time={time}/>
        {sniff > .02 && [0, 1].map(k => <path key={k} d={`M${410+24*k} 770Q${480+20*k} 700 378 ${650+8*k}`} stroke="#c9b8e8" strokeWidth="6" strokeDasharray="3 16" strokeDashoffset={-time*60} opacity={sniff}/>)}
      </>} hold={<g transform="translate(357 838) scale(.6)"><Jar lines={['FRAGRANCE', 'FREE']} tint="#cfe7f5"/></g>}/>
    </g>
    {love > 0 && [[120, 520], [600, 470], [560, 600]].map(([x, y], i) => <path key={i} d={heart} fill="#ffad92" strokeWidth="5" transform={`translate(${x} ${y-40*love+8*Math.sin(time*4+i)}) scale(${love*(i ? .7 : 1)})`}/>)}
  </g>;
}

// tinted-spf 1: three suns, daily sunscreen, the patch still darkens and earns a crown.
function Days({ time, p }: Beat) {
  const cyc = Math.min(p*3, 2.999);
  const frac = cyc%1;
  const dark = Math.min(1, (Math.floor(cyc)+ease(frac*2.5))/3);
  const crown = ease((p-.82)*6);
  return <g>
    <SunBall x={90+540*frac} y={430-40*Math.sin(Math.PI*frac)} r={36} time={time}/>
    <g transform={at(360, 690, .88)}>
      <Pup time={time} mood="worried" tilt={-6*crown} face={<>
        <ellipse cx="470" cy="657" rx="38" ry="18" fill={fur} stroke="none" opacity={.9*hump(frac/.3)}/>
        <Patch dark={dark} crown={crown*(1+.25*hump((p-.82)*6))}/>
      </>}/>
    </g>
    {/* one tally per day of sunscreen */}
    {[0, 1, 2].map(k => cyc+.9 > k && <path key={k} d={`M${604+28*k} 984V${984-30*Math.min(1, cyc+.9-k)}`} strokeWidth="7"/>)}
  </g>;
}

// Diagonal zigzag between two points.
function zig(x0: number, y0: number, x1: number, y1: number, n: number, a: number) {
  const dx = x1-x0, dy = y1-y0, l = Math.hypot(dx, dy);
  let d = `M${x0} ${y0}`;
  for (let i = 1; i <= n; i++) {
    const s = i === n ? 0 : i%2 ? a : -a;
    d += `L${x0+dx*i/n-dy/l*s} ${y0+dy*i/n+dx/l*s}`;
  }
  return d;
}

// tinted-spf 2: close-up; visible light slips through a clear film and pigment builds.
function Visible({ time, p }: Beat) {
  const show = ease(p*4);
  const dots = [[400, 712], [452, 696], [508, 734], [356, 742], [548, 704], [470, 752], [318, 708]];
  const blink = ease(Math.abs(((time+.3)%2.4)-1.2)*12);
  return <g>
    <SunBall x={130} y={420} r={48} time={time}/>
    <g transform="translate(586 440)">
      <path d="M-62 0Q0 -48 62 0Q0 48 -62 0Z" fill={fur} transform={`scale(1 ${.15+.85*blink})`}/>
      <circle r={22*blink} fill="#8ab4f8" strokeWidth="5"/><circle r={9*blink} fill={ink} stroke="none"/>
    </g>
    <path d="M60 650H660V930Q660 960 630 960H90Q60 960 60 930Z" fill="#efc0a0"/>
    <path d="M60 650H660V770Q600 800 540 770Q480 742 420 772Q360 800 300 772Q240 742 180 772Q120 800 60 770Z" fill={skin}/>
    <rect x="52" y="618" width="616" height="32" rx="12" fill="#eef7fb" fillOpacity=".9"/>
    <Ray d={zig(190, 470, 320, 618, 9, 12)+zig(320, 618, 450, 470, 9, 12).replace('M', 'L')} color="#9b7fd6" time={time} show={show} width={7}/>
    {rainbow.map((c, i) => <Ray key={c} d={`M${200+22*i} 462L${450+22*i} 780`} color={c} time={time} show={ease((p-.1)*4)}/>)}
    {dots.map(([x, y], i) => {
      const g = ease((p-.25-.07*i)*4);
      return <circle key={i} cx={x} cy={y} r={5+11*g} fill={melanin} stroke="none" opacity={.25+.75*g}/>;
    })}
    <Stars s={ease((p-.3)*4)*.6} spots={[[490, 782]]} time={time}/>
  </g>;
}

// tinted-spf 3: matching the shade is easy; a plain tint still lets the light through.
function Shade({ time, p }: Beat) {
  const fan = [[95, 520, -15], [145, 505, 0], [195, 520, 15]];
  const tones = ['#c98d64', '#ffc690', '#fff3e2'];
  const cheek = [250, 715];
  const dab = ease((p-.5)*5);
  const zip = ease((p-.62)*5);
  const hit = ease((p-.78)*5);
  const ray = 'M612 412L322 714';
  return <g>
    <SunBall x={612} y={412} r={36} time={time}/>
    <g transform={at(420, 690, .82)}>
      <Pup time={time} mood={hit > .3 ? 'surprised' : p > .45 ? 'happy' : 'curious'} tilt={-4*Math.sin(time*2)} face={<>
        <Patch dark={.6+.35*hit}/>
        <ellipse cx="240" cy="670" rx="48" ry="32" fill="#ffe6cc" stroke="none" opacity={.75*dab}/>
      </>}/>
    </g>
    {tones.map((c, i) => {
      const t = i < 2 ? hump((p-.18*i)/.18) : ease((p-.36)/.09)*(1-ease((p-.55)*6));
      const [fx, fy, r] = fan[i];
      return <g key={c} transform={`translate(${lerp(fx, cheek[0], t)} ${lerp(fy, cheek[1], t)}) rotate(${r*(1-t)})`}>
        <rect x="-34" y="-52" width="68" height="104" rx="12" fill={c}/>
        {i < 2 && <path d="M-12 -12L12 12M12 -12L-12 12" stroke={sting} strokeWidth="6" opacity={ease((t-.7)*5)}/>}
        {i === 2 && <path d={check} stroke="#5bb56a" strokeWidth="8" opacity={ease((p-.44)*8)}/>}
      </g>;
    })}
    {zip > 0 && [-8, 0, 8].map((o, i) => <path key={o} d={ray} transform={`translate(${o} ${o})`} stroke={rainbow[i]} strokeWidth="7" pathLength={1} strokeDasharray={`${zip} 1`} opacity={1-ease((p-.9)*8)}/>)}
    <Stars s={hump(hit*1.2)} spots={[[322, 714]]} time={time}/>
  </g>;
}

// tinted-spf 4: close-up; iron oxide particles link into a shield and bounce visible light.
function Oxides({ time, p }: Beat) {
  const link = ease(p*2.2-.1);
  const rays = ease((p-.42)*4);
  const tones = ['#c8643b', '#e0a040', '#b5523a'];
  return <g>
    <clipPath id="labels-lens"><circle cx="360" cy="610" r="250"/></clipPath>
    <g clipPath="url(#labels-lens)">
      <rect x="100" y="350" width="520" height="520" fill="#eaf6fb" stroke="none"/>
      <rect x="100" y="600" width="520" height="80" fill="#ffe2c8" stroke="none"/>
      <rect x="100" y="680" width="520" height="200" fill={skin} stroke="none"/>
      {[[220, 760], [330, 800], [460, 770], [540, 820]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r="8" fill={melanin} stroke="none" opacity=".5"/>)}
      {[0, 1, 2, 3].map(k => <Ray key={k} d={`M${150+110*k} 360L${210+110*k} 604L${270+110*k} 360`} color={rainbow[k]} time={time+k*.3} show={rays}/>)}
      {link > .2 && <path d="M140 640H572" strokeWidth="6" strokeDasharray="20 52" strokeDashoffset="-26" opacity={link}/>}
      {Array.from({ length: 7 }, (_, i) => {
        const x = lerp(140+72*i+46*Math.sin(i*2.3), 140+72*i, link);
        const y = lerp(640+60*Math.cos(i*1.7), 640, link)+4*Math.sin(time*4+i);
        return <g key={i} transform={`translate(${x} ${y}) rotate(${(1-link)*40*Math.sin(time*2+i)})`}>
          <path d="M-26 0L-13 -23H13L26 0L13 23H-13Z" fill={tones[i%3]} strokeWidth="5"/>
          <g fill={ink} stroke="none"><circle cx="-7" cy="-3" r="3.2"/><circle cx="7" cy="-3" r="3.2"/></g>
          <path d="M-6 7Q0 12 6 7" strokeWidth="3.5"/>
        </g>;
      })}
      <Stars s={ease((p-.7)*5)*.6} spots={[[230, 430], [480, 420]]} time={time}/>
    </g>
    <g transform="translate(360 610)"><Lens r={250} tint={orange}/></g>
  </g>;
}

// tinted-spf 5: back of the tinted tube, three boxes tick in turn.
function Checks({ time, p }: Beat) {
  const ticks = [0, 1, 2].map(i => ease((p-.12-.24*i)*5));
  return <g>
    <g transform={`rotate(${3*Math.sin(time*2)} 300 650)`}>
      <rect x="140" y="346" width="320" height="34" rx="8" fill="#e8b28c"/>
      <path d="M180 352V374M220 352V374M260 352V374M300 352V374M340 352V374M380 352V374M420 352V374" strokeWidth="4"/>
      <path d="M150 392Q150 378 168 378H432Q450 378 450 392L424 850Q422 866 406 866H194Q178 866 176 850Z" fill="#f3c9a8"/>
      <rect x="214" y="866" width="172" height="80" rx="16" fill={orange}/>
      <rect x="188" y="420" width="224" height="396" rx="22" fill={fur}/>
      <text x="291" y="466" fontSize="24" fill={ink} stroke="none">IRON OXIDES</text>
      <use href="#star" transform={`translate(390 456) scale(${.4+.08*Math.sin(time*5)})`}/>
      {[0, 1, 2].map(i => {
        const y = 548+100*i;
        return <g key={i}>
          <rect x="210" y={y-22} width="44" height="44" rx="9" fill="#fff1e4" strokeWidth="5"/>
          {ticks[i] > 0 && <path d={check} transform={`translate(232 ${y})`} stroke="#5bb56a" strokeWidth="8" pathLength={1} strokeDasharray={`${ticks[i]} 1`}/>}
          <g transform={`translate(332 ${y}) scale(${1+.15*hump(ticks[i])})`}>
            {i === 0 && <path d={shield} fill="#cde6f7" strokeWidth="5"/>}
            {i === 1 && <use href="#water" transform="translate(0 6) scale(.62)"/>}
            {i === 2 && <Words lines={['SPF 30+']} y={10} size={30}/>}
          </g>
        </g>;
      })}
    </g>
    <g transform={at(560, 860, .36)}><Pup time={time} mood={ticks[2] > .9 ? 'happy' : 'curious'} tilt={-8}/></g>
  </g>;
}

// tinted-spf 6: tinted sunscreen dabbed on, the patch softens a little, the crown tumbles.
function Demoted({ time, p }: Beat) {
  const dab = 1-ease((p-.38)*5);
  const fall = ease((p-.42)*2.2);
  return <g>
    <SunBall x={590} y={410} r={40} time={time} glow={.6}/>
    <g transform={at(357, 690, .9)}>
      <Pup time={time} mood={fall > .6 ? 'happy' : 'curious'} tilt={-4+3*Math.sin(time*2)} arms={false} face={<>
        <Patch dark={.9-.35*ease((p-.2)*2)} crown={1} fall={fall}/>
        <ellipse cx="240" cy="670" rx="50" ry="32" fill="#f3c9a8" stroke="none" opacity={.45*ease(p*3)}/>
      </>}>
        <path transform="translate(714 0) scale(-1 1)" d={arm}/>
        <path transform={`translate(714 0) scale(-1 1) translate(${-6*dab} ${(1-dab)*90+8*Math.sin(time*11)*dab})`} d={lift}/>
      </Pup>
    </g>
  </g>;
}

const scenes: Record<string, ((beat: Beat) => ReactNode)[]> = {
  'hidden-scent': [Sniff, Mask, Leafy, Swap, Shelf, Calm],
  'tinted-spf': [Days, Visible, Shade, Oxides, Checks, Demoted],
};

export function Labels({ camera, step, time, p }: { camera: string; step: number; time: number; p: number }) {
  const Scene = scenes[camera]?.[step-1];
  return Scene ? <Scene time={time} p={p}/> : null;
}
