import type { CourtShot } from '../src/script';
import { PaddleBall, PaddlePlayer, type PaddlePose } from './PaddlePlayer';
import type { Word } from './Short';

type Point = [number, number];
type Props = { shot: CourtShot; heading: string; opening: boolean; progress: number; line: Word[]; time: number };
const lime = '#e2ff35';
const coral = '#ff805e';
const ivory = '#fffdf3';
const ink = '#081427';

// Court coordinates are in the camera plane. The middle waypoint is the disputed contact.
function pathAt(points: [Point, Point, Point], t: number, arc: number): Point {
  const i = t < .5 ? 0 : 1;
  const u = 2 * t - i;
  const [x, y] = points[i];
  const [x2, y2] = points[i + 1];
  return [x + (x2 - x) * u, y + (y2 - y) * u - 4 * u * (1 - u) * arc];
}

function Net({ x, y, width, height }: { x: number; y: number; width: number; height: number }) {
  return <g transform={`translate(${x} ${y})`}>
    <rect width={width} height={height} fill="url(#mesh)" />
    <path d={`M0 0Q${width/2} 12 ${width} 0`} stroke={ivory} strokeWidth={12} fill="none" />
    {[0, width].map(left => <g key={left} transform={`translate(${left} -12)`}>
      <rect x={-14} width={28} height={height + 30} rx={6} fill={ink} />
      <path d="M-9 7V36" stroke="#677790" strokeWidth={6} />
    </g>)}
  </g>;
}

function Player({ x, y, size, pose, phase, rival = false }: { x: number; y: number; size: number; pose: PaddlePose; phase: number; rival?: boolean }) {
  return <g transform={`translate(${x} ${y}) scale(${rival ? -size : size} ${size})`}>
    <PaddlePlayer pose={pose} phase={phase} rival={rival} />
  </g>;
}

