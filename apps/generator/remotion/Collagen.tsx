import type { ReactNode } from 'react';
import { ease } from './Barrier';
import { PuppyHead } from './Vanity';

const ink = '#492d25';
const fur = '#fffefa';
const fiber = '#f59a8c';
const ten = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const lost = [1, 5, 8];
const xs = ten.map(i => 105+i*57);
const wrinkles = [
  'M282 532Q318 518 354 532T426 530', 'M298 556Q330 546 356 556T412 554',
  'M262 612L238 600', 'M258 630L232 631', 'M262 647L240 660',
  'M452 603L476 591', 'M456 620L482 620', 'M452 637L474 650',
  'M313 652Q296 680 314 708', 'M400 646Q418 674 401 701',
];
const glass = 'M-34 -104L-27 -6Q-26 4 -16 4H16Q26 4 27 -6L34 -104Z';
const arm = 'M137 -36Q92 -69 57 -31Q30 2 72 21Q104 37 139 15';
const heart = 'M0 20C-78 -24 -17 -57 0 -30C17 -57 78 -24 0 20';
const drop = 'M0 -57C-7 -40 -42 -10 -42 13A42 39 0 0 0 42 13C42 -10 7 -40 0 -57Z';
type Mood = 'worried' | 'happy' | 'curious' | 'surprised';

// Smooth line through points, used for the skin surface and the mattress top.
function curve(pts: number[][]) {
  return pts.slice(1).reduce((d, [x, y], i) => {
    const [px, py] = pts[i];
    return `${d}Q${px} ${py} ${(px+x)/2} ${(py+y)/2}`;
  }, `M${pts[0][0]} ${pts[0][1]}`) + `L${pts.at(-1)!.join(' ')}`;
}

// Draws only the visible part from `keep` of the way up to the bottom end.
const tail = (keep: number) => ({ pathLength: 1, strokeDasharray: `${keep} 2`, strokeDashoffset: keep-1 });

function Pup({ time, mood, tilt = 0, cream = 0, children }: { time: number; mood: Mood; tilt?: number; cream?: number; children?: ReactNode }) {
  return <g fill={fur}>
    <path transform={`rotate(${8*Math.sin(time*10)} 489 894)`} d="M468 847Q523 802 551 843Q585 886 497 913"/>
    <path d="M234 721C184 780 183 898 251 922Q353 955 467 918C525 898 533 777 478 722"/>
    <PuppyHead time={time} tilt={tilt} mood={mood} cream={cream}/>
    <path d="M196 837Q169 829 179 863Q193 937 227 950Q277 969 285 919Q291 881 248 854Q218 830 196 837ZM469 849Q532 816 539 855C546 890 499 962 461 955Q412 943 436 889Q444 866 469 849Z"/>
    {children}
  </g>;
}

function Jar({ smile }: { smile: number }) {
  return <g transform="translate(-352 -850)">
    <path d="M273 834Q273 809 302 806H405Q432 806 432 835V886Q432 909 356 911Q273 911 273 885Z" fill="#ffab73"/>
    <path d="M283 817V799Q315 775 421 794V817Q416 836 350 835Q283 832 283 817Z" fill="#ffc49d" strokeWidth="5.5"/>
    <path d="M283 800Q280 786 325 784Q368 780 380 760Q381 776 402 783Q434 792 414 802Q368 819 296 807Z" fill={fur} strokeWidth="5"/>
    <g fill={ink} stroke="none"><ellipse cx="332" cy="864" rx="5" ry="7"/><ellipse cx="374" cy="864" rx="5" ry="7"/></g>
    <path d={`M343 884Q353 ${877+16*smile} 363 884`} strokeWidth="5"/>
  </g>;
}

