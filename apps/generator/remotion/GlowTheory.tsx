import { useMemo } from 'react';
import { Barrier, ease, type BeautyShot } from './Barrier';
import { PuppyHead, Vanity } from './Vanity';
import type { Word } from './Short';
import type { Episode } from '../src/script';
import { Sun } from './Sun';
import { Clean } from './Clean';
import { Dry } from './Dry';
import { Routine } from './Routine';
import { Breakouts } from './Breakouts';
import { Pores } from './Pores';
import { Clues } from './Clues';
import { Labels } from './Labels';
import { BodyCare } from './BodyCare';
import { Timing } from './Timing';
import { Moisturizer, ProductGrid } from './Moisturizer';
import { HairCare } from './HairCare';
import { DriverWindow } from './DriverWindow';
import { Collagen } from './Collagen';
import { Shedding } from './Shedding';

const ink = '#492d25';
const paper = '#fff8eb';
const drops = [0, 1, 2, 3, 4];
// Each episode camera draws its own steps; the pilot keeps its shared shots below.
const scenes = {
  'missed-ears': Sun, 'pool-spf': Sun,
  'face-wash': Clean, 'brush-day': Clean,
  'lip-balm': Dry, 'hot-shower': Dry,
  'retinol-pace': Routine, 'patch-test': Routine,
  hairline: Breakouts, 'gym-skin': Breakouts,
  'patch-myth': Pores, 'nose-dots': Pores,
  'nail-eyes': Clues, 'lime-sun': Clues,
  'hidden-scent': Labels, 'tinted-spf': Labels,
  'back-wash': BodyCare, 'arm-bumps': BodyCare,
  'bedtime-sweat': Timing, 'spot-treatment': Timing, 'antiperspirant-timing': Timing,
  'moisturizer-timing': Moisturizer,
  'scalp-shampoo': HairCare, 'towel-friction': HairCare,
  'driver-window': DriverWindow, 'menopause-collagen': Collagen, 'delayed-shedding': Shedding,
} satisfies Record<Episode, unknown>;

function Artwork() {
  return <defs>
    <g id="water" strokeWidth="5.5">
      <path d="M0 -57C-7 -40 -42 -10 -42 13A42 39 0 0 0 42 13C42 -10 7 -40 0 -57Z" fill="#a1e1ef"/>
      <path d="M-23 -1L-17 -10" stroke="#fffefa" strokeWidth="8"/>
    </g>
    <g id="buddy" strokeWidth="4.5">
      <use href="#water"/>
      <circle cx="-14" cy="13" r="2" fill={ink}/><circle cx="14" cy="13" r="2" fill={ink}/>
      <path d="M-5 17Q0 24 5 17" strokeWidth="3.2"/>
      <path d="M-26 22H-21M21 22H26" stroke="#ffac91" strokeWidth="6"/>
    </g>
    <path id="star" d="M0 -35Q5 -4 27 0Q4 4 0 35Q-5 4 -27 0Q-4 -5 0 -35Z" fill="#ffca60" strokeWidth="4.5"/>
    <g id="still" strokeWidth="12" transform="translate(33 2) rotate(-4 315 248)">
      <path d="M195 215C193 193 144 208 144 231C143 247 190 240 185 261C180 286 131 285 133 263M224 213Q200 293 228 268M200 233L239 231M256 233L247 273M261 208L260 211M295 201L278 272M326 200L310 272M409 209L395 276M399 241C384 223 361 248 363 268C365 287 391 267 399 241M432 237L425 275Q432 234 457 236M477 238Q457 300 497 259L506 238Q496 304 471 307Q458 308 459 295M528 226C531 200 575 206 567 226C561 243 538 240 539 258M536 277L536 279"/>
    </g>
  </defs>;
}

