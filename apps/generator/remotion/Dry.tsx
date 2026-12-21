import type { ReactNode } from 'react';
import { ease } from './Barrier';
import { PuppyHead } from './Vanity';

const ink = '#492d25';
const fur = '#fffefa';
const rose = '#ff9f97';
const blush = '#ffb3a7';
const tongue = '#ff7f7a';
const crack = '#d66a31';
const hot = '#ff8a65';
const sky = '#c9e4f5';
const arm = 'M251 761Q201 778 226 817Q245 849 307 819Q336 795 306 783';
const lift = 'M497 819Q553 760 523 704Q496 660 460 683Q431 701 459 737L449 765';
const cloud = 'M-70 20Q-92 -10 -60 -24Q-56 -60 -14 -52Q10 -80 44 -56Q84 -58 76 -20Q98 4 70 22Z';
const heart = 'M0 20C-78 -24 -17 -57 0 -30C17 -57 78 -24 0 20';

type Mood = 'worried' | 'happy' | 'curious' | 'surprised';
type Beat = { time: number; p: number };

// Places the native 720x1280 puppy (centre 357,643) at x,y with scale s.
const at = (x: number, y: number, s: number) => `translate(${x} ${y}) scale(${s}) translate(-357 -643)`;
const polar = (r: number, deg: number) => `${r*Math.sin(deg*Math.PI/180)} ${-r*Math.cos(deg*Math.PI/180)}`;
const arc = (r: number, a0: number, a1: number) => `M${polar(r, a0)}A${r} ${r} 0 0 1 ${polar(r, a1)}`;
const wedge = (r: number, a0: number, a1: number) => `M0 0L${polar(r, a0)}A${r} ${r} 0 ${a1-a0 > 180 ? 1 : 0} 1 ${polar(r, a1)}Z`;

function Pup({ time, mood, tilt = 0, damp = 0, hug = 0, pace = 4, arms = true, face, children }: {
  time: number; mood: Mood; tilt?: number; damp?: number; hug?: number; pace?: number; arms?: boolean; face?: ReactNode; children?: ReactNode;
}) {
  return <g fill={fur}>
    <ellipse cx="357" cy="956" rx="234" ry="26" fill="#f4e5d0" stroke="none"/>
    <path transform={`rotate(${Math.sin(time*10)*(mood === 'happy' ? 24 : 8)} 489 894)`} d="M468 847Q523 802 551 843Q585 886 497 913"/>
    <path d="M234 721C184 780 183 898 251 922Q353 955 467 918C525 898 533 777 478 722"/>
    <g transform={`translate(0 ${Math.sin(time*pace)*4})`}>
      <PuppyHead time={time} tilt={tilt} mood={mood} damp={damp}/>
      {face && <g transform={`rotate(${tilt} 357 709)`}>{face}</g>}
    </g>
    <path d="M196 837Q169 829 179 863Q193 937 227 950Q277 969 285 919Q291 881 248 854"/>
    <path d="M469 849Q532 816 539 855C546 890 499 962 461 955Q412 943 436 889"/>
    {/* hug slides both resting paws across the chest */}
    {arms && [1, -1].map(side => <path key={side} transform={`translate(${side < 0 ? 714 : 0} 0) scale(${side} 1) translate(${42*hug} ${-14*hug})`} d={arm}/>)}
    {children}
  </g>;
}

function Lips({ cracks = 0, gloss = 0 }: { cracks?: number; gloss?: number }) {
  return <g>
    <path d="M-120 0Q-80 -58 -34 -36Q0 -20 34 -36Q80 -58 120 0Q60 26 0 22Q-60 26 -120 0Z" fill={rose}/>
    <path d="M-120 0Q-60 26 0 22Q60 26 120 0Q86 76 0 80Q-86 76 -120 0Z" fill={blush}/>
    {['M-64 -30l6 14l-5 12', 'M6 36l-5 16l6 14', 'M62 -26l-6 13l5 11'].map((d, i) => {
      const q = Math.min(1, Math.max(0, cracks*3-i));
      return q > 0 && <path key={i} d={d} stroke={crack} strokeWidth="4.5" pathLength="1" strokeDasharray={`${q} 1`}/>;
    })}
    {gloss > 0 && <g stroke={fur} opacity={gloss}>
      <path d="M-46 48Q0 62 46 48" strokeWidth="9"/><path d="M-78 -14Q-62 -34 -40 -30" strokeWidth="7"/>
    </g>}
  </g>;
}

