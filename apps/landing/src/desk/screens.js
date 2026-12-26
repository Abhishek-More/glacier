// What each app draws over a playing video. A screen is 333 x 724, the shape of the iPhone 17 display,
// and the video fills the top 592 of it.
const SANS = '"Radio Canada Big", system-ui, sans-serif';
export const SCREEN = [333, 724];

// 24 x 24 line icons
const ICONS = {
  heart: 'M12 20.6C5 15.6 2.4 12 2.4 8.6c0-3 2.3-5.1 5-5.1 1.9 0 3.6 1 4.6 2.7 1-1.7 2.7-2.7 4.6-2.7 2.7 0 5 2.1 5 5.1 0 3.4-2.6 7-9.6 12Z',
  thumb: 'M7 10.5v10H3.2v-10ZM7 10.8 10.8 3c1.7 0 2.8 1.3 2.5 2.9l-.7 3.6h6.2c1.4 0 2.4 1.2 2.1 2.5l-1.6 6.8c-.3 1-1.1 1.7-2.2 1.7H7',
  bubble: 'M20.6 20.6 19 16.3a8.9 8.9 0 1 0-2.9 2.8Z',
  note: 'M3 4.2h18v12.6h-8.6L8 20.6v-3.8H3ZM7 8.6h10M7 12.4h6.5',
  arrow: 'M13 5v4.2C6.6 10 3.9 14.4 3 19.6c2.3-3.6 5.4-5.3 10-5.3v4.3l8.6-6.9Z',
  plane: 'M21.6 2.8 10.7 13.3M21.6 2.8 14.9 21.4l-4.2-8.1L2.5 9.3Z',
  repost: 'M4 12V9.4A3.4 3.4 0 0 1 7.4 6H19M16 3l3 3-3 3M20 12v2.6a3.4 3.4 0 0 1-3.4 3.4H5M8 21l-3-3 3-3',
  home: 'M3.5 10.4 12 3.4l8.5 7v10.2h-6v-6.2h-5v6.2h-6Z',
  search: 'M16 16l5 5M18.2 10.6a7.6 7.6 0 1 1-15.2 0 7.6 7.6 0 0 1 15.2 0Z',
  shorts: 'M15.6 2.8 7 7.3c-3.3 1.8-3 5.9-.2 7.1-1.9 1.5-2.2 4.2-.6 5.9 1.4 1.5 3.4 1.7 5 .8l8.3-4.4c3.3-1.8 3-5.9.2-7.1 1.9-1.5 2.2-4.2.6-5.9-1.3-1.5-3.3-1.7-4.7-.9ZM10.4 9.2v5.6l4.7-2.8Z',
  reels: 'M6.5 3h11A3.5 3.5 0 0 1 21 6.5v11a3.5 3.5 0 0 1-3.5 3.5h-11A3.5 3.5 0 0 1 3 17.5v-11A3.5 3.5 0 0 1 6.5 3ZM3 8h18M8.5 3l3 5M14.5 3l3 5M10 11.3v6l5-3Z',
  library: 'M3.5 9h17v11.5h-17ZM6 6h12M8 3h8M10.5 12.2v5l4-2.5Z',
  friends: 'M8.5 11a3.6 3.6 0 1 0 0-7.2 3.6 3.6 0 0 0 0 7.2ZM2 20c0-4 2.7-6.3 6.5-6.3S15 16 15 20ZM16 10.8a3 3 0 1 0-.6-5.9M17.4 14c2.8.4 4.6 2.5 4.6 6h-4',
  bell: 'M5 17c1.5-1.7 1.5-3.6 1.5-6.4a5.5 5.5 0 0 1 11 0c0 2.8 0 4.7 1.5 6.4ZM10 20.3c1 1 3 1 4 0',
  menu: 'M4 6.5h16M4 12h16M4 17.5h16',
};

