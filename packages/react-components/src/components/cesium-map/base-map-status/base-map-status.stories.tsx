import type { Meta, StoryFn } from '@storybook/react';
import { ProtocolType } from '../../models/protocol-type.enum';
import { getValue } from '../../utils/config';
import { IRasterLayer } from '../layers-manager';
import { CesiumMap, IBaseMap, IBaseMaps } from '../map';
import { BaseMapStatusThumb } from './base-map-status-badges';
import { BaseMapStatusSymbologyOptions } from './base-map-status-symbology';

export default {
  title: 'Cesium Map/Base Map Status Symbology',
  component: CesiumMap,
  parameters: {
    layout: 'fullscreen',
  },
} as Meta;

const mapDivStyle = {
  height: '100%',
  width: '100%',
  position: 'absolute' as const,
};

const layerManagerMetaMapping = {
  layer: {
    id: 'id',
    name: 'layerRecord.productName',
  },
};

const THUMBNAIL = 'https://mt1.google.com/vt/lyrs=s&x=6&y=4&z=3';

const googleLayer = (id: string): IRasterLayer => ({
  id,
  type: ProtocolType.XYZ,
  opacity: 1,
  zIndex: 0,
  layerRecord: { productName: 'Google Satellite' },
  options: {
    url: getValue('GLOBAL', 'BM-GOOGLE_TERRAIN-XYZ_LAYER'),
    layers: '',
    credit: 'GOOGLE',
  },
});

// Same shape the host app gives an unresolved catalog layer: hidden, never requests tiles, flagged as broken
const unresolvedLayer = (id: string): IRasterLayer => ({
  id,
  type: ProtocolType.XYZ,
  opacity: 1,
  zIndex: 1,
  show: false,
  isBroken: true,
  skipRelevancyCheck: true,
  noAuth: true,
  layerRecord: { productName: 'Unresolved Orthophoto' },
  options: { url: 'about:blank?{z}/{x}/{y}' },
});

const baseMap = (id: string, title: string, flags: Partial<IBaseMap>): IBaseMap => ({
  id,
  title,
  thumbnail: THUMBNAIL,
  baseRasterLayers: flags.isBroken ? [googleLayer(`${id}_GOOGLE`), unresolvedLayer(`${id}_UNRESOLVED`)] : [googleLayer(`${id}_GOOGLE`)],
  ...flags,
});

const STATUS_BASE_MAPS: IBaseMaps = {
  maps: [
    // Current (default) + preview + broken, so the broken layer is also listed in Active Layers
    baseMap('all', 'All 3 States', { isCurrent: true, isForPreview: true, isBroken: true }),
    baseMap('preview', 'Preview', { isForPreview: true }),
    baseMap('broken', 'Broken Layers', { isBroken: true }),
    baseMap('plain', 'No State', {}),
  ],
};

const CUSTOM_SYMBOLOGY: BaseMapStatusSymbologyOptions = {
  default: { color: '#22C55E' },
  preview: { color: '#A855F7' },
  broken: { color: '#EF4444', textColor: '#FFFFFF' },
  borderWidth: 2,
};

export const DefaultSymbology: StoryFn = () => (
  <div style={mapDivStyle}>
    <CesiumMap baseMaps={STATUS_BASE_MAPS} layerManagerMetaMapping={layerManagerMetaMapping} showActiveLayers />
  </div>
);
DefaultSymbology.storyName = 'Base maps: default symbology';

export const CustomSymbology: StoryFn = () => (
  <div style={mapDivStyle}>
    <CesiumMap
      baseMaps={STATUS_BASE_MAPS}
      layerManagerMetaMapping={layerManagerMetaMapping}
      showActiveLayers
      baseMapStatusSymbology={CUSTOM_SYMBOLOGY}
    />
  </div>
);
CustomSymbology.storyName = 'Base maps: custom symbology (host app theme)';

const thumbStyle = { width: 40, height: 40, objectFit: 'contain' as const, borderRadius: 4 };

export const Thumbnails: StoryFn = () => (
  <div style={{ display: 'flex', gap: 32, padding: 32, fontFamily: 'sans-serif', fontSize: 12 }}>
    {[
      { label: 'Default', isDefault: true },
      { label: 'Preview', isPreview: true },
      { label: 'Broken', isBroken: true },
      { label: 'All 3 States', isDefault: true, isPreview: true, isBroken: true },
      { label: 'None' },
    ].map(({ label, ...statuses }) => (
      <div key={label} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
        <BaseMapStatusThumb {...statuses} titles={{ default: 'Default', preview: 'Preview', broken: 'Has unresolved layers' }}>
          <img style={thumbStyle} src={THUMBNAIL} alt={label} />
        </BaseMapStatusThumb>
        <span>{label}</span>
      </div>
    ))}
  </div>
);
Thumbnails.storyName = 'Thumbnail badges (as in a list row)';