function Clock({ hand, from = 0, to, tint, fade = 1, ring = 0 }: {
  hand: number; from?: number; to: number; tint: string; fade?: number; ring?: number;
}) {
  return <g>
    <rect x="-15" y="-76" width="30" height="18" rx="6" fill={tint}/>
    <circle r="60" fill={fur}/>
    {to-from > 1 && <path d={wedge(48, from, to)} fill={tint} stroke="none" opacity={fade}/>}
    {[0, 90, 180, 270].map(a => <path key={a} d={`M${polar(54, a)}L${polar(46, a)}`} strokeWidth="5"/>)}
    <path d={`M0 0L${polar(36, hand)}`}/>
    <circle r="5" fill={ink} stroke="none"/>
    {ring > 0 && [-60, -35, 35, 60].map(a => <path key={a} d={`M${polar(78, a)}L${polar(94, a)}`} opacity={ring} stroke="#f38a48" strokeWidth="7"/>)}
  </g>;
}

function Shower({ time, x, tint, flow = 1 }: { time: number; x: number; tint: string; flow?: number }) {
  const pipe = `M668 352H${x+30}Q${x} 352 ${x} 382`;
  return <g>
    {[0, 1, 2, 3, 4].map(i => <path key={i} d={`M${x-48+24*i} 432L${x-90+45*i} 900`} stroke={tint} strokeWidth="6" strokeDasharray="20 34" strokeDashoffset={-time*170-i*17} opacity={flow}/>)}
    <path d={pipe} strokeWidth="24"/><path d={pipe} stroke={sky} strokeWidth="11"/>
    <path d={`M${x-62} 424Q${x-52} 380 ${x} 378Q${x+52} 380 ${x+62} 424Z`} fill={sky}/>
  </g>;
}

// lip-balm 1: the lick feels like relief.
function Lick({ time, p }: Beat) {
  const out = Math.sin(Math.PI*ease((p-.12)*1.9));
  const relief = ease((p-.6)*4);
  return <Pup time={time} mood={relief > .5 ? 'happy' : 'worried'} tilt={-4*out} face={<>
    <path d="M318 668l9 -9l4 9l9 -9M376 660l9 -9l4 9l9 -9" stroke={crack} strokeWidth="4.5" opacity={1-ease((p-.3)*3)}/>
    {out > .02 && <path transform={`translate(${12*Math.sin(time*13)*out} 0)`} d={`M342 653Q340 ${653+42*out} 357 ${655+44*out}Q374 ${653+42*out} 372 653`} fill={tongue} strokeWidth="5"/>}
  </>}>
    {relief > 0 && [[138, 452], [592, 440]].map(([x, y], i) => <use key={i} href="#star" transform={`translate(${x} ${y+6*Math.sin(time*5+i)}) scale(${relief*(.75+.2*Math.sin(time*6+i))})`}/>)}
  </Pup>;
}

// lip-balm 2: spit evaporates off the lips in a hand mirror.
function Mirror({ time, p }: Beat) {
  const sway = 5*Math.sin(time*3);
  return <Pup time={time} mood="curious" arms={false}>
    <g transform={`translate(357 ${600+sway})`}>
      <rect x="-22" y="196" width="44" height="130" rx="20" fill="#b9a4dd"/>
      <circle r="212" fill="#b9a4dd"/>
      <circle r="184" fill="#e6f7fa"/>
      <path d="M-128 -96Q-96 -140 -44 -152" stroke={fur} strokeWidth="14"/>
      <g transform="translate(0 24)"><Lips cracks={ease((p-.5)*2.5)}/></g>
      {[-1, 0, 1].map(i => {
        const f = ease((p-.22-.1*i)*2.2);
        return <use key={i} href="#buddy" opacity={1-f} transform={`translate(${78*i+14*Math.sin(time*3+i)*f} ${30-170*f}) scale(${.55*(1-.6*f)})`}/>;
      })}
    </g>
    {[-1, 1].map(s => <path key={s} transform={`translate(${357+s*18} ${878+sway}) scale(${s} 1)`} d="M0 -28Q-44 -34 -48 0Q-46 30 0 28Z"/>)}
  </Pup>;
}

