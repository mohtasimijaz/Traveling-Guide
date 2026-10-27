import React from 'react';
import { View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import type { Category } from '@/lib/types';
import { categoryStyle } from '@/theme';

/**
 * Flat illustrations shown until a place has a real photo. One scene per category,
 * drawn at any size so they stay crisp on every screen.
 */
export function Illustration({ category, kind, width, height }: { category: Category; kind?: string; width: number; height: number }) {
  const c = categoryStyle[category];
  return (
    // Decorative: hidden from screen readers. The wrapper carries aria-hidden because SVG elements on web don't accept it.
    <View aria-hidden style={{ width, height }}>
    <Svg width={width} height={height} viewBox="0 0 200 120" preserveAspectRatio="xMidYMid slice">
      <Rect x="0" y="0" width="200" height="120" fill={c.solid} />
      <Circle cx="168" cy="18" r="44" fill="#FFFFFF" opacity={0.12} />
      <Circle cx="24" cy="116" r="34" fill="#000000" opacity={0.08} />
      {category === 'eat' ? <Food kind={kind} /> : category === 'stay' ? <Stay /> : category === 'visit' ? <Visit kind={kind} /> : <Need />}
    </Svg>
    </View>
  );
}

function Food({ kind }: { kind?: string }) {
  if (kind === 'cafe') {
    return (
      <>
        <Path d="M78 52 L122 52 L118 92 Q100 98 82 92 Z" fill="#0B1F2A" />
        <Path d="M122 60 Q136 62 134 74 Q132 84 119 82" stroke="#0B1F2A" strokeWidth={6} fill="none" />
        <Path d="M90 44 q-5 -7 0 -14 M100 42 q-5 -7 0 -14 M110 44 q-5 -7 0 -14" stroke="#FFE2D3" strokeWidth={3} fill="none" strokeLinecap="round" />
      </>
    );
  }
  return (
    <>
      <Path d="M90 44 q-5 -7 0 -14 M100 40 q-5 -7 0 -14 M110 44 q-5 -7 0 -14" stroke="#FFE2D3" strokeWidth={3} fill="none" strokeLinecap="round" />
      <Path d="M62 66 Q100 50 138 66 Z" fill="#F4C27A" />
      <Circle cx="86" cy="60" r="4" fill="#E39A3B" />
      <Circle cx="104" cy="56" r="3.5" fill="#FFFFFF" />
      <Circle cx="118" cy="61" r="4" fill="#8DB65A" />
      <Path d="M58 66 L142 66 Q137 100 100 102 Q63 100 58 66 Z" fill="#0B1F2A" />
      <Path d="M70 76 L130 76" stroke="#F26B3A" strokeWidth={3} strokeLinecap="round" />
    </>
  );
}

function Stay() {
  return (
    <>
      <Rect x="66" y="34" width="68" height="70" rx="4" fill="#F7F3EC" />
      {[0, 1, 2].map((r) =>
        [0, 1, 2].map((col) => <Rect key={`${r}-${col}`} x={74 + col * 20} y={42 + r * 16} width="12" height="9" rx="2" fill="#0B1F2A" opacity={0.75} />)
      )}
      <Rect x="92" y="90" width="16" height="14" fill="#0B1F2A" />
      <Rect x="0" y="104" width="200" height="16" fill="#000000" opacity={0.15} />
    </>
  );
}

function Visit({ kind }: { kind?: string }) {
  if (kind === 'beach') {
    return (
      <>
        <Circle cx="100" cy="58" r="22" fill="#F26B3A" />
        <Rect x="0" y="70" width="200" height="50" fill="#0B1F2A" opacity={0.35} />
        <Path d="M0 82 Q25 74 50 82 T100 82 T150 82 T200 82 M0 98 Q25 90 50 98 T100 98 T150 98 T200 98" stroke="#FFFFFF" strokeWidth={3} fill="none" opacity={0.6} />
      </>
    );
  }
  if (kind === 'park' || kind === 'garden') {
    return (
      <>
        <Circle cx="76" cy="62" r="20" fill="#2E8B57" />
        <Circle cx="112" cy="54" r="26" fill="#3FA06B" />
        <Rect x="74" y="78" width="4" height="22" fill="#0B1F2A" />
        <Rect x="110" y="76" width="5" height="24" fill="#0B1F2A" />
        <Rect x="0" y="100" width="200" height="20" fill="#000000" opacity={0.15} />
      </>
    );
  }
  // Generic landmark: a domed hall with arches.
  return (
    <>
      <Path d="M64 60 L100 36 L136 60 Z" fill="#F7F3EC" />
      <Rect x="92" y="24" width="16" height="14" fill="#F7F3EC" />
      <Rect x="66" y="60" width="68" height="44" fill="#F7F3EC" />
      <Path d="M76 104 V84 Q83 74 90 84 V104 Z M95 104 V80 Q100 72 105 80 V104 Z M110 104 V84 Q117 74 124 84 V104 Z" fill="#0B1F2A" opacity={0.8} />
      <Rect x="0" y="104" width="200" height="16" fill="#000000" opacity={0.15} />
    </>
  );
}

function Need() {
  return (
    <>
      <Rect x="70" y="40" width="60" height="50" rx="12" fill="#F7F3EC" />
      <Rect x="96" y="50" width="8" height="30" rx="2" fill="#0B1F2A" />
      <Rect x="85" y="61" width="30" height="8" rx="2" fill="#0B1F2A" />
    </>
  );
}
