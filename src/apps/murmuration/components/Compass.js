import React, { useMemo, useRef } from 'react';

const SIZE = 220;
const C = SIZE / 2;
const R = 74;
// The sketch's axes lean: Align points up and a little right, Seek left and a little up.
const TILT = (16 * Math.PI) / 180;
const cos = Math.cos(TILT);
const sin = Math.sin(TILT);

// seek: 1 at the left end; align: 1 at the top
const toPage = (seek, align) => [C + (-seek * cos + align * sin) * R, C + (-seek * sin - align * cos) * R];
const fromPage = (x, y) => {
  const dx = (x - C) / R;
  const dy = (y - C) / R;
  return [-(dx * cos + dy * sin), dx * sin - dy * cos];
};
const clamp = (v) => Math.min(1, Math.max(-1, v));

const PEOPLE = 90;
const bell = () => (Math.random() + Math.random() + Math.random() - 1.5) * 1.15;

/** The Mur-Mur compass: where the group's temperament sits, and how far it scatters. */
export default function Compass({ seek, align, spread, onChange }) {
  const svg = useRef(null);
  const crowd = useMemo(() => Array.from({ length: PEOPLE }, () => [bell(), bell()]), []);
  const [hx, hy] = toPage(seek, align);
  const [seekX, seekY] = toPage(1.12, 0);
  const [sepX, sepY] = toPage(-1.12, 0);
  const [alX, alY] = toPage(0, 1.12);
  const [coX, coY] = toPage(0, -1.12);

  const move = (e) => {
    const box = svg.current.getBoundingClientRect();
    const [s, a] = fromPage(((e.clientX - box.left) / box.width) * SIZE, ((e.clientY - box.top) / box.height) * SIZE);
    onChange({ seek: clamp(s), align: clamp(a) });
  };

  const onKeyDown = (e) => {
    const step = { ArrowLeft: [0.05, 0], ArrowRight: [-0.05, 0], ArrowUp: [0, 0.05], ArrowDown: [0, -0.05] }[e.key];
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    onChange({ seek: clamp(seek + step[0]), align: clamp(align + step[1]) });
  };

  return (
    <svg
      ref={svg}
      className="mm-compass"
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      role="application"
      tabIndex={0}
      aria-label={`Temperament compass. Seek ${seek.toFixed(2)}, align ${align.toFixed(2)}. Use the arrow keys to move it.`}
      onKeyDown={onKeyDown}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); move(e); }}
      onPointerMove={(e) => { if (e.buttons) move(e); }}
    >
      <circle cx={C} cy={C} r={C} fill="transparent" />
      {[0.33, 0.66, 1].map((k) => (
        <circle key={k} cx={C} cy={C} r={R * k} className="mm-ring" />
      ))}
      <line x1={seekX} y1={seekY} x2={sepX} y2={sepY} className="mm-axis" />
      <line x1={alX} y1={alY} x2={coX} y2={coY} className="mm-axis" />
      <text x={seekX - 4} y={seekY - 8} textAnchor="middle">Seek</text>
      <text x={sepX - 2} y={sepY + 17} textAnchor="middle">Separate</text>
      <text x={alX + 4} y={alY - 6} textAnchor="middle">Align</text>
      <text x={coX} y={coY + 15} textAnchor="middle">Counter culture</text>
      {crowd.map(([a, b], i) => {
        const [x, y] = toPage(clamp(seek + spread * a * 1.6), clamp(align + spread * b * 1.6));
        return <circle key={i} cx={x} cy={y} r={1.1} className="mm-person" />;
      })}
      <circle cx={hx} cy={hy} r={7} className="mm-handle" />
    </svg>
  );
}