// lip-balm 3: every lap of licking adds a crack.
function Loop({ time, p }: Beat) {
  const a = p*3*2*Math.PI - Math.PI/2;
  const lick = Math.max(0, Math.cos(a+Math.PI/2))**6;
  return <g>
    <g transform="translate(360 530)">
      <circle r="160" stroke="#ffb47d" strokeWidth="8" strokeDasharray="4 22"/>
      {[30, 150, 270].map(d => <path key={d} transform={`rotate(${d}) translate(160 0) rotate(90)`} d="M-10 -14L6 0L-10 14" stroke="#ffb47d" strokeWidth="8"/>)}
      <g transform="scale(.62)">
        <Lips cracks={Math.min(1, p*1.15)}/>
        {lick > .05 && <path d={`M-26 22Q-26 ${22+48*lick} 0 ${24+50*lick}Q26 ${22+48*lick} 26 22Z`} fill={tongue} strokeWidth="6"/>}
      </g>
      <use href="#buddy" transform={`translate(${160*Math.cos(a)} ${160*Math.sin(a)}) rotate(${a*180/Math.PI+90}) scale(.62)`}/>
    </g>
    <g transform={at(360, 852, .42)}><Pup time={time} mood="worried" tilt={6*Math.cos(a)}/></g>
  </g>;
}

// lip-balm 4: bare lips lose a drop, a sealing dome keeps the rest.
function Seal({ time, p }: Beat) {
  const film = ease((p-.3)*2.2);
  const lost = ease((p-.04)*3.5);
  const dome = 'M-220 40Q-220 -230 0 -230Q220 -230 220 40';
  const shine = ease((p-.75)*5);
  return <g transform={`translate(360 ${700+5*Math.sin(time*3)})`}>
    <ellipse cy="178" rx="190" ry="16" fill="#f5e9d6" stroke="none"/>
    <g transform="scale(1.35)"><Lips gloss={film}/></g>
    {[-1, 0, 1].map(i => {
      const gone = i === 0 ? lost : 0;
      const hop = (30+36*film)*Math.abs(Math.sin(time*3.4+i*1.3));
      return <use key={i} href="#buddy" opacity={1-gone} transform={`translate(${96*i} ${-96-hop-230*gone}) scale(.6)`}/>;
    })}
    {film > 0 && <>
      <path d={dome} strokeWidth="30" pathLength="1" strokeDasharray={`${film} 1`}/>
      <path d={dome} stroke="#e6f7fa" strokeWidth="18" pathLength="1" strokeDasharray={`${film} 1`}/>
    </>}
    {shine > 0 && [[-200, -200], [200, -180]].map(([x, y], i) => <use key={i} href="#star" transform={`translate(${x} ${y}) scale(${shine*(.8+.2*Math.sin(time*6+i))})`}/>)}
  </g>;
}

// lip-balm 5: the urge to lick becomes a plain balm swipe; mint and scent drift off.
function Swap({ time, p }: Beat) {
  const peek = Math.sin(Math.PI*ease((p-.04)*2.6));
  const reach = ease((p-.22)*3.2)*(1-ease((p-.82)*5));
  const swipe = ease((p-.45)*4)*(1-ease((p-.78)*5));
  const gone = ease((p-.5)*2.4);
  const gloss = ease((p-.55)*3);
  const dx = 30-42*reach+14*Math.sin(time*12)*swipe;
  const dy = 130-136*reach;
  return <g>
    {[[585, 440, 1], [138, 430, -1]].map(([x, y, s], i) => <g key={i} opacity={1-gone} transform={`translate(${x+50*s*gone} ${y-40*gone+8*Math.sin(time*3+i)}) scale(${1-.6*gone})`}>
      {i ? <>
        <path d={cloud} fill="#dbcbf8" strokeWidth="5" transform="scale(.66)"/>
        <path d="M-14 -4Q-2 -16 8 -6Q14 4 2 6" strokeWidth="5"/>
      </> : <>
        <path d="M-34 10Q-30 -34 30 -26Q30 20 -34 10Z" fill="#8ab475" strokeWidth="5.5"/>
        <path d="M-26 6Q0 -6 22 -20" strokeWidth="4.5"/>
      </>}
    </g>)}
    <Pup time={time} mood={p > .84 ? 'happy' : 'curious'} tilt={5*reach} arms={false} face={<>
      {peek > .02 && <path d={`M344 653Q342 ${653+30*peek} 357 ${655+32*peek}Q372 ${653+30*peek} 370 653`} fill={tongue} strokeWidth="5"/>}
      {gloss > 0 && <path d="M336 668Q357 680 378 668" stroke={blush} strokeWidth="7" opacity={gloss}/>}
    </>}>
      <path d={arm}/>
      <g transform={`translate(${dx} ${dy})`}>
        <g transform="translate(470 700) rotate(20)">
          <rect x="-112" y="-17" width="64" height="34" rx="12" fill="#ffd3bd"/>
          <rect x="-54" y="-20" width="44" height="40" rx="8" fill="#ffa563"/>
        </g>
        <path d={lift}/>
      </g>
    </Pup>
  </g>;
}

