'use client';

import { useState } from 'react';

const bars = ['M0 0h4v16H0z', 'M4 12h4v4H4z', 'M8 4h4v12H8z', 'M12 12h4v4h-4z', 'M16 0h4v16h-4z'];

export function LogoPlay() {
  const [lit, setLit] = useState([2]);
  const [tilt, setTilt] = useState([0, 0]);
  return (
    <button
      type="button"
      aria-label="Light up the next part of the Workhuddle logo"
      className="w-48 cursor-pointer p-4 transition-transform duration-150 motion-reduce:transform-none!"
      style={{ transform: `perspective(600px) rotateX(${tilt[0]}deg) rotateY(${tilt[1]}deg)` }}
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        setTilt([
          ((r.top + r.height / 2 - e.clientY) / r.height) * 30,
          ((e.clientX - r.left - r.width / 2) / r.width) * 30,
        ]);
      }}
      onPointerLeave={() => setTilt([0, 0])}
      onClick={() =>
        setLit(
          lit.length === bars.length ? [] : [...lit, bars.findIndex((_, i) => !lit.includes(i))],
        )
      }
    >
      <svg viewBox="0 0 20 16" className="w-full">
        {bars.map((d, i) => (
          <path
            key={d}
            d={d}
            className="transition-[fill] duration-300"
            fill={lit.includes(i) ? 'var(--primary)' : 'currentColor'}
          />
        ))}
      </svg>
    </button>
  );
}