// Cross-section: epidermis on top, ten collagen fibers holding it up. Lost fibers are xs[1], xs[5], xs[8].
function Skin({ time, gone, grow = [0, 0, 0], flicker = 0 }: { time: number; gone: number[]; grow?: number[]; flicker?: number }) {
  const surface = ten.map(i => 470 + 5*Math.sin(i*2.1) + 26*(gone[lost.indexOf(i)] ?? 0));
  const edge = (dy: number) => `${curve([[30, 474+dy], ...xs.map((x, i) => [x, surface[i]+dy]), [690, 468+dy]])}L690 960L30 960Z`;
  return <g>
    <clipPath id="collagen-panel"><rect x="60" y="400" width="600" height="540" rx="44"/></clipPath>
    <rect x="60" y="400" width="600" height="540" rx="44" fill="#eaf7fb"/>
    <g clipPath="url(#collagen-panel)">
      <path d={edge(0)} fill="#ffcfb0"/>
      <path d={edge(62)} fill="#fff1e8" stroke="#e7a98d" strokeWidth="4"/>
      {ten.map(i => {
        const k = lost.indexOf(i);
        const keep = k < 0 ? 1 : 1-gone[k];
        const top = surface[i]+80;
        const h = (905-top)/5;
        const w = 15 + 4*Math.sin(time*3+i);
        const d = `M${xs[i]} ${top}` + [0, 1, 2, 3, 4].map(s => `Q${xs[i]+(s%2 ? -w : w)} ${top+h*(s+.5)} ${xs[i]} ${top+h*(s+1)}`).join('');
        return <g key={i}>
          {k >= 0 && <path d={d} stroke="#dcb3a2" strokeWidth="5" strokeDasharray="2 15" opacity={gone[k]}/>}
          {keep > .01 && <g opacity={k < 0 ? 1 : 1-flicker*.6*(.5+.5*Math.sin(time*14))}>
            <path d={d} strokeWidth="21" {...tail(keep)}/>
            <path d={d} stroke={fiber} strokeWidth="11" {...tail(keep)}/>
          </g>}
          {k >= 0 && grow[k] > .01 && <>
            <path d={d} strokeWidth="15" {...tail(grow[k])}/>
            <path d={d} stroke="#ffc6b9" strokeWidth="7" {...tail(grow[k])}/>
            <use href="#star" transform={`translate(${xs[i]} ${905-(905-top)*grow[k]}) scale(${.45+.12*Math.sin(time*7+i)})`}/>
          </>}
        </g>;
      })}
    </g>
    <rect x="60" y="400" width="600" height="540" rx="44"/>
  </g>;
}

