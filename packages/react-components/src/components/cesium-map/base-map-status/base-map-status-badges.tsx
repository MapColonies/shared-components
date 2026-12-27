import React, { useMemo } from 'react';
import {
  getBaseMapStatusBorderState,
  IBaseMapStatusFlags,
  BaseMapStatus,
  BaseMapStatusSymbologyOptions,
  baseMapStatusSymbologyToCssVars,
  resolveBaseMapStatusSymbology,
  toCssLength,
  useBaseMapStatusSymbology,
} from './base-map-status-symbology';

import './base-map-status-badges.css';

interface BaseMapStatusThumbProps extends IBaseMapStatusFlags {
  children: React.ReactNode;
  className?: string;
  /** Overrides the symbology from context (BaseMapStatusSymbologyProvider / CesiumMap). */
  symbology?: BaseMapStatusSymbologyOptions;
  /** Tooltips per badge. */
  titles?: Partial<Record<BaseMapStatus, string>>;
  /** Overrides the symbology's border width (a number is in px). */
  borderWidth?: string | number;
}

/**
 * Wraps a thumbnail and draws the base map status badges on its corners:
 * default top-left, preview top-right, broken bottom-right.
 * A thumbnail with badges also gets a border in a badge color, by priority: broken, default, preview.
 */
export const BaseMapStatusThumb: React.FC<BaseMapStatusThumbProps> = ({
  children,
  className,
  symbology,
  titles,
  borderWidth,
  isDefault,
  isPreview,
  isBroken,
}) => {
  const contextSymbology = useBaseMapStatusSymbology();
  const effective = useMemo(() => (symbology ? resolveBaseMapStatusSymbology(symbology) : contextSymbology), [symbology, contextSymbology]);
  const borderState = getBaseMapStatusBorderState({ isDefault, isPreview, isBroken });
  const style = useMemo(
    () => ({
      ...baseMapStatusSymbologyToCssVars(effective),
      ...(borderWidth !== undefined ? { '--mc-indication-border-width': toCssLength(borderWidth) } : {}),
      ...(borderState ? { '--mc-indication-border-color': effective[borderState].color } : {}),
    }),
    [effective, borderWidth, borderState]
  );

  const badges: Array<[BaseMapStatus, boolean | undefined]> = [
    ['default', isDefault],
    ['preview', isPreview],
    ['broken', isBroken],
  ];
  const stateClasses = badges
    .filter(([, isOn]) => isOn)
    .map(([state]) => `is-${state}`)
    .join(' ');

  return (
    <span
      className={`mc-indication-thumb ${stateClasses} ${borderState ? 'mc-indication-bordered' : ''} ${className ?? ''}`}
      style={style as React.CSSProperties}
    >
      {children}
      {badges
        .filter(([, isOn]) => isOn)
        .map(([state]) => (
          <span
            key={state}
            className={`mc-indication-badge mc-indication-badge-${state} ${effective[state].icon}`}
            title={titles?.[state]}
            aria-label={titles?.[state] ?? state}
          />
        ))}
    </span>
  );
};