// lip-balm 6: thick ointment overnight, tongue off duty.
function Night({ time, p }: Beat) {
  return <g>
    <path transform="translate(128 400)" d="M28 -50A56 56 0 1 0 28 50A44 44 0 1 1 28 -50Z" fill="#ffca60"/>
    {[[236, 372], [612, 420]].map(([x, y], i) => <use key={i} href="#star" transform={`translate(${x} ${y}) scale(${.5+.2*Math.sin(time*3+i*2)})`}/>)}
    <g transform={at(330, 695, .86)}>
      <Pup time={time} mood="curious" tilt={-8} pace={1.6} arms={false} face={<>
        <g fill={fur} stroke="none"><ellipse cx="290" cy="639" rx="15" ry="17"/><ellipse cx="420" cy="630" rx="15" ry="17"/></g>
        <path d="M276 636Q290 648 304 636M406 627Q420 639 434 627"/>
        <path d="M338 668Q357 680 376 668" stroke={blush} strokeWidth="7"/>
        <use href="#star" transform={`translate(388 672) scale(${.28+.08*Math.sin(time*5)})`}/>
      </>}>
        <path d="M140 806Q357 770 574 806L590 962Q357 990 124 962Z" fill={sky}/>
        <path d="M168 840Q357 808 548 840" stroke="#a8cde8" strokeWidth="8"/>
        {[300, 414].map(x => <path key={x} transform={`translate(${x} 806)`} d="M-34 4Q-36 -26 0 -26Q36 -26 34 4Q0 16 -34 4Z"/>)}
      </Pup>
    </g>
    <g transform="translate(606 900)">
      <path d="M-40 -24H40V22Q40 34 0 34Q-40 34 -40 22Z" fill={fur}/>
      <rect x="-44" y="-40" width="88" height="20" rx="8" fill="#ffd3bd"/>
      <path d="M-14 6Q0 -6 14 6" stroke="#eadaca" strokeWidth="8"/>
    </g>
    {[0, 1, 2].map(i => {
      const f = (time*.35+i/3)%1;
      return <path key={i} transform={`translate(${440+100*f} ${480-110*f}) scale(${.6+.6*f})`} opacity={Math.sin(Math.PI*f)*ease(p*4)} d="M-9 -9H9L-9 9H9" strokeWidth="5"/>;
    })}
  </g>;
}

// hot-shower 1: long steamy hug, clock spinning.
function Steamy({ time, p }: Beat) {
  const puff = .75+.25*ease(p*2.5);
  return <g>
    {[[136, 870], [572, 850]].map(([x, y], i) => <path key={i} d={cloud} fill={fur} strokeWidth="5" transform={`translate(${x+8*Math.sin(time*1.5+i)} ${y-26*ease(p*2)}) scale(${puff})`}/>)}
    <Shower time={time} x={430} tint="#ff9e7a"/>
    <g transform={at(360, 715, .8)}><Pup time={time} mood="happy" hug={ease(p*3)}/></g>
    <g transform="translate(128 432) scale(.9)"><Clock hand={1080*p} to={Math.min(359, p*520)} tint="#ffb174"/></g>
  </g>;
}