export function Collagen({ step, time, p }: { step: number; time: number; p: number }) {
  if (step === 1) {
    const shock = ease((p-.36)*7);
    const jolt = shock*(1-ease((p-.5)*4))*5*Math.sin(time*40);
    const tilt = 6 - 14*shock + 1.5*Math.sin(time*3);
    const face = <Pup time={time} mood={shock > .5 ? 'surprised' : 'curious'} tilt={tilt}>
      <g transform={`rotate(${tilt} 357 709)`}>
        {wrinkles.map((d, i) => {
          const draw = ease((p-.06-i*.03)*6);
          return draw > 0 && <path key={i} d={d} strokeWidth="7" pathLength="1" strokeDasharray={`${draw} 2`}/>;
        })}
      </g>
    </Pup>;
    return <g>
      <rect x="498" y="806" width="24" height="140" fill="#e8b98a"/>
      <rect x="440" y="940" width="140" height="22" rx="11" fill="#e8b98a"/>
      <ellipse cx="510" cy="610" rx="148" ry="206" fill="#f2b880"/>
      <clipPath id="collagen-mirror"><ellipse cx="510" cy="610" rx="128" ry="186"/></clipPath>
      <ellipse cx="510" cy="610" rx="128" ry="186" fill="#e3f5f8"/>
      <g clipPath="url(#collagen-mirror)">
        <g transform="translate(510 660) scale(-.5 .5) translate(-357 -640)">{face}</g>
        <path d="M420 500L470 450M432 548L505 475" stroke={fur} strokeWidth="12" opacity=".7"/>
      </g>
      <ellipse cx="510" cy="610" rx="128" ry="186"/>
      <ellipse cx="210" cy="943" rx="150" ry="17" fill="#f4e5d0" stroke="none"/>
      <g transform={`translate(${210+jolt} 771) scale(.62) translate(-357 -700)`}>{face}</g>
      <path transform={`translate(98 520) scale(${-shock*(1+.15*Math.sin(time*8))} ${shock})`} d="M0 0L16 -19M22 21L48 11" stroke="#f38a48" strokeWidth="9"/>
    </g>;
  }

  if (step === 2) {
    const day = Math.min(3, Math.floor(p*4));
    const c = p*4-day;
    const dab = Math.sin(Math.PI*ease(c*2.2));
    const sip = Math.sin(Math.PI*ease((c-.5)*2.2));
    const level = 1-.35*ease((c-.6)*4);
    const tear = ease(c*4);
    return <g>
      {[-1, 1].map(side => <g key={side} transform={`translate(${360+side*130} 410) rotate(${time*120})`} stroke="#fa9350">
        <path d="M-24.2 -14A28 28 0 1 1 -14 24.2M-19.5 39.2L-14 24.2L1.8 21.4"/>
      </g>)}
      <g transform="translate(360 410)">
        <path d="M-36 -70V-46M36 -70V-46"/>
        <rect x="-72" y="-58" width="144" height="122" rx="18" fill={fur}/>
        <path d="M-72 -26V-40Q-72 -58 -54 -58H54Q72 -58 72 -40V-26Z" fill="#ff9a82"/>
        <text y="34" fontSize="40" fill={ink} stroke="none">{`Day ${day+1}`}</text>
        {day > 0 && tear < 1 && <g opacity={1-tear} transform={`translate(${90*tear} ${-30*tear}) rotate(${30*tear})`}>
          <rect x="-72" y="-26" width="144" height="90" rx="12" fill={fur}/>
          <text y="34" fontSize="40" fill={ink} stroke="none">{`Day ${day}`}</text>
        </g>}
      </g>
      <ellipse cx="360" cy="965" rx="170" ry="18" fill="#f4e5d0" stroke="none"/>
      <g transform="translate(360 776) scale(.72) translate(-357 -700)">
        <Pup time={time} mood="curious" cream={1}>
          <ellipse cx={462+26*dab+6*Math.sin(time*20)*dab} cy={812-142*dab} rx="38" ry="42"/>
          <g transform={`translate(${250+46*sip} ${812-60*sip}) rotate(${35*sip})`}>
            <clipPath id="collagen-glass"><path d={glass}/></clipPath>
            <path d={glass} fill="#eef9fb"/>
            <rect clipPath="url(#collagen-glass)" x="-40" y={-90+76*(1-level)} width="80" height="110" fill="#a1e1ef" stroke="none"/>
            <path d={glass}/>
            <ellipse cy="-18" rx="36" ry="40"/>
          </g>
        </Pup>
      </g>
      <g transform="translate(588 900) scale(.72)"><Jar smile={1}/></g>
      <use href="#star" transform={`translate(628 818) scale(${.6*dab})`}/>
    </g>;
  }

  if (step === 3) {
    const slide = ease(p*3);
    const grow = ease((p-.36)*2.4);
    const r = 62+218*grow;
    const cx = 560-90*slide-113*grow;
    const cy = 880-223*slide-2*grow;
    const handle = .71*(r+18);
    return <g>
      <ellipse cx="357" cy="956" rx="234" ry="26" fill="#f4e5d0" stroke="none"/>
      <Pup time={time} mood={grow > .3 ? 'surprised' : 'curious'} tilt={2*Math.sin(time*3)} cream={1}/>
      <g opacity={ease(p*8)}>
        <path d={`M${cx+handle} ${cy+handle}l56 56`} strokeWidth="32"/>
        <path d={`M${cx+handle} ${cy+handle}l56 56`} stroke="#b9a4dd" strokeWidth="18"/>
        <g transform={`translate(${cx} ${cy}) scale(${r/290}) translate(-360 -670)`}>
          <clipPath id="collagen-lens"><circle cx="360" cy="670" r="290"/></clipPath>
          <circle cx="360" cy="670" r="290" fill="#eaf7fb" stroke="none"/>
          <g clipPath="url(#collagen-lens)"><Skin time={time} gone={[0, 0, 0]} flicker={ease((p-.74)*6)}/></g>
        </g>
        <circle cx={cx} cy={cy} r={r+9} strokeWidth="24"/>
        <circle cx={cx} cy={cy} r={r+9} stroke="#cbb8f2" strokeWidth="11"/>
      </g>
      <text transform={`translate(${cx} ${cy-r*.72}) rotate(${8*Math.sin(time*6)}) scale(${ease((p-.78)*6)})`} y="22" fontSize="64" fill="#fa9350" stroke="none">?</text>
    </g>;
  }

  if (step === 4) {
    const t = Math.min(1, Math.max(0, (p-.06)/.6));
    const gone = [0, 1, 2].map(k => ease((p-.2-k*.15)*6));
    return <g>
      <text x="150" y="372" fontSize="38" fill={ink} stroke="none">{`Year ${Math.min(5, 1+Math.floor(t*5))}`}</text>
      <rect x="240" y="344" width="200" height="24" rx="12" fill={fur}/>
      <rect x="240" y="344" width={24+176*t} height="24" rx="12" fill="#ffb174" stroke="none"/>
      <rect x="240" y="344" width="200" height="24" rx="12"/>
      <g transform={`translate(565 362) rotate(-5) scale(${ease((p-.55)*11)})`}>
        <rect x="-78" y="-34" width="156" height="68" rx="20" fill="#ffd681"/>
        <text y="16" fontSize="44" fill={ink} stroke="none">−30%</text>
      </g>
      <g transform="translate(0 30)"><Skin time={time} gone={gone}/></g>
    </g>;
  }

  if (step === 5) {
    const gone = [0, 1, 2].map(k => ease((p-.15-k*.22)*5));
    const sag = (gone[0]+gone[1]+gone[2])/3;
    const surf = (x: number) => 722 + 52*sag*Math.exp(-(((x-360)/150)**2));
    const top = Array.from({ length: 13 }, (_, i) => [70+i*48.33, surf(70+i*48.33)]);
    const wob = gone.reduce((sum, g) => sum + 6*Math.sin(Math.PI*g), 0)*Math.sin(time*18);
    return <g>
      <rect x="92" y="936" width="26" height="36" rx="6" fill="#d9a273"/>
      <rect x="602" y="936" width="26" height="36" rx="6" fill="#d9a273"/>
      <path d={`${curve(top)}L650 912Q650 944 618 944H102Q70 944 70 912Z`} fill="#e1d3ff"/>
      <path d={curve(top.map(([x, y]) => [x, y+26]))} stroke="#a58fd6" strokeWidth="4" strokeDasharray="10 12"/>
      {ten.map(i => {
        const x = 115+i*54.4;
        const k = [4, 3, 6].indexOf(i);
        const g = k < 0 ? 0 : gone[k];
        const y = surf(x)+44;
        const h = (922-y)/6;
        return <g key={i}>
          {g < 1 && <path opacity={1-g} transform={`translate(0 ${922*g}) scale(1 ${1-g})`} d={`M${x} ${y}` + [1, 2, 3, 4, 5, 6].map(s => `L${x+(s < 6 ? (s%2 ? -20 : 20) : 0)} ${y+h*s}`).join('')}/>}
          {k >= 0 && <use href="#star" transform={`translate(${x} ${(y+922)/2}) scale(${1.2*Math.sin(Math.PI*g)})`}/>}
        </g>;
      })}
      <g transform={`translate(360 ${surf(360)+10}) rotate(${wob}) scale(.6) translate(-357 -955)`}>
        <Pup time={time} mood={sag < .2 ? 'happy' : sag < .6 ? 'worried' : 'surprised'} tilt={2*Math.sin(time*3)}/>
      </g>
    </g>;
  }

  if (step === 6) {
    const smile = p < .5;
    const crease = ease((p-.1)*4);
    const stay = ease((p-.56)*5);
    const tilt = 2*Math.sin(time*3) + (smile ? 4*Math.sin(time*6) : 0);
    const lines = ['M306 648Q286 678 303 712', 'M410 640Q431 670 413 704'];
    return <g>
      <ellipse cx="357" cy="956" rx="234" ry="26" fill="#f4e5d0" stroke="none"/>
      <Pup time={time} mood={smile ? 'happy' : 'curious'} tilt={tilt}>
        <g transform={`rotate(${tilt} 357 709)`}>
          {stay > 0 && lines.map(d => <path key={d} d={d} stroke="#ffb174" strokeWidth={8+16*stay*(.75+.25*Math.sin(time*7))}/>)}
          {crease > 0 && lines.map(d => <path key={d} d={d} strokeWidth="7" pathLength="1" strokeDasharray={`${crease} 2`}/>)}
        </g>
      </Pup>
    </g>;
  }

  if (step === 7) {
    const night = ease((p-.44)*6);
    const shield = ease((p-.06)*6)*(1-night);
    const retinol = ease((p-.46)*6);
    const glow = ease((p-.54)*5);
    const f = (time*1.4)%1;
    return <g transform="translate(0 30)">
      <Skin time={time} gone={[1, 1, 1]} grow={[.3*ease((p-.8)*4), .6*ease((p-.6)*4), .7*ease((p-.66)*4)]}/>
      {ten.slice(0, 8).map(j => {
        const dir = j%2 ? 1 : -1;
        const q = (time*.5+j/8)%1;
        return <circle key={j} cx={390+dir*q*(dir > 0 ? 171 : 228)} cy={560+(j>>1)*70+12*Math.sin(time*3+j)} r="7" fill="#b9a4dd" stroke="none" opacity={glow*(1-q*.6)}/>;
      })}
      <g opacity={shield} transform={`translate(360 478) scale(${shield} 1) translate(-360 -478)`}>
        <path d="M60 478Q360 330 660 478Z" fill="#cdeff8" fillOpacity=".55" stroke="#5fb6cf"/>
        <text x="360" y="455" fontSize="40" fill="#2f8aa6" stroke="none">SPF</text>
      </g>
      {[[190, 428], [270, 411], [350, 404]].map(([tx, ty], k) => {
        const q = (time*1.1+k/3)%1;
        const dist = Math.hypot(tx-110, ty-350);
        return <g key={k} opacity={1-night}>
          <path transform={`translate(110 350) rotate(${Math.atan2(ty-350, tx-110)*180/Math.PI}) translate(${48+(dist-74)*q} 0)`} d="M-26 0L-13 -9L0 9L13 -9L26 0" stroke="#f38a48" strokeWidth="6" opacity={1-ease((q-.85)*7)}/>
          <use href="#star" transform={`translate(${tx} ${ty}) scale(${.6*shield*Math.sin(Math.PI*ease((q-.82)*6))})`}/>
        </g>;
      })}
      <g transform={`translate(110 ${350+60*night}) rotate(${time*30})`} opacity={1-night}>
        <circle r="32" fill="#ffca60"/>
        {ten.slice(0, 8).map(i => <path key={i} d="M0 -44V-54" transform={`rotate(${i*45})`} stroke="#f6a43a"/>)}
      </g>
      <path transform={`translate(110 350) scale(${night})`} d="M8 -33A34 34 0 1 0 33 8A27 27 0 0 1 8 -33Z" fill="#fff0bd"/>
      <g opacity={retinol} transform={`translate(390 ${398+20*retinol}) scale(.8)`}>
        <rect x="-22" y="-110" width="44" height="60" rx="22" fill="#b9a4dd" transform={`scale(${1+.1*Math.sin(time*6)} 1)`}/>
        <rect x="-30" y="-60" width="60" height="22" rx="8" fill="#decdfa"/>
        <path d="M-14 -38V8L0 34L14 8V-38Z" fill={fur}/>
        <path d={drop} fill="#d2bdf5" strokeWidth="12" transform={`translate(0 ${66+55*f}) scale(${.3*(1-ease((f-.8)*5))})`}/>
      </g>
      <text x="500" y="380" fontSize="34" fill="#7d5fb8" stroke="none" opacity={retinol}>Retinol</text>
    </g>;
  }

  const joy = ease((p-.6)*5);
  const squeeze = Math.sin(time*5);
  const y = 858-8*joy;
  return <g>
    <ellipse cx="357" cy="956" rx="234" ry="26" fill="#f4e5d0" stroke="none"/>
    <Pup time={time} mood={joy > .5 ? 'happy' : 'worried'} tilt={9-5*joy+2*squeeze}>
      <g transform={`translate(356 ${y}) scale(${1.45+.03*squeeze} ${1.45-.03*squeeze})`}><Jar smile={joy}/></g>
      {[-1, 1].map(side => <path key={side} transform={`translate(356 ${y}) scale(${side} 1) translate(${-6-4*squeeze} 0)`} d={arm}/>)}
    </Pup>
    {joy < 1 && <use href="#water" transform={`translate(205 ${515+30*((time*.8)%1)}) scale(${.3*(1-joy)})`}/>}
    {joy > 0 && [-1, 1].map(side => <g key={side} transform={`translate(${360+222*side} ${464-61*joy+12*Math.sin(time*5+side)}) rotate(${side*15}) scale(${joy})`}>
      <path d={heart} fill="#ffad92" strokeWidth="5"/>
    </g>)}
  </g>;
}
