const PALETTE = [
  ['#2f3e33', '#e8e0cf'], ['#3b2f3f', '#ecdfc9'], ['#27364a', '#e6e2d4'],
  ['#4a2c2c', '#ecdcc3'], ['#313c2a', '#e7e6d0'], ['#3d3421', '#eee3c8'],
  ['#26353a', '#dfe8e2'], ['#472d3a', '#eeddda'], ['#2d2d2d', '#e8e0d0'],
  ['#35302f', '#e6dcc9'],
];

export function coverDataUri(book) {
  const [bg, fg] = PALETTE[book.id % PALETTE.length];
  const initials = book.title.replace(/^(The|A|An)\s+/i, '').split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const wordCount = book.title.split(/\s+/).length;
  const size = wordCount > 5 ? 16 : wordCount > 3 ? 18 : 22;
  const lines = wrapText(book.title, size);
  const lineHeight = size * 1.35;
  const blockH = lines.length * lineHeight;
  const startY = 178 - blockH / 2 + size * 0.8;
  const titleSvg = lines.map((ln, i) => `<text x="120" y="${startY + i * lineHeight}" text-anchor="middle" font-family="Georgia, serif" font-size="${size}" fill="${fg}">${escapeXml(ln)}</text>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="360" viewBox="0 0 240 360">
  <rect width="240" height="360" fill="${bg}"/>
  <rect x="10" y="10" width="220" height="340" fill="none" stroke="${fg}" stroke-opacity="0.45" stroke-width="1.5"/>
  <text x="120" y="52" text-anchor="middle" font-family="Georgia, serif" font-size="11" letter-spacing="3" fill="${fg}" fill-opacity="0.75">${initials}</text>
  <line x1="90" y1="66" x2="150" y2="66" stroke="${fg}" stroke-opacity="0.5"/>
  ${titleSvg}
  <text x="120" y="300" text-anchor="middle" font-family="Georgia, serif" font-style="italic" font-size="12" fill="${fg}" fill-opacity="0.85">${escapeXml(book.author)}</text>
  <text x="120" y="322" text-anchor="middle" font-family="Georgia, serif" font-size="9" letter-spacing="2" fill="${fg}" fill-opacity="0.55">${escapeXml(book.genre.toUpperCase())}</text>
</svg>`;
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}

function wrapText(text, size) {
  const maxChars = Math.floor(176 / (size * 0.5));
  const words = text.split(/\s+/);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? cur + ' ' + w : w;
    if (next.length > maxChars && cur) { lines.push(cur); cur = w; }
    else cur = next;
  }
  if (cur) lines.push(cur);
  return lines.slice(0, 4);
}

function escapeXml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