// hot-shower 2: out of the shower, tight and itchy.
function StepOut({ time, p }: Beat) {
  const itch = ease((p-.35)*3);
  const marks = `rotate(${4*Math.sin(time*10)})`;
  return <g>
    <path d={cloud} fill={fur} strokeWidth="5" opacity={1-ease(p*2)} transform={`translate(${150-40*p} ${430-20*p}) scale(.8)`}/>
    <g transform={`translate(${70*(1-ease(p*3))} 0) ${at(360, 690, .88)}`}>
      <path d="M150 952Q357 912 564 952Q357 992 150 952Z" fill={sky}/>
      <Pup time={time} mood={itch > .3 ? 'worried' : 'curious'} arms={false} face={
        <path d="M226 688l10 -10l6 12l10 -10" stroke={crack} strokeWidth="4.5" opacity={itch}/>
      }>
        <path d="M196 768Q357 736 518 768L536 930Q357 968 178 930Z" fill="#ffd3bd"/>
        <path d="M186 900Q357 936 528 900" stroke="#ffad92" strokeWidth="8"/>
        <path d={arm}/>
        <path transform={`translate(0 ${10*Math.sin(time*16)*itch})`} d={lift}/>
        {itch > 0 && <g transform={`translate(582 724) ${marks} scale(${itch})`}>
          <path d="M-14 4l10 -10l6 12l10 -10M-10 30l10 -10l6 12l10 -10" stroke={crack} strokeWidth="4.5"/>
        </g>}
      </Pup>
    </g>
  </g>;
}

// hot-shower 3: heat and time dry out a skin tile.
function Heat({ time, p }: Beat) {
  const heat = ease(p*2);
  const dry = ease((p-.35)*2);
  return <g>
    <g transform="translate(120 0)">
      <rect x="-30" y="400" width="60" height="430" rx="30" fill={fur}/>
      <rect x="-14" y={730-300*heat} width="28" height={110+300*heat} rx="14" fill={hot} stroke="none"/>
      <circle cy="860" r="50" fill={hot}/>
      {[500, 580, 660, 740].map(y => <path key={y} d={`M38 ${y}H52`} strokeWidth="5"/>)}
    </g>
    <g transform="translate(580 430) scale(.8)"><Clock hand={720*p} to={Math.min(359, p*400)} tint="#ffb174"/></g>
    {[250, 590].map((x, i) => <path key={x} transform={`translate(${x} ${650+8*Math.sin(time*4+i)})`} opacity={heat} d="M0 0q-12 -16 0 -32q12 -16 0 -32" stroke={hot} strokeWidth="6"/>)}
    {[0, 1, 2].map(i => {
      const f = (time*.5+i/3)%1;
      return <use key={i} href="#buddy" opacity={Math.sin(Math.PI*f)*ease(p*4)} transform={`translate(${300+90*i+16*Math.sin(time*2+i)} ${660-220*f}) scale(${.5*(1-.4*f)})`}/>;
    })}
    <ellipse cx="420" cy="880" rx="200" ry="16" fill="#f4e5d0" stroke="none"/>
    <rect x="230" y="680" width="380" height="170" rx="40" fill="#ffcab4"/>
    <path d="M256 716Q256 702 270 702" stroke="#fff1db" strokeWidth="7"/>
    {[270, 350, 490, 570].map((x, i) => dry > 0 && <path key={x} transform={`translate(${x} 682) scale(${dry*(i%2 ? 1 : -1)} ${dry})`} d="M-16 0Q-14 -26 12 -22Q4 -10 -16 0Z" fill="#fff1db" strokeWidth="4.5"/>)}
    {dry > 0 && <path d="M300 720l14 18l-8 16M548 724l-12 16l8 14" stroke={crack} strokeWidth="4.5" pathLength="1" strokeDasharray={`${dry} 1`}/>}
    <g fill={ink} stroke="none"><circle cx="370" cy="758" r="5.5"/><circle cx="470" cy="758" r="5.5"/></g>
    <g fill="#ffb59a" stroke="none"><ellipse cx="338" cy="786" rx="18" ry="10"/><ellipse cx="502" cy="786" rx="18" ry="10"/></g>
    <path d={`M398 784Q420 ${800-28*dry} 442 784`} strokeWidth="5"/>
  </g>;
}

