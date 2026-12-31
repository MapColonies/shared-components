import bbox from '@turf/bbox';
import type { Geometry } from 'geojson';
import { get, set } from 'lodash';
import type { CapabilityWMTS } from '@map-colonies/wmts-client';
import type { Basemap, BasemapLayerOutput, BasemapSupportedImageryProtocolsType, BasemapThumbnail } from '@map-colonies/app-shared';
import { type BasemapLayerImagery, getBasemapLayerImagery, isExternalLayerSource, sortBasemapLayersByOrder } from '@map-colonies/app-shared/basemap';
import { adaptCapabilityToWmtsOptions } from './adapter';
import type { RectangleDeg } from '../hydration/common';
import { ProtocolType } from '../components/models/protocol-type.enum';
import type { ILayerManagerMetaMapping, IRasterLayer, LayerType, MCOptions } from '../components/cesium-map/layers-manager';
import type { IBaseMap, IBaseMaps } from '../components/cesium-map/map';
import { SUPPORTED_LAYER_PROTOCOLS } from '../components/cesium-map/supported-layer-protocols';

type BasemapLayerInput = Partial<Omit<BasemapLayerOutput, 'shouldBeUsedInModelDraping'>> & { shouldBeUsedInModelDraping?: boolean | null };

type BasemapLayerProtocol = Extract<LayerType, BasemapSupportedImageryProtocolsType>;

const BASEMAP_LAYER_TYPES: readonly BasemapLayerProtocol[] = SUPPORTED_LAYER_PROTOCOLS;

const isBasemapLayerType = (protocol: string): protocol is BasemapLayerProtocol => {
  const isSupported = (BASEMAP_LAYER_TYPES as readonly string[]).includes(protocol);
  return isSupported;
};

const toRectangleDeg = (footprint: unknown): RectangleDeg | undefined => {
  if (footprint == null) {
    return undefined;
  }
  const [west, south, east, north] = bbox(footprint as Geometry);
  const rectangle = { west, south, east, north };
  return rectangle;
};

const toOptions = ({ protocol, url, options, capabilities }: BasemapLayerImagery): Record<string, unknown> => {
  if (protocol !== ProtocolType.WMTS) {
    const urlOptions = { ...options, url };
    return urlOptions;
  }
  if (capabilities != null) {
    const capabilityOptions = adaptCapabilityToWmtsOptions(capabilities as CapabilityWMTS);
    return capabilityOptions;
  }
  const wmtsOptions = {
    layer: 'XXX_DEFAULT_layer_XXX',
    style: 'default',
    format: 'image/png',
    tileMatrixSetID: 'XXX_DEFAULT_tileMatrixSetID_XXX',
    ...options,
    url,
  };
  return wmtsOptions;
};

/**
 * The map layer of a basemap layer, with the basemap layer's id. Its record becomes `layerRecord`, read through
 * `layerManagerMetaMapping` like any map layer's data. `undefined` for what cannot be drawn.
 */
export const buildRasterLayerFromBasemapLayer = (
  basemapLayer: BasemapLayerInput,
  layerManagerMetaMapping: ILayerManagerMetaMapping
): IRasterLayer | undefined => {
  const { id, order, opacity, shouldBeUsedInModelDraping, source } = basemapLayer;
  const imagery = getBasemapLayerImagery(source);
  if (id === undefined || imagery === undefined || !isBasemapLayerType(imagery.protocol)) {
    return undefined;
  }

  const layerData: Record<string, unknown> = { layerRecord: imagery.record };
  if (imagery.record === undefined) {
    set(layerData, layerManagerMetaMapping.layer.name, imagery.name);
  }
  const footprintPath = layerManagerMetaMapping.layer.footprint;
  const rectangle = footprintPath === undefined ? undefined : toRectangleDeg(get(layerData, footprintPath));

  try {
    const rasterLayer: IRasterLayer = {
      ...layerData,
      id,
      type: imagery.protocol,
      opacity: opacity ?? 1,
      zIndex: order ?? 0,
      show: true,
      shouldBeUsedInModelDraping: shouldBeUsedInModelDraping ?? undefined,
      noAuth: isExternalLayerSource(source),
      options: { ...toOptions(imagery), ...(rectangle && { rectangle }) } as MCOptions,
    };
    return rasterLayer;
  } catch (error) {
    console.error(`Basemap layer "${id}" has unusable WMTS capabilities`, error);
    return undefined;
  }
};

export const toIBaseMaps = <TLayer extends BasemapLayerInput>(
  basemaps: readonly (Pick<Basemap, 'id'> &
    Partial<Pick<Basemap, 'name' | 'isCurrent' | 'isForPreview'>> & {
      thumbnail?: Partial<BasemapThumbnail> | null;
      layers?: readonly TLayer[] | null;
    })[],
  layerManagerMetaMapping: ILayerManagerMetaMapping,
  {
    resolveThumbnailUrl = (url: string): string => {
      return url;
    },
    buildRasterLayer = (basemapLayer: TLayer): IRasterLayer | undefined => {
      const rasterLayer = buildRasterLayerFromBasemapLayer(basemapLayer, layerManagerMetaMapping);
      return rasterLayer;
    },
  }: {
    resolveThumbnailUrl?: (url: string) => string;
    buildRasterLayer?: (basemapLayer: TLayer) => IRasterLayer | undefined;
  } = {}
): IBaseMaps => {
  const maps = basemaps.map((basemap) => {
    const thumbnailUrl = basemap.thumbnail?.url;
    const baseMap: IBaseMap = {
      id: basemap.id,
      title: basemap.name,
      thumbnail: thumbnailUrl ? resolveThumbnailUrl(thumbnailUrl) : undefined,
      isCurrent: basemap.isCurrent,
      isForPreview: basemap.isForPreview,
      baseRasterLayers: sortBasemapLayersByOrder(basemap.layers ?? [])
        .map(buildRasterLayer)
        .filter((layer): layer is IRasterLayer => {
          const isDrawable = layer !== undefined;
          return isDrawable;
        }),
    };
    return baseMap;
  });
  const baseMaps: IBaseMaps = { maps };
  return baseMaps;
};
