import React, { createContext, useContext, useMemo } from 'react';

/**
 * Statuses a base map (or one of its layers) can be in.
 * - default: the base map is the default one (IBaseMap.isCurrent as given by the host app)
 * - preview: the base map is used for previews (IBaseMap.isForPreview)
 * - broken:  the base map has layers that could not be resolved (IBaseMap.isBroken / IRasterLayer.isBroken)
 */
export type BaseMapStatus = 'default' | 'preview' | 'broken';

export interface IBaseMapStatusSymbol {
  /** Badge background, also used as the accent color (e.g. broken layer names in Active Layers). */
  color: string;
  /** Color of the icon drawn on the badge. */
  textColor: string;
  /** Icon class (MC icon font), e.g. 'mc-icon-Show'. */
  icon: string;
}

export type IBaseMapStatusSymbology = Record<BaseMapStatus, IBaseMapStatusSymbol> & {
  /** Width of the border drawn around an element that has badges (CSS length). */
  borderWidth: string;
};

/** What a host app passes in: any subset, merged over the defaults. A number border width is in px. */
export type BaseMapStatusSymbologyOptions = Partial<Record<BaseMapStatus, Partial<IBaseMapStatusSymbol>>> & {
  borderWidth?: string | number;
};

export interface IBaseMapStatusFlags {
  isDefault?: boolean;
  isPreview?: boolean;
  isBroken?: boolean;
}

export const BASE_MAP_STATUSES: BaseMapStatus[] = ['default', 'preview', 'broken'];

/** When an element has several badges, its border takes the color of the first of these it has. */
export const BASE_MAP_STATUS_BORDER_PRIORITY: BaseMapStatus[] = ['broken', 'default', 'preview'];

export const DEFAULT_BASE_MAP_STATUS_BORDER_WIDTH = '1px';

export const toCssLength = (value: string | number): string => (typeof value === 'number' ? `${value}px` : value);

/** The state whose color the border of an element with the given badges takes, or undefined when it has none. */
export const getBaseMapStatusBorderState = ({ isDefault, isPreview, isBroken }: IBaseMapStatusFlags): BaseMapStatus | undefined => {
  const isOn: Record<BaseMapStatus, boolean | undefined> = { default: isDefault, preview: isPreview, broken: isBroken };
  return BASE_MAP_STATUS_BORDER_PRIORITY.find((state) => isOn[state]);
};

export const DEFAULT_BASE_MAP_STATUS_SYMBOLOGY: IBaseMapStatusSymbology = {
  default: { color: '#FACC15', textColor: '#0F172A', icon: 'mc-icon-Default_Filled' },
  preview: { color: '#2563EB', textColor: '#FFFFFF', icon: 'mc-icon-Show' },
  broken: { color: '#FFA032', textColor: '#0F172A', icon: 'mc-icon-No-Entry' },
  borderWidth: DEFAULT_BASE_MAP_STATUS_BORDER_WIDTH,
};

export const resolveBaseMapStatusSymbology = (input?: BaseMapStatusSymbologyOptions): IBaseMapStatusSymbology => {
  if (!input) {
    return DEFAULT_BASE_MAP_STATUS_SYMBOLOGY;
  }
  return BASE_MAP_STATUSES.reduce(
    (acc, state) => {
      acc[state] = { ...DEFAULT_BASE_MAP_STATUS_SYMBOLOGY[state], ...input[state] };
      return acc;
    },
    { borderWidth: toCssLength(input.borderWidth ?? DEFAULT_BASE_MAP_STATUS_BORDER_WIDTH) } as IBaseMapStatusSymbology
  );
};

/** CSS custom properties (--mc-indication-<state>-color / -text-color, --mc-indication-border-width) for the given symbology. */
export const baseMapStatusSymbologyToCssVars = (symbology: IBaseMapStatusSymbology): React.CSSProperties => {
  return BASE_MAP_STATUSES.reduce(
    (acc, state) => {
      acc[`--mc-indication-${state}-color`] = symbology[state].color;
      acc[`--mc-indication-${state}-text-color`] = symbology[state].textColor;
      return acc;
    },
    { '--mc-indication-border-width': symbology.borderWidth } as Record<string, string>
  ) as React.CSSProperties;
};

const BaseMapStatusSymbologyContext = createContext<IBaseMapStatusSymbology>(DEFAULT_BASE_MAP_STATUS_SYMBOLOGY);

export const BaseMapStatusSymbologyProvider: React.FC<{ symbology?: BaseMapStatusSymbologyOptions; children?: React.ReactNode }> = ({
  symbology,
  children,
}) => {
  const value = useMemo(() => resolveBaseMapStatusSymbology(symbology), [symbology]);
  return React.createElement(BaseMapStatusSymbologyContext.Provider, { value }, children);
};

/** The symbology in effect: the one given to the nearest BaseMapStatusSymbologyProvider (e.g. CesiumMap), else the defaults. */
export const useBaseMapStatusSymbology = (): IBaseMapStatusSymbology => useContext(BaseMapStatusSymbologyContext);