function Ingredients({ time, p, pair }: { time: number; p: number; pair: boolean }) {
  if (pair) return <g strokeWidth="6.5">
    <g transform={`translate(203 ${626+12*Math.sin(time*4)}) scale(${ease(p*5)})`}>
      <rect x="-98" y="-68" width="196" height="136" rx="39" fill="#ffbc53"/>
      <path d="M-76 -27Q-76 -46 -54 -46" stroke="#fff5c5" strokeWidth="11"/>
      <circle cx="-31" r="4" fill={ink}/><circle cx="31" r="4" fill={ink}/><path d="M-12 6Q0 22 12 6"/>
      <text y="163" stroke="none" fill={ink} fontSize="41">Ceramides</text>
    </g>
    <path d="M341 626H379M360 607V645" opacity={ease((p-.27)*8)}/>
    <g transform={`translate(514 ${626+12*Math.cos(time*4)}) scale(${ease((p-.44)*5)})`}>
      <path d="M-105 24C-107 -41 -18 -22 15 -107Q30 -69 53 -58Q115 -28 104 27C94 83 -94 91 -105 24Z" fill="#fffefa"/>
      <path d="M-72 -22Q13 -39 32 -75" stroke="#eadaca" strokeWidth="9"/>
      <circle cx="-31" r="4" fill={ink}/><circle cx="31" r="4" fill={ink}/><path d="M-12 6Q0 22 12 6"/>
      <text y="163" stroke="none" fill={ink} fontSize="41">Petrolatum</text>
    </g>
    <use href="#star" transform={`translate(112 475) scale(${.76+.26*Math.sin(time*5)})`}/>
    <use href="#star" transform={`translate(613 484) scale(${ease((p-.56)*6)})`}/>
  </g>;

  return <g transform={`translate(360 ${650+11*Math.sin(time*4)})`}>
    {drops.map(i => {
      const angle = i*72-71+Math.sin(time*2)*8;
      const radius = 267-129*ease((p-i*.04)*3);
      const drift = i===1 ? ease((p-.48)*2.1) : 0;
      return <g key={i} transform={`translate(${drift*69} ${-237*drift}) rotate(${angle})`}>
        <path d={`M0 -105V${-radius+63}`} strokeDasharray="5 16" stroke="#c2876d" opacity={1-ease(p*3)}/>
        <use href="#buddy" transform={`translate(0 ${-radius}) rotate(${-angle})`}/>
      </g>;
    })}
    <path d="M0 -110C-22 -71 -85 -19 -85 24C-85 120 85 120 85 24C85 -19 22 -71 0 -110Z" fill="#d2bdf5"/>
    <path d="M-48 -5L-33 -27" stroke="#fffefa" strokeWidth="14"/>
    <circle cx="-26" cy="27" r="4" fill={ink}/><circle cx="26" cy="27" r="4" fill={ink}/>
    <path d={p<.6 ? 'M-10 34Q0 48 10 34' : 'M-10 41Q0 32 10 41'} strokeWidth="5"/>
  </g>;
}

function Follow({ time, p }: { time: number; p: number }) {
  const hug = Math.sin(Math.PI * ease(p * 1.6));
  return <g fill="#fffefa">
    <ellipse cx="357" cy="953" rx="230" ry="24" fill="#f4e1ca" stroke="none"/>
    <path transform={`rotate(${13*Math.sin(time*14)} 493 882)`} d="M468 847Q523 802 551 843Q585 886 497 913"/>
    <path d="M234 721C184 780 183 898 251 922Q353 955 467 918C525 898 533 777 478 722"/>
    <PuppyHead time={time} tilt={-5+8*hug} mood="happy" patch/>
    <path d="M196 837Q169 829 179 863Q193 937 227 950Q277 969 285 919Q291 881 248 854Q218 830 196 837ZM469 849Q532 816 539 855C546 890 499 962 461 955Q412 943 436 889Q444 866 469 849Z"/>
    <g transform={`translate(356 ${833-13*hug}) scale(${1+.12*hug}) translate(-356 -833)`}>
      <path d="M356 912C322 886 229 830 273 777Q308 742 355 784C391 736 458 760 453 810Q449 849 356 912Z" fill="#ff9a82"/>
      <path d="M230 751C188 771 200 829 270 838C318 845 331 796 290 779L256 766M484 744C536 771 514 829 444 837C396 844 383 795 424 778L457 764"/>
    </g>
    {[-1,1].map(side => <use key={side} href="#star" transform={`translate(${360+side*207} ${414-25*hug}) scale(${.75+.32*Math.sin(time*7+side)})`}/>)}
    <text x="360" y="1075" fontSize="49" stroke="none" fill={ink}>Glow Theory</text>
  </g>;
}

function captions(words: Word[]) {
  const phrases: Word[][] = [];
  let length = 0;
  const stop = /[.!?,]$/;
  for (const [i, word] of words.entries()) {
    const last = phrases.at(-1);
    const next = words[i+1];
    // Keep short endings like "water loss." in a single caption.
    const orphan = next && stop.test(next.text) && !stop.test(word.text) && length+word.text.length+1+next.text.length > 24;
    if (!last || length + word.text.length > 24 || stop.test(last.at(-1)!.text) || orphan) {
      phrases.push([word]);
      length = word.text.length + 1;
      continue;
    }
    last.push(word);
    length += word.text.length + 1;
  }
  return phrases;
}

