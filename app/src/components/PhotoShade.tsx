import React from 'react';
import { StyleSheet } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { colors } from '@/theme';

/**
 * A soft dark fade over a photo so white text on it stays readable in any light. "up" darkens the
 * bottom (text at the bottom); "down" darkens the top.
 */
export function PhotoShade({ direction = 'up', strength = 0.82 }: { direction?: 'up' | 'down'; strength?: number }) {
  const id = `shade-${direction}-${Math.round(strength * 100)}`;
  const [top, bottom] = direction === 'up' ? [0, strength] : [strength, 0];
  return (
    <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" preserveAspectRatio="none" aria-hidden pointerEvents="none">
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={colors.ink} stopOpacity={top} />
          <Stop offset={direction === 'up' ? '0.45' : '0.1'} stopColor={colors.ink} stopOpacity={direction === 'up' ? 0.15 : strength} />
          <Stop offset={direction === 'up' ? '0.92' : '0.55'} stopColor={colors.ink} stopOpacity={direction === 'up' ? strength : 0.1} />
          <Stop offset="1" stopColor={colors.ink} stopOpacity={bottom} />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
    </Svg>
  );
}