// hot-shower 4: dial turns to warm, timer lands in the five-to-ten wedge.
function Dial({ time, p }: Beat) {
  const turn = ease((p-.08)*3);
  const ding = ease((p-.86)*8);
  return <g>
    <g transform="translate(208 560)">
      <circle r="122" fill={fur}/>
      <path d={arc(96, -110, -38)} stroke="#a1e1ef" strokeWidth="26"/>
      <path d={arc(96, -34, 34)} stroke="#ffbc53" strokeWidth="26"/>
      <path d={arc(96, 38, 110)} stroke={hot} strokeWidth="26"/>
      <use href="#water" transform={`translate(${polar(150, -74)}) scale(.3)`}/>
      <path transform={`translate(${polar(150, 74)})`} d="M0 -26C14 -8 20 4 14 16Q0 30 -14 16Q-20 2 0 -26Z" fill={hot} strokeWidth="4.5"/>
      <g transform={`rotate(${74*(1-turn)})`}>
        <circle r="46" fill={sky}/>
        <path d="M0 -20V-74" strokeWidth="12"/>
      </g>
    </g>
    <g transform="translate(512 560) scale(2)">
      <Clock hand={45*ease((p-.5)*2.4)} from={30} to={60} tint="#b8dea0" fade={ease((p-.38)*4)} ring={ding}/>
    </g>
    <g transform={at(360, 852, .42)}><Pup time={time} mood={ding > .5 ? 'happy' : 'curious'} tilt={3*Math.sin(time*2)}/></g>
  </g>;
}

// hot-shower 5: door shuts on the steam, then a gentle towel pat.
function Pat({ time, p }: Beat) {
  const shut = ease(p*2.5);
  const pat = ease((p-.38)*5);
  const tap = Math.abs(Math.sin(time*7));
  return <g>
    <rect x="50" y="380" width="160" height="520" rx="10" fill="#f4e5d0"/>
    <path d={cloud} fill={fur} strokeWidth="5" opacity={1-shut} transform={`translate(${130-60*shut} 500) scale(.6)`}/>
    <g transform={`translate(50 0) scale(${.2+.8*shut} 1) translate(-50 0)`}>
      <rect x="56" y="386" width="148" height="508" rx="8" fill="#ffd3bd"/>
      <rect x="82" y="420" width="96" height="170" rx="12" fill="#ffe3cf" strokeWidth="5"/>
      <circle cx="184" cy="650" r="10" fill={ink} stroke="none"/>
    </g>
    {[[300, 400], [590, 390]].map(([x, y], i) => <path key={i} d={cloud} fill={fur} strokeWidth="5" transform={`translate(${x+6*Math.sin(time*1.6+i)} ${y}) scale(${.4+.2*shut})`}/>)}
    <g transform={at(440, 700, .8)}>
      <Pup time={time} mood={p > .78 ? 'happy' : 'curious'} arms={false} damp={1-ease((p-.45)*2.2)}>
        <path d={arm}/>
        <g transform={`translate(${8*pat} ${130*(1-pat)-18*tap*pat})`}>
          <rect x="452" y="628" width="78" height="62" rx="18" fill={sky} transform="rotate(-12 490 660)"/>
          <path d={lift}/>
        </g>
      </Pup>
    </g>
  </g>;
}

// hot-shower 6: same hug, warm water, timer dings early.
function Warm({ time, p }: Beat) {
  const love = ease((p-.6)*3);
  return <g>
    <Shower time={time} x={430} tint="#7fd0e0" flow={1-.6*ease((p-.55)*3)}/>
    <g transform={at(360, 715, .8)}><Pup time={time} mood="happy" hug={1}/></g>
    <g transform="translate(128 432) scale(.9)">
      <Clock hand={45*ease(p*2)} from={30} to={60} tint="#b8dea0" ring={ease((p-.55)*6)}/>
    </g>
    {love > 0 && [[585, 530], [636, 612]].map(([x, y], i) => <path key={i} d={heart} fill="#ffad92" strokeWidth="5" transform={`translate(${x} ${y-40*love+8*Math.sin(time*4+i)}) scale(${love*(i ? .7 : 1)})`}/>)}
  </g>;
}

const scenes: Record<string, ((beat: Beat) => ReactNode)[]> = {
  'lip-balm': [Lick, Mirror, Loop, Seal, Swap, Night],
  'hot-shower': [Steamy, StepOut, Heat, Dial, Pat, Warm],
};

export function Dry({ camera, step, time, p }: { camera: string; step: number; time: number; p: number }) {
  const Scene = scenes[camera]?.[step-1];
  return Scene ? <Scene time={time} p={p}/> : null;
}
