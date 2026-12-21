import type { ReactNode } from 'react';
import { AbsoluteFill, Img, staticFile } from 'remotion';
import { ease } from './Barrier';
import { PuppyHead } from './Vanity';

const ink = '#492d25';
const fur = '#fffefa';
const layers = [
  ['ordinary', 309, 316], ['cetaphil', 771, 316],
  ['cerave', 309, 800], ['elf', 771, 800],
  ['vanicream', 540, 1282], ['glow', 531, 1648],
] as const;

export function ProductGrid({ elapsed, children }: { elapsed: number; children: ReactNode }) {
  const blur = ease(elapsed / .2);
  return <AbsoluteFill style={{ background: '#fff8eb' }}>
    <AbsoluteFill style={{ transform: `translateY(${-94*blur}px) scale(${1+.2*blur})`, filter: `blur(${21*blur}px)` }}>{children}</AbsoluteFill>
    <AbsoluteFill style={{ background: '#fff1de', opacity: .25*blur }}/>
    {layers.map(([name,x,y],i) => {
      const t = elapsed - .16 - i*.055;
      const pop = ease(t/.17) + .1*Math.sin(Math.PI*ease((t-.11)/.19));
      const width = name === 'glow' ? 960 : 460;
      const height = name === 'glow' ? 200 : 540;
      return <Img key={name} src={staticFile(`beauty/moisturizer-picks/${name}.webp`)} width={width} height={height}
        style={{position:'absolute', left:x-width/2, top:y-height/2, transform:`scale(${pop})`}}/>;
    })}
  </AbsoluteFill>;
}

export function Moisturizer({ time, step, p }: { time: number; step: number; p: number }) {
  const pat = step === 2 || step === 5;
  const dab = pat ? Math.sin(Math.PI*ease(p*1.3)) : 0;
  const damp = step === 6 ? .68 : pat ? 1-(step === 2 ? 1 : .32)*ease(p*2) : 0;
  const bob = 5*Math.sin(time*4);
  return <g fill={fur}>
    <ellipse cx="357" cy="956" rx="234" ry="26" fill="#f4e5d0" stroke="none"/>
    <path transform={`rotate(${Math.sin(time*10)*8} 489 894)`} d="M468 847Q523 802 551 843Q585 886 497 913"/>
    <path d="M234 721C184 780 183 898 251 922Q353 955 467 918C525 898 533 777 478 722"/>
    <path d="M196 837Q169 829 179 863Q193 937 227 950Q277 969 285 919Q291 881 248 854M469 849Q532 816 539 855C546 890 499 962 461 955Q412 943 436 889"/>
    <g transform={`translate(0 ${bob})`}>
      <PuppyHead time={time} tilt={-6*dab+3*Math.sin(time*3)} mood={step===1?'worried':step===6 || step===4?'happy':'curious'} damp={damp}/>
    </g>
    <path d="M251 761Q201 778 226 817Q245 849 307 819Q336 795 306 783"/>
    {step===1 && <g transform={`translate(${496+26*Math.sin(time*3)} ${655+bob}) rotate(-19) scale(${ease(p*5)})`}>
      <rect x="-18" y="78" width="36" height="133" rx="17" fill="#b8a3eb"/>
      <circle r="98" fill="#ffbb6a"/><circle r="80" fill="#ffe5ce"/>
      {[-1,0,1].map(i=><path key={i} d="M-52 0l13 -10 13 12 14 -7 13 9 17 -11 16 10 16 -8" transform={`translate(0 ${i*30})`} fill="none" stroke="#ce7e65" strokeWidth="6"/>)}
      <path d="M-53 -32Q-39 -57 -16 -60" stroke={fur} strokeWidth="10" fill="none"/>
      <ellipse cx="-8" cy="156" rx="39" ry="29"/>
    </g>}
    {pat && <g>
      <use href="#water" transform={`translate(201 ${672+190*ease(p*2)}) scale(${.63*(1-ease(p*2))})`}/>
      <g transform={`translate(${502-42*dab} ${811-163*dab+9*Math.sin(time*16)*dab}) rotate(${14-22*dab})`}>
        <rect x="-78" y="-78" width="156" height="162" rx="28" fill="#dac9fa"/>
        <path d="M-71 53H71M-72 38H72" stroke={fur} strokeWidth="7"/>
        <ellipse cx="74" cy="8" rx="30" ry="44"/>
      </g>
    </g>}
    {step===3 && <g transform={`translate(426 ${813-101*ease(p*4)}) rotate(${8+4*Math.sin(time*12)})`}>
      <rect x="-60" y="-96" width="120" height="192" rx="20" fill="#bca8ee"/>
      <circle cx="-33" cy="-69" r="11"/><path d="M0 20C-60 -15 -11 -39 0 -14C11 -39 60 -15 0 20" fill="#ffadc2" strokeWidth="4"/>
      <ellipse cx="58" cy="52" rx="30" ry="41"/>
      <g transform={`translate(64 -99) scale(${ease(p*5)})`}><circle r="32" fill="#fc9875"/><text y="14" fontSize="40" fill={ink} stroke="none">1</text></g>
    </g>}
    {step===4 && <g transform={`translate(${354+24*Math.sin(time*23)} ${678+bob}) rotate(18)`}>
      <rect x="-24" y="-24" width="68" height="33" rx="7" fill="#a3dcec"/>
      <rect x="-31" y="3" width="251" height="22" rx="11" fill="#96d6b7"/>
      <ellipse cx="155" cy="26" rx="31" ry="40"/>
      {[0,1,2,3,4].map(i=><circle key={i} cx={-32+i*22} cy={-13-8*Math.cos(time*9+i)} r={15+i%2*6} strokeWidth="3"/>)}
    </g>}
    {step===6 && <g>
      <path d="M463 761Q513 778 488 817Q469 849 407 819Q378 795 408 783"/>
      <use href="#water" transform={`translate(500 ${682+265*ease(p*1.6)}) scale(${.65*(1-ease((p-.3)*3))})`}/>
      <use href="#star" transform={`translate(555 530) scale(${ease((p-.5)*4)})`}/>
    </g>}
  </g>;
}