export function GlowTheory({ visual, time, progress: p, elapsed, words }: {
  visual: BeautyShot; time: number; progress: number; elapsed: number; words: Word[];
}) {
  const { camera, heading, step } = visual;
  const Scene = camera in scenes ? scenes[camera as Episode] : undefined;
  const phrases = useMemo(() => captions(words), [words]);
  const phrase = phrases.findLast(line => line[0].start <= time);
  const wall = ['city','cells','lipids','escape','repair','seal'].includes(camera);
  const intro = !Scene && heading === 'Still dry?';
  const reveal = camera==='dive' ? ease((p-.21)*4) : 0;
  // Leave the middle of the wall clear for the escaping droplets.
  const side = camera==='escape' ? ease(p*4) : camera==='repair' ? 1-ease((p-.52)*2.1) : 0;
  const angle = Math.sin(time*3)*3 + side*11;
  const picks = camera === 'moisturizer-picks';
  const frame = <svg viewBox="0 0 720 1280" width="100%" height="100%" textAnchor="middle" style={{ fontFamily: 'Chalkboard SE, Chalkboard, sans-serif', fontWeight: 600 }}>
    <rect width="720" height="1280" fill={paper}/>
    <g stroke={ink} strokeWidth="6.8" strokeLinejoin="round" strokeLinecap="round" fill="none">
      <Artwork/>
      {picks ? <Vanity time={time} camera="damp" p={.25+.25*p}/> :
      camera === 'follow' ? <Follow time={time} p={p}/> : camera.endsWith('-picks') ? <Moisturizer time={time} step={3} p={p}/> :
      Scene ? <Scene camera={camera} step={step!} time={time} p={p}/> : wall ? <>
        <g transform={`translate(${360-side*163} ${527+Math.sin(time*3)*5-(camera==='seal'?44*ease(p*3):0)}) scale(${.65-.14*side}) translate(-357 -620)`}>
          <path d="M245 723Q221 749 224 804Q357 819 486 804Q489 749 470 723" fill="#fffefa"/>
          <PuppyHead time={time} tilt={angle} mood={side>.3 ? 'surprised' : camera==='seal' ? 'happy' : 'curious'}/>
        </g>
        <Barrier camera={camera} p={p} time={time}/>
      </> : camera==='attract' || camera==='pair' ? <Ingredients time={time} p={p} pair={camera==='pair'}/> :
        <Vanity time={time} camera={camera} p={p}/>}
      {camera==='dive' && <>
        <circle cx="360" cy="659" r={831*reveal} fill={paper} stroke="#ffb47d"/>
        <rect y="1006" width="720" height="274" stroke="none" fill={paper}/>
        <g transform={`translate(360 ${654+Math.sin(time*5)*11}) scale(${reveal})`}>
          <use href="#buddy" transform={`translate(0 ${-193*ease((p-.57)*2.5)}) scale(${2.66-.8*p})`}/>
          {[-1,1].map(sign => <path key={sign} transform={`scale(${sign} 1) translate(${-ease((p-.53)*3)*41} 0)`} d="M-172 182C-204 118 -171 32 -105 50L-53 75C12 102 -34 184 -89 207Q-143 228 -172 182Z" fill="#fffefa"/>)}
          <path d="M-10 34L-16 97M36 38L30 81" stroke="#62bace" opacity={ease((p-.64)*4)}/>
        </g>
      </>}
      {picks ? null : intro ? <>
        <use href="#still"/>
        <path d="M401 326Q468 309 534 315" stroke="#fa9350" strokeWidth="8" pathLength="1" strokeDasharray={`${ease(time*3)} 1`}/>
      </> : <g opacity={camera==='dive' ? ease((reveal-.67)*3) : 1} transform={`translate(360 ${253+11*(1-ease(p*6))}) rotate(-3) skewX(-7)`}>
        <text fontSize={Math.min(84,1040/heading.length)} stroke="none" fill={ink}>{heading}</text>
        <path d="M30 44Q116 32 179 41" stroke="#fa9350" strokeWidth="8" pathLength="1" strokeDasharray={`${ease(p*5)} 1`}/>
      </g>}
    </g>
    {!picks && camera !== 'follow' && phrase && <text x="360" y="1081" fontFamily="Avenir Next, Arial, sans-serif" fontWeight="600" fontSize="43" letterSpacing="-.7">
      {phrase.map((w,i) => <tspan key={i} fill={time>=w.start && time<w.end ? '#b34a21' : ink}>{i ? ' ' : ''}{w.text}</tspan>)}
    </text>}
  </svg>;
  return picks ? <ProductGrid elapsed={elapsed}>{frame}</ProductGrid> : frame;
}
