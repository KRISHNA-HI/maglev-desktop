import React from 'react';
import { ICON_PATHS, ICON_VIEWBOX } from '../../shared/icons.generated';

export type PixelIconName = keyof typeof ICON_PATHS;

export function PixelIcon({
  name,
  size = 18,
  color = 'currentColor',
}: {
  name: PixelIconName;
  size?: number;
  color?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${ICON_VIEWBOX} ${ICON_VIEWBOX}`}
      style={{ flexShrink: 0, shapeRendering: 'crispEdges', display: 'inline-block' }}
      aria-hidden="true"
    >
      <path d={ICON_PATHS[name]} fill={color} />
    </svg>
  );
}