export function drawScreen(app, { name, title, colour }) {
  const canvas = document.createElement('canvas');
  canvas.width = SCREEN[0] * 2;
  canvas.height = SCREEN[1] * 2;
  const x = canvas.getContext('2d');
  x.scale(2, 2);
  x.lineJoin = x.lineCap = 'round';
  x.textBaseline = 'middle';

  const icon = (id, cx, cy, size = 24, { fill = false, color = '#fff', width = 1.9 } = {}) => {
    x.save();
    x.translate(cx - size / 2, cy - size / 2);
    x.scale(size / 24, size / 24);
    x.lineWidth = width;
    x.strokeStyle = x.fillStyle = color;
    const p = new Path2D(ICONS[id]);
    if (fill) x.fill(p, 'evenodd');
    x.stroke(p);
    x.restore();
  };
  const text = (s, px, py, size = 12, weight = 600, align = 'left', color = '#fff') => {
    x.font = `${weight} ${size}px ${SANS}`;
    x.textAlign = align;
    x.fillStyle = color;
    x.fillText(s, px, py);
    return x.measureText(s).width;
  };
  const box = (px, py, w, h, r, color, line) => {
    x.beginPath();
    x.roundRect(px, py, w, h, r);
    x.fillStyle = x.strokeStyle = color;
    x.lineWidth = line;
    line ? x.stroke() : x.fill();
  };
  const avatar = (cx, cy, r) => {
    box(cx - r, cy - r, r * 2, r * 2, r, colour);
    text(name[0], cx, cy + 0.5, r * 1.15, 600, 'center');
  };
  const rail = (items, start, gap) => items.forEach(([id, label, fill], i) => {
    icon(id, 306, start + i * gap, 26, { fill });
    if (label) text(label, 306, start + i * gap + 22, 10.5, 600, 'center');
  });

  // Shade behind the words, then the bar under the video
  const shade = x.createLinearGradient(0, 470, 0, 592);
  shade.addColorStop(0, 'rgba(0,0,0,0)');
  shade.addColorStop(1, 'rgba(0,0,0,.6)');
  x.fillStyle = shade;
  x.fillRect(0, 470, 333, 122);
  box(0, 592, 333, 132, 0, app === 'facebook' ? '#18191a' : '#000');

  // iOS: time, signal, battery, home bar
  text('9:41', 62, 25, 17, 600, 'center');
  [4, 6.5, 9, 11.5].forEach((h, i) => box(250 + i * 5, 31 - h, 3.4, h, 1, '#fff'));
  box(277, 19, 24, 12, 4, '#fff', 1.2);
  box(279, 21, 17, 8, 2.4, '#fff');
  box(111, 709, 111, 4.5, 2.2, '#fff');

  if (app === 'youtube') {
    icon('search', 268, 66, 23);
    [60, 66, 72].forEach(y => box(304.4, y - 1.6, 3.2, 3.2, 1.6, '#fff'));
    rail([['thumb', '12K', true], ['note', '184', true], ['arrow', 'Share', true]], 384, 58);
    box(292, 542, 28, 28, 6, colour);
    avatar(28, 570, 13);
    const w = text(`@${name.toLowerCase().replace(' ', '')}`, 48, 571, 13.5);
    box(58 + w, 558, 76, 25, 12.5, '#fff');
    text('Subscribe', 96 + w, 571, 12, 600, 'center', '#0f0f0f');
    [['home', 'Home'], ['shorts', 'Shorts'], null, ['library', 'Subscriptions'], ['', 'You']].forEach((tab, i) => {
      const cx = 34 + i * 66;
      if (!tab) {
        box(cx - 17, 611, 34, 34, 17, '#272727');
        box(cx - 8, 627, 16, 2, 1, '#fff');
        box(cx - 1, 620, 2, 16, 1, '#fff');
        return;
      }
      if (tab[0]) icon(tab[0], cx, 620, 23, { fill: i === 1 });
      else avatar(cx, 620, 11);
      text(tab[1], cx, 643, 9.5, 500, 'center');
    });
  }

  if (app === 'instagram') {
    rail([['heart', '8,214'], ['bubble', '96'], ['repost', '41'], ['plane', '320']], 336, 54);
    box(294, 545, 24, 24, 6, '#fff', 2);
    box(297, 548, 18, 18, 4, colour);
    avatar(29, 546, 14);
    const w = text(name.toLowerCase().replace(' ', ''), 51, 547, 13.5);
    box(61 + w, 535, 58, 24, 8, '#fff', 1.2);
    text('Follow', 90 + w, 547, 12, 600, 'center');
    text(title, 16, 577, 13, 500);
    ['home', 'reels', 'plane', 'search'].forEach((id, i) => icon(id, 34 + i * 66, 628, 26, { width: i === 1 ? 2.6 : 1.9 }));
    avatar(298, 628, 13);
    box(283.5, 613.5, 29, 29, 14.5, '#fff', 1.5);
  }

  if (app === 'facebook') {
    text('Reels', 18, 67, 22, 600);
    icon('search', 272, 66, 23);
    avatar(308, 66, 13);
    rail([['thumb', '3.1K'], ['bubble', '58'], ['arrow', '27']], 398, 56);
    avatar(30, 543, 15);
    const w = text(name, 53, 543, 14.5);
    text('·  Follow', 60 + w, 543, 14, 600);
    text(title, 16, 575, 13, 500);
    box(14, 602, 305, 32, 16, '#3a3b3c');
    text('Write a comment…', 28, 618.5, 13, 400, 'left', '#b0b3b8');
    ['home', 'reels', 'friends', 'bell', 'menu'].forEach((id, i) => {
      const on = i === 1;
      icon(id, 34 + i * 66, 664, 25, { color: on ? '#2d88ff' : '#b0b3b8', width: on ? 2.4 : 1.9 });
    });
    box(84, 684, 32, 2.5, 1.2, '#2d88ff');
  }
  return canvas;
}
