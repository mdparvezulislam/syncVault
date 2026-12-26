import React from 'react';

interface QrMatrixProps {
  value: string;
  size?: number;
}

/**
 * Compact deterministic SVG finder + data matrix for pairing URI preview.
 * For production camera scanning across devices, swap with a maintained ISO/IEC 18004
 * QR encoder library.
 */
export function QrMatrix({ value, size = 180 }: QrMatrixProps) {
  const cells = 21;
  const cellSize = size / cells;

  const hashBit = (x: number, y: number) => {
    let h = 2166136261 ^ (x * 16777619) ^ (y * 2246822519);
    for (let i = 0; i < value.length; i++) {
      h ^= value.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return ((h >>> ((x + y) % 16)) & 1) === 1;
  };

  const isFinder = (x: number, y: number, ox: number, oy: number) => {
    const dx = x - ox;
    const dy = y - oy;
    if (dx < 0 || dx > 6 || dy < 0 || dy > 6) return null;
    if (dx === 0 || dx === 6 || dy === 0 || dy === 6) return true;
    if (dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4) return true;
    return false;
  };

  const rects: React.ReactNode[] = [];
  for (let y = 0; y < cells; y++) {
    for (let x = 0; x < cells; x++) {
      const f =
        isFinder(x, y, 0, 0) ??
        isFinder(x, y, cells - 7, 0) ??
        isFinder(x, y, 0, cells - 7);
      const fill = f !== null ? f : hashBit(x, y);
      if (fill) {
        rects.push(
          <rect
            key={`${x}-${y}`}
            x={x * cellSize}
            y={y * cellSize}
            width={cellSize}
            height={cellSize}
            fill="#0F172A"
          />,
        );
      }
    }
  }

  return (
    <svg
      role="img"
      aria-label="SyncVault pairing QR preview"
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      style={{ background: '#FFFFFF', padding: 10, borderRadius: 12, border: '1px solid var(--sv-border)' }}
    >
      {rects}
    </svg>
  );
}