export function PaddleCourt({ shot, heading, opening, progress, line, time }: Props) {
  const reaction = ['protest','smug','ready','follow'].includes(shot);
  const wide = ['serve','short','tape','return','rush','post','winner'].includes(shot);
  const close = ['hand','body','double','miss'].includes(shot);
  const baseline = shot === 'foot' || shot === 'drop' || shot === 'long';
  const side = shot === 'line' || shot === 'out';
  // Freeze the opening on impact, then rewind and play the exchange in full.
  const t = !opening ? progress : progress < .14 ? .5 : progress < .28 ? (.28 - progress) / .28 : (progress - .28) / .72;
  const phase = Math.max(0, Math.min(t, 1));
  const hit = Math.max(0, 1 - Math.abs(phase - .5) * 6);
  const zoom = 1 + .045 * progress + (opening ? .04 * hit : 0);
  let x = 402, y = 1240, size = 1.8;
  let pose: PaddlePose = 'swing';
  let route: [Point, Point, Point] = [[970, 620], [681, 898], [985, 640]];
  let focus: Point | undefined;
  let arc = 55, radius = 34;
  let accent = lime;
  let net: React.ReactNode;
  if (reaction) {
    pose = shot === 'smug' ? 'celebrate' : shot === 'protest' ? 'protest' : shot === 'follow' ? 'follow' : 'ready';
    x = 540; y = 1435; size = shot === 'smug' ? 1.98 : 2.17;
  } else if (wide) {
    // Far baseline 565, far kitchen line 802, net 940, near kitchen line 1100, near baseline 1390.
    x = 263; y = 1420; size = 1.08; radius = 24;
    net = <Net x={116} y={815} width={848} height={125} />;
    switch (shot) {
      case 'serve': route = [[430, 1215], [710, 689], [800, 550]]; break;
      case 'short': route = [[430, 1215], [706, 787], [785, 650]]; accent = coral; break;
      case 'tape': route = [[430, 1215], [588, 795], [700, 723]]; arc = 76; break;
      case 'post': route = [[430, 1215], [953, 850], [832, 1020]]; accent = coral; break;
      case 'winner': y = 1190; route = [[430, 985], [350, 710], [272, 520]]; break;
      case 'return': pose = 'ready'; route = [[670, 470], [515, 1290], [416, 1210]]; break;
      case 'rush': y = 1210; route = [[670, 470], [430, 1005], [710, 690]]; accent = coral; break;
    }
    focus = route[1];
  } else if (close) {
    x = 462; y = 1410; size = 2.05; radius = 43; arc = 20;
    const contact: Point = shot === 'hand' ? [686, 1155] : shot === 'body' ? [462, 960] : [780, 1020];
    route = [[980, 795], contact, [980, 580]];
    if (shot === 'body') { pose = 'ready'; accent = coral; route[2] = [640, 1390]; }
    if (shot === 'miss') { route = [[980, 1230], [728, 1210], [103, 1290]]; accent = coral; }
    if (shot === 'double') route[1][0] += Math.sin(phase * Math.PI * 18) * hit * 24;
    focus = route[1];
  } else if (side || shot === 'long' || shot === 'bounce') {
    x = 312; y = 1050; size = 1.36; pose = 'reach'; arc = 125;
    const bounce: Point = shot === 'out' ? [829, 1230] : shot === 'line' ? [743, 1230] : shot === 'long' ? [683, 1195] : [668, 1260];
    route = [shot === 'bounce' ? [511, 1130] : [919, 582], bounce, [453, 1360]];
    focus = bounce;
    if (shot === 'out' || shot === 'bounce') accent = coral;
  } else if (shot === 'net' || shot === 'reach' || shot === 'spin') {
    x = 315; y = 1310; size = 1.76; pose = 'reach';
    net = <Net x={630} y={1000} width={570} height={310} />;
    route = [[1010, 829], [690, 1080], [965, 565]];
    focus = [665, 1030]; accent = coral;
    if (shot === 'net') { pose = 'swing'; x = 395; y = 1330; route[1] = [668, 949]; }
    if (shot === 'spin') { pose = 'ready'; x = 274; route = [[955, 813], [527, 1293], [975, 854]]; focus = route[1]; accent = lime; arc = 360; }
  } else {
    switch (shot) {
      case 'toe': case 'foot': focus = [x + 103, 1228]; accent = coral; break;
      case 'momentum':
        y = 1360 - 340 * phase; pose = 'fall';
        route = [[990, 819], [771, 920], [981, 520]]; focus = [x + 225, y]; accent = coral; break;
      case 'reset': y = 1050 + 290 * Math.min(1, phase * 2); pose = 'ready'; focus = [x, y]; break;
      case 'volley': y = 1340; route[1] = [681, 998]; focus = [x + 100, y]; break;
      case 'dink': y = 1090; pose = 'reach'; route = [[987, 728], [827, 1060], [771, 856]]; focus = route[1]; break;
      case 'drop': y = 1325; pose = 'reach'; route = [[774, 856], [766, 1250], [771, 1091]]; focus = route[1]; arc = 5; break;
    }
  }
  const [bx, by] = pathAt(route, phase, arc);
  const ball = !reaction && shot !== 'reset';
  const caption = line.map(w => w.text).join(' ');
  const playerPhase = ['serve','short','tape','post','winner'].includes(shot) ? .5 + phase / 2 : shot === 'drop' || shot === 'dink' ? phase / 2 : phase;
  const shadow = { stroke: '#081427', strokeWidth: 16, paintOrder: 'stroke', strokeLinejoin: 'round' } as const;
  return <svg viewBox="0 0 1080 1920" width={1080} height={1920} style={{ fontFamily: 'Lato, Arial, sans-serif', fontWeight: 900 }}>
    <defs>
      <linearGradient id="arena" x2="0" y2="1"><stop stopColor="#060f1c"/><stop offset=".48" stopColor="#203951"/><stop offset="1" stopColor="#0a1930"/></linearGradient>
      <linearGradient id="court" x2="0" y2="1"><stop stopColor="#3565b5"/><stop offset=".6" stopColor="#579ef2"/><stop offset="1" stopColor="#1b4a89"/></linearGradient>
      <linearGradient id="fade" x2="0" y2="1"><stop stopColor="#050e1c"/><stop offset=".26" stopColor="#061427" stopOpacity="0"/><stop offset=".72" stopColor="#061427" stopOpacity="0"/><stop offset="1" stopColor="#050e1c"/></linearGradient>
      <pattern id="mesh" width="15" height="15" patternUnits="userSpaceOnUse"><path d="M0 15V0H15" stroke={ink} strokeWidth="3" fill="none" opacity=".78"/></pattern>
    </defs>
    <rect width="1080" height="1920" fill="url(#arena)" />
    <g transform={`translate(540 975) scale(${zoom}) translate(-540 -975)`}>
      <path d="M0 404H1080M0 512H1080" stroke="#7fcdc6" strokeWidth="4" opacity=".55" />
      <path d="M0 431H1080" stroke={ink} strokeWidth="50" strokeDasharray="7 114" />
      {wide ? <g stroke={ivory} strokeWidth={10} strokeLinejoin="round">
        <path d="M247 565H833L1004 1390H76Z" fill="url(#court)" />
        <path d="M198 802H882L944 1100H136Z" fill="#2cd7c5" />
        <path d="M540 565V802M540 1100V1390"/>
      </g> : <g stroke={ivory} strokeWidth={16}>
        <path d="M-500 680H1580L2100 2000H-900Z" fill="url(#court)"/>
        {!baseline && !side && !close && !reaction && shot !== 'bounce' && <path d={net ? 'M125 680H1450V2000H-148Z' : 'M-250 722H1350V1228H-250Z'} fill="#34daca" />}
        {baseline && <path d="M-420 1228H1500V2000H-420Z" fill="#284968"/>}
        {side && <path d="M615 680L933 2000H1650V680Z" fill="#284968" />}
        {!side && !net && <path d="M92 680L-190 2000" />}
      </g>}
      {wide && <Player x={792} y={612} size={.58} pose={shot === 'return' || shot === 'rush' ? 'swing' : 'ready'} phase={.5 + phase / 2} rival />}
      {net}
      {shot === 'spin' && <g fill="none" stroke={ivory} strokeWidth={11} strokeLinecap="round" strokeLinejoin="round">
        <path d="M955 813Q741 333 527 1293Q751 353 975 854" strokeDasharray="16 26" />
        <path d="M904 827L975 854L977 782" />
      </g>}
      <Player x={x} y={y} size={size} pose={pose} phase={playerPhase} rival={shot === 'protest'} />
      {ball && <>
        <polyline points={Array.from({ length: 10 }, (_, j) => pathAt(route, Math.max(0, phase - .11 + j * .012), arc).join(',')).join(' ')} fill="none" stroke={lime} opacity={.48} strokeWidth={radius * .64} strokeLinecap="round" />
        <g transform={`translate(${bx} ${by}) scale(${radius})`}><PaddleBall spin={phase * 450} /></g>
      </>}
      {focus && <g transform={`translate(${focus.join(' ')})`} fill="none" strokeLinecap="round" opacity={.55 + .45 * hit}>
        {[ink, opening ? '#ffbb61' : accent].map((color,i) => <g key={color} stroke={color} strokeWidth={i ? 9 : 17}>
          <circle r={(shot === 'reset' ? 171 : shot === 'post' ? 59 : 84) + 11 * hit}/>
          {shot !== 'reset' && <path d={focus[0] > 730 ? 'M-224 -99Q-212 -45 -110 -29L-145 -68M-110 -29L-160 -10' : 'M222 110Q150 133 99 58L104 107M99 58L146 79'}/>}
        </g>)}
      </g>}
    </g>
    <rect width="1080" height="1920" fill="url(#fade)" />
    <path fill={lime} d="M72 150l16-32h16l-16 32zm24 0 16-32h16l-16 32z" />
    <text x="139" y="150" fill={ivory} fontSize="36" letterSpacing="2">PADDLE IQ</text>
    {shot !== 'follow' && <text {...shadow} x="540" y="315" textAnchor="middle" fill={opening ? lime : ivory} fontSize={Math.min(102, 1340 / heading.length)}>{heading.toUpperCase()}</text>}
    <text {...shadow} x="540" y="1634" textAnchor="middle" fontSize={Math.min(80, 1530 / Math.max(1, caption.length))}>
      {line.map((word,i) => <tspan key={i} fill={time >= word.start && time < word.end ? '#ffe287' : ivory}>{i ? ' ' : ''}{word.text}</tspan>)}
    </text>
  </svg>;
}
