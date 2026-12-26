// The threads on screen as an SVG for pen plotters: one layer per ink.

const simplify = (points, tolerance) => {
  // Ramer-Douglas-Peucker, iterative
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = points[a];
    const dx = points[b][0] - ax;
    const dy = points[b][1] - ay;
    const len = Math.hypot(dx, dy) || 1e-6;
    let worst = 0;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const px = points[i][0] - ax;
      const py = points[i][1] - ay;
      const along = (px * dx + py * dy) / len;
      const d = along < 0 || along > len ? Math.hypot(px, py) : Math.abs(px * dy - py * dx) / len;
      if (d > worst) { worst = d; at = i; }
    }
    if (worst > tolerance) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
};

export function threadsSvg({ threads, width, height }, theme) {
  const layers = [
    { id: 'one-side', color: theme.colors.inkA, test: (o) => o < -0.33 },
    { id: 'undecided', color: theme.colors.inkMid, test: (o) => Math.abs(o) <= 0.33 },
    { id: 'other-side', color: theme.colors.inkB, test: (o) => o > 0.33 },
  ];
  const tolerance = height / 4000;
  const stroke = (height / 1400).toFixed(2);
  const onPage = ([x, y]) => x >= 0 && x <= width && y >= 0 && y <= height;
  const body = layers.map((layer) => {
    const paths = threads
      .filter((t) => layer.test(t.opinion) && t.points.some(onPage))
      .map((t) => `<path d="M${simplify(t.points, tolerance).map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('L')}"/>`);
    return `<g id="${layer.id}" stroke="${layer.color}">${paths.join('\n')}</g>`;
  });
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<rect id="paper" width="${width}" height="${height}" fill="${theme.colors.paperBottom}"/>`,
    `<clipPath id="page"><rect width="${width}" height="${height}"/></clipPath>`,
    `<g clip-path="url(#page)" fill="none" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">`,
    ...body,
    '</g></svg>',
  ].join('\n');
}
