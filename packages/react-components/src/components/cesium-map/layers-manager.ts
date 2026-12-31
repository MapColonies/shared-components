/* eslint-disable @typescript-eslint/no-unsafe-member-access */
import {
  Cesium3DTileset as CesiumTileset,
  ImageryLayer,
  UrlTemplateImageryProvider,
  WebMapServiceImageryProvider,
  WebMapTileServiceImageryProvider,
  Event,
  Rectangle,
  SingleTileImageryProvider,
  TileCoordinatesImageryProvider,
  OpenStreetMapImageryProvider,
} from 'cesium';
import { get, isEmpty, set } from 'lodash';
import { Feature, Point, Polygon } from 'geojson';
import booleanPointInPolygon from '@turf/boolean-point-in-polygon';
import type { CopcCesiumLayer } from '@frillab/copc-adapter';
import { ProtocolType } from '../models/protocol-type.enum';
import { resolveWmsConstructorOptions, resolveWmtsConstructorOptions, resolveXyzConstructorOptions } from '../../hydration';
import type { InjectedAuth } from '../../hydration';
import {
  CustomUrlTemplateImageryProvider,
  CustomWebMapServiceImageryProvider,
  CustomWebMapTileServiceImageryProvider,
  HAS_TRANSPARENCY_META_PROP,
} from './helpers/customImageryProviders';
import { pointToGeoJSON } from './helpers/geojson/point.geojson';
import { cesiumRectangleContained, customComputeViewRectangle } from './helpers/utils';
import type { WmsOptionsInput, WmtsOptionsInput, XyzOptionsInput } from '../../schemas';
import type { ICesiumWFSLayer, ICesiumWFSLayerMeta } from './layers/wfs.layer';
import { IMapLegend } from './legend';
import type { CesiumViewer, IBaseMap } from './map';
import { CesiumCartesian2, CesiumImageryProvider } from './proxied.types';

const INC = 1;
const DEC = -1;

export interface ILayerManagerMetaMapping {
  layer: {
    id: string;
    name: string;
    footprint?: string;
  };
  dataLayer?: {
    name?: string;
    fields?: string;
  };
}

let mapping: ILayerManagerMetaMapping = {
  layer: {
    id: 'id',
    name: 'name',
  },
};

const configureLayerManagerMetaMapping = (metaMapping: ILayerManagerMetaMapping): void => {
  mapping = { ...metaMapping };
};

export const getLayerManagerMetaMapping = (): ILayerManagerMetaMapping => {
  return { ...mapping };
};

export interface ICesiumImageryLayerMeta {
  id?: string;
  parentBaseMapId?: string;
  zIndex?: number;
  type?: LayerType;
  opacity?: number;
  show?: boolean;
  options?: MCOptions;
  skipRelevancyCheck?: boolean;
  isRelevantToExtent?: boolean;
  hasTransparency?: boolean;
  examinedTiles?: Array<{ x?: number; y?: number; level?: number }>;
  shouldBeUsedInModelDraping?: boolean;
  isBroken?: boolean;
  [key: string]: unknown;
}

export interface ICesiumImageryLayer extends InstanceType<typeof ImageryLayer> {
  meta?: ICesiumImageryLayerMeta;
}

export type LayerType =
  | typeof ProtocolType.WMTS
  | typeof ProtocolType.WMS
  | typeof ProtocolType.XYZ
  | typeof ProtocolType.OSM
  | typeof ProtocolType.MAPBOX_STYLE
  | typeof ProtocolType.BING_MAPS;
//| typeof ProtocolType.WCS

export type MCOptions = WmtsOptionsInput | WmsOptionsInput | XyzOptionsInput;

// MAPCO-11365:
// General raster layer, currently used only for basemap layers.
// If OL also supports basemaps, this should be moved to a shared location.
export interface IRasterLayer {
  id: string;
  type: LayerType;
  opacity: number;
  zIndex: number;
  options: MCOptions;
  show?: boolean;
  shouldBeUsedInModelDraping?: boolean;
  noAuth?: boolean;
  /** The layer could not be resolved (shown with the 'broken' status in Active Layers). */
  isBroken?: boolean;
  [key: string]: unknown;
}

export interface ICesium3DModelMeta {
  id?: string;
  [key: string]: unknown;
}

export interface ICesium3DModel {
  tileset: CesiumTileset | CopcCesiumLayer;
  meta: ICesium3DModelMeta;
}

/** Draping (and other tileset-only APIs) only applies to real 3D Tiles models, not point-cloud layers. */
export const isDrapableModelTileset = (tileset: CesiumTileset | CopcCesiumLayer): tileset is CesiumTileset => {
  return tileset instanceof CesiumTileset;
};

export interface ICesiumDataLayerField {
  fieldName: string;
  aliasFieldName: string;
  [key: string]: unknown;
}

export type LegendExtractor = (layers: (any & { meta: any })[]) => IMapLegend[];

export type DrapingLayerPredicate = (layerMeta: ICesiumImageryLayerMeta) => boolean;

export const TRANSPARENT_LAYER_ID = 'TRANSPARENT_BASE_LAYER';

export const getLayerId = (layer: ICesiumImageryLayer | ICesiumWFSLayer | ICesium3DModel): string | undefined => {
  return get(layer.meta, mapping.layer.id) as string | undefined;
};

export const getLayerIdFromMeta = (meta: ICesiumImageryLayerMeta | ICesiumWFSLayerMeta | ICesium3DModelMeta | undefined): string | undefined => {
  return get(meta, mapping.layer.id) as string | undefined;
};

export const getLayerName = (layer: ICesiumImageryLayer | ICesiumWFSLayer | ICesium3DModel): string | undefined => {
  return get(layer.meta, mapping.layer.name) as string | undefined;
};

export const getServiceLayerId = (layer: ICesiumImageryLayer, i: number): string => {
  return getLayerId(layer) ?? `SERVICE_LAYER_${String(i + 1)}`;
};

export const getServiceLayerName = (layer: ICesiumImageryLayer, i: number): string => {
  const layerId = getServiceLayerId(layer, i);
  const isTransparentLayer = layerId === TRANSPARENT_LAYER_ID;
  const providerName = getImageryProviderName(getImageryProvider(layer)) ?? layerId;
  return isTransparentLayer ? layerId : providerName;
};

export const getLayerFootprint = (meta: ICesiumWFSLayerMeta | ICesium3DModelMeta | undefined): unknown => {
  return get(meta, mapping.layer.footprint ?? '');
};

export const getDataLayerName = (meta: ICesiumWFSLayerMeta): string | undefined => {
  return get(meta, mapping.dataLayer?.name ?? '') as string | undefined;
};

export const getDataLayerFields = (meta: ICesiumWFSLayerMeta | undefined): ICesiumDataLayerField[] => {
  return (get(meta, mapping.dataLayer?.fields ?? '') as ICesiumDataLayerField[] | undefined) ?? [];
};

export const isServiceLayer = (layerId: string | undefined): boolean => {
  return isEmpty(layerId) || layerId === TRANSPARENT_LAYER_ID;
};

export const isManagedImageryLayer = (layerId: string | undefined): boolean => {
  return !isServiceLayer(layerId);
};

export const getParentBaseMapId = (meta: Record<string, unknown> | undefined): string | undefined => {
  return get(meta, 'parentBaseMapId') as string | undefined;
};

export const isBaseMapLayer = (meta: Record<string, unknown> | undefined): boolean => {
  return !!getParentBaseMapId(meta);
};

export const getImageryProvider = (layer: ICesiumImageryLayer): CesiumImageryProvider => {
  return get(layer, 'imageryProvider');
};

export const getImageryProviderUrl = (layer: ICesiumImageryLayer): string | undefined => {
  return get(layer, '_imageryProvider._resource._url');
};

type ImageryProviderConstructor = new (...args: never[]) => CesiumImageryProvider;
const KNOWN_IMAGERY_PROVIDER_TYPES: Array<{ ctor: ImageryProviderConstructor; name: string }> = [
  { ctor: TileCoordinatesImageryProvider, name: 'TileCoordinatesImageryProvider' },
  { ctor: UrlTemplateImageryProvider, name: 'UrlTemplateImageryProvider' },
  { ctor: WebMapServiceImageryProvider, name: 'WebMapServiceImageryProvider' },
  { ctor: WebMapTileServiceImageryProvider, name: 'WebMapTileServiceImageryProvider' },
  { ctor: SingleTileImageryProvider, name: 'SingleTileImageryProvider' },
  { ctor: OpenStreetMapImageryProvider, name: 'OpenStreetMapImageryProvider' },
];

export const getImageryProviderName = (provider: CesiumImageryProvider): string => {
  const knownType = KNOWN_IMAGERY_PROVIDER_TYPES.find(({ ctor }) => provider instanceof ctor);
  return knownType?.name ?? provider.constructor.name;
};

class LayerManager {
  public mapViewer: CesiumViewer;

  public legendsList: IMapLegend[];
  public layerUpdated: Event;
  public dataLayerUpdated: Event;
  public modelUpdated: Event;
  public baseMapChanged: Event = new Event();
  private registeredBaseMaps: IBaseMap[] = [];
  private currentBaseMapId?: string;
  private readonly layers: ICesiumImageryLayer[];
  private readonly dataLayers: ICesiumWFSLayer[];
  private readonly models: ICesium3DModel[];
  private readonly legendsExtractor?: LegendExtractor;
  private readonly layerManagerFootprintMetaFieldPath?: string;
  private shouldOptimizedTileRequests?: boolean;
  private relevancyListenersCleanup: Array<() => void>;
  private relevancyLayerUpdatedHandler?: (meta: Record<string, unknown>) => void;
  private readonly layerToOverlaysMapping: Map<ICesiumImageryLayer, { tileset: CesiumTileset; overlay: ImageryLayer }[]>;
  private readonly drapingLayerPredicate?: DrapingLayerPredicate;
  private readonly auth?: InjectedAuth;

  public constructor(
    mapViewer: CesiumViewer,
    layerManagerMetaMapping: ILayerManagerMetaMapping,
    legendsExtractor?: LegendExtractor,
    onLayersUpdate?: () => void,
    shouldOptimizedTileRequests?: boolean,
    drapingLayerPredicate?: DrapingLayerPredicate,
    auth?: InjectedAuth
  ) {
    this.mapViewer = mapViewer;
    // eslint-disable-next-line
    this.layers = (this.mapViewer.imageryLayers as any)._layers;
    this.dataLayers = [];
    this.models = [];
    this.legendsList = [];
    this.legendsExtractor = legendsExtractor;
    this.layerUpdated = new Event();
    this.dataLayerUpdated = new Event();
    this.modelUpdated = new Event();
    this.layerManagerFootprintMetaFieldPath = layerManagerMetaMapping.layer.footprint;
    this.shouldOptimizedTileRequests = shouldOptimizedTileRequests ?? false;
    this.relevancyListenersCleanup = [];
    this.layerToOverlaysMapping = new Map();
    this.drapingLayerPredicate = drapingLayerPredicate;
    this.auth = auth;

    configureLayerManagerMetaMapping(layerManagerMetaMapping);

    if (onLayersUpdate) {
      this.addLayerUpdatedListener(onLayersUpdate);
    }

    if (this.shouldOptimizedTileRequests) {
      this.bindRelevancyListeners();
    }

    if (drapingLayerPredicate) {
      this.mapViewer.imageryLayers.layerRemoved.addEventListener((removedLayer: ImageryLayer) => {
        this.removeDrapingOverlaysByLayer(removedLayer as ICesiumImageryLayer);
      });
    }

    /**
     *  Always add a transparent layer as the very first layer.
     *
     *  Reason: Cesium treats the base imagery layer as if it covers the entire globe,
     *  even when its actual rectangle is smaller. It can stretch the edge texels across the globe.
     */
    this.addTransparentImageryProvider();
  }

  public get layerList(): ICesiumImageryLayer[] {
    return this.layers;
  }

  public get dataLayerList(): ICesiumWFSLayer[] {
    return this.dataLayers;
  }

  public get modelList(): ICesium3DModel[] {
    return this.models;
  }

  public addDataLayer(dataLayer: ICesiumWFSLayer): void {
    this.dataLayers.push({ ...dataLayer });
    this.dataLayerUpdated.raiseEvent(this.dataLayers);
  }

  public addMetaToLayer(meta: any, layerPredicate: (layer: ImageryLayer, idx: number) => boolean): void {
    const apply = (): boolean => {
      const layer = this.layers.find(layerPredicate);
      if (layer) {
        layer.meta = { ...(layer.meta ?? {}), ...meta };
        this.setLegends();
        this.layerUpdated.raiseEvent(meta);
        if (this.drapingLayerPredicate && !this.layerToOverlaysMapping.has(layer)) {
          if (this.drapingLayerPredicate(layer.meta as ICesiumImageryLayerMeta)) {
            this.addDrapingOverlaysByLayer(layer);
          }
        }
        return true;
      }
      return false;
    };
    if (!apply()) {
      const removeListener = this.mapViewer.imageryLayers.layerAdded.addEventListener(() => {
        if (apply()) {
          removeListener();
        }
      });
    }
  }

  public addMetaToDataLayer(meta: any): void {
    const dataLayerId = getLayerIdFromMeta(meta);
    if (dataLayerId === undefined) {
      return;
    }
    const dataLayer = this.findDataLayerById(dataLayerId);
    if (dataLayer) {
      dataLayer.meta = { ...(dataLayer.meta ?? {}), ...meta };
      this.dataLayerUpdated.raiseEvent(this.dataLayers, dataLayerId as any);
    }
  }

  /**
   * Registers the list of base maps that {@link setBaseMapById} can choose from.
   * Called by the map component with the (augmented) base maps it renders in the base map picker.
   */
  public registerBaseMaps(baseMaps: IBaseMap[]): void {
    this.registeredBaseMaps = baseMaps;
  }

  public getCurrentBaseMapId(): string | undefined {
    return this.currentBaseMapId;
  }

  /**
   * Programmatically switches the base map to the registered base map with the given id.
   * The base map picker (`BaseMapsPanel`) follows via `baseMapChanged`.
   *
   * @returns `true` if the base map was found and applied, `false` otherwise (nothing is changed).
   */
  public setBaseMapById(baseMapId: string): boolean {
    const baseMap = this.registeredBaseMaps.find((map) => {
      return map.id === baseMapId;
    });
    if (baseMap === undefined) {
      console.warn(`[LayerManager] [setBaseMapById]: base map id not found: ${baseMapId}`);
      return false;
    }
    this.removeBaseMapLayers();
    this.setBaseMapLayers(baseMap);
    this.registeredBaseMaps.forEach((map) => {
      map.isCurrent = map === baseMap;
    });
    return true;
  }

  public addBaseMapChangedListener(callback: (baseMap: IBaseMap) => void): () => void {
    return this.baseMapChanged.addEventListener(callback, this);
  }

  public setBaseMapLayers(baseMap: IBaseMap): void {
    const sortedBaseMapLayers = [...baseMap.baseRasterLayers].sort((layer1, layer2) => layer1.zIndex - layer2.zIndex);
    sortedBaseMapLayers.forEach((layer, idx) => {
      this.addRasterLayer(layer, idx, baseMap.id);
    });
    this.currentBaseMapId = baseMap.id;
    this.baseMapChanged.raiseEvent(baseMap);
  }

  public addRasterLayer(layer: IRasterLayer, index: number, parentId: string): void {
    const auth = layer.noAuth ? undefined : this.auth;
    let cesiumLayer: ICesiumImageryLayer | undefined;
    switch (layer.type) {
      case ProtocolType.XYZ: {
        const options = resolveXyzConstructorOptions(layer.options, auth);

        const providerInstance = this.shouldOptimizedTileRequests
          ? new CustomUrlTemplateImageryProvider(options, this.mapViewer)
          : new UrlTemplateImageryProvider(options);

        cesiumLayer = new ImageryLayer(providerInstance, { rectangle: options.rectangle });
        this.mapViewer.imageryLayers.add(cesiumLayer, index);

        break;
      }
      case ProtocolType.WMS: {
        const options = resolveWmsConstructorOptions(layer.options, auth);

        const providerInstance = this.shouldOptimizedTileRequests
          ? new CustomWebMapServiceImageryProvider(options, this.mapViewer)
          : new WebMapServiceImageryProvider(options);

        cesiumLayer = new ImageryLayer(providerInstance, { rectangle: options.rectangle });
        this.mapViewer.imageryLayers.add(cesiumLayer, index);

        break;
      }
      case ProtocolType.WMTS: {
        // JSON-safe options (degrees / named tiling scheme) are hydrated; Cesium-native ones pass through untouched (same for WMS and XYZ)
        const options = resolveWmtsConstructorOptions(layer.options, auth);

        const providerInstance = this.shouldOptimizedTileRequests
          ? new CustomWebMapTileServiceImageryProvider(options, this.mapViewer)
          : new WebMapTileServiceImageryProvider(options);

        cesiumLayer = new ImageryLayer(providerInstance, { rectangle: options.rectangle });
        this.mapViewer.imageryLayers.add(cesiumLayer, index);

        break;
      }
      case ProtocolType.OSM:
        console.error('***** OSM layer still not implemented ! *****');
        break;
      case ProtocolType.MAPBOX_STYLE:
        console.error('***** MAPBOX_STYLE layer still not implemented ! *****');
        break;
      case ProtocolType.BING_MAPS:
        console.error('***** BING_MAPS layer still not implemented ! *****');
        break;
    }
    if (cesiumLayer) {
      cesiumLayer.alpha = layer.opacity;
      cesiumLayer.meta = {
        parentBaseMapId: parentId,
        ...layer,
      };
      if (layer.show !== undefined) {
        cesiumLayer.show = layer.show;
      }
      if (this.drapingLayerPredicate && !this.layerToOverlaysMapping.has(cesiumLayer)) {
        if (this.drapingLayerPredicate(cesiumLayer.meta as ICesiumImageryLayerMeta)) {
          this.addDrapingOverlaysByLayer(cesiumLayer);
        }
      }
      this.layerUpdated.raiseEvent(cesiumLayer.meta);
    }
  }

  public removeLayer(layerId: string): void {
    const layer = this.findLayerById(layerId);
    if (layer) {
      this.mapViewer.imageryLayers.remove(layer, true);
    }
  }

  public removeDataLayer(dataLayerId: string): void {
    const dataLayer = this.findDataLayerById(dataLayerId);
    if (dataLayer) {
      const index = this.dataLayers.indexOf(dataLayer);
      if (index > -1) {
        this.dataLayers.splice(index, 1);
      }
      this.dataLayerUpdated.raiseEvent(this.dataLayers);
    }
  }

  public removeBaseMapLayers(): void {
    const layerToDelete = this.layers.filter((layer) => {
      return isBaseMapLayer(layer.meta) && getLayerId(layer) !== TRANSPARENT_LAYER_ID;
    });
    layerToDelete.forEach((layer) => {
      this.mapViewer.imageryLayers.remove(layer, true);
    });
    // TODO: remove vector layers
  }

  public removeNotBaseMapLayers(): void {
    const layerToDelete = this.layers.filter((layer) => {
      return !isBaseMapLayer(layer.meta);
    });
    layerToDelete.forEach((layer) => {
      this.mapViewer.imageryLayers.remove(layer, true);
    });
    // TODO: remove vector layers
  }

  public raise(layerId: string, positions = 1): void {
    const layer = this.findLayerById(layerId);
    const order = (layer?.meta as Record<string, unknown>).zIndex as number;

    if (layer) {
      for (let position = 0; position < positions; position++) {
        this.mapViewer.imageryLayers.raise(layer);
      }
    }

    this.updateLayersOrder(layerId, order, order + positions);
    this.reinvokeOptimizationAfterOrderChange();
  }

  public lower(layerId: string, positions = 1): void {
    const layer = this.findLayerById(layerId);
    const order = (layer?.meta as Record<string, unknown>).zIndex as number;
    const lowerLimit = this.getBaseLayersCount();
    const layerIdx = this.mapViewer.imageryLayers.indexOf(layer as ImageryLayer);

    if (layerIdx - positions <= lowerLimit) {
      positions = layerIdx - lowerLimit;
    }

    if (layer) {
      for (let position = 0; position < positions; position++) {
        this.mapViewer.imageryLayers.lower(layer);
      }
    }

    this.updateLayersOrder(layerId, order, order - positions);
    this.reinvokeOptimizationAfterOrderChange();
  }

  public raiseToTop(layerId: string): void {
    const layer = this.findLayerById(layerId);
    const order = (layer?.meta as Record<string, unknown>).zIndex as number;

    if (layer) {
      this.mapViewer.imageryLayers.raiseToTop(layer);
    }

    this.updateLayersOrder(layerId, order, this.mapViewer.imageryLayers.length - this.getBaseLayersCount() - 1);
    this.reinvokeOptimizationAfterOrderChange();
  }

  /**
   * Sets the stacking order of all the layers in one call.
   *
   * @param layerIds - Ids of every layer except the base map layers, ordered from the bottom-most to the top-most layer.
   * @throws If `layerIds` is not exactly the ids of those layers: a missing, unknown, duplicate or base map layer id.
   *
   * Layers `meta.zIndex` is updated accordingly and the relevancy state is refreshed once at the end.
   */
  public setLayersOrder(layerIds: string[]): void {
    const currentIds = this.layers
      .filter((layer) => {
        return !isBaseMapLayer(layer.meta);
      })
      .map((layer) => {
        return getLayerId(layer);
      });
    const isSameLayers =
      layerIds.length === currentIds.length &&
      new Set(layerIds).size === layerIds.length &&
      layerIds.every((layerId) => {
        return currentIds.includes(layerId);
      });
    if (!isSameLayers) {
      throw new Error(
        `[LayerManager] [setLayersOrder]: setLayersOrder expects the ids of all ${currentIds.length} layers, got ${layerIds.length}: [${layerIds.join(
          ', '
        )}]`
      );
    }

    layerIds.forEach((layerId) => {
      const layer = this.findLayerById(layerId) as ICesiumImageryLayer;
      const order = layer.meta?.zIndex as number;
      this.mapViewer.imageryLayers.raiseToTop(layer);
      this.updateLayersOrder(layerId, order, this.mapViewer.imageryLayers.length - this.getBaseLayersCount() - 1);
    });
    this.reinvokeOptimizationAfterOrderChange();
  }

  public lowerToBottom(layerId: string): void {
    const layer = this.findLayerById(layerId);
    // const order = (layer?.meta as Record<string, unknown>).zIndex as number;
    const lowerLimit = this.getBaseLayersCount();
    const layerIdx = this.mapViewer.imageryLayers.indexOf(layer as ImageryLayer);

    this.lower(layerId, layerIdx - lowerLimit);
    // if (layer) {
    //   this.mapViewer.imageryLayers.lowerToBottom(layer);
    // }

    // this.updateLayersOrder(layerId, order, 0);
  }

  public length(): number {
    return this.mapViewer.imageryLayers.length;
  }

  public show(layerId: string, isShow: boolean): void {
    const layer = this.get(layerId);
    if (layer !== undefined) {
      layer.show = isShow;
    }
  }

  /**
   * Sets the opacity of a single layer.
   *
   * @param layerId - The id of the layer.
   * @param opacity - A number between 0 (fully transparent) and 1 (fully opaque).
   *
   * Updates both the Cesium layer `alpha` and `meta.opacity`. Does nothing for an unknown layer id.
   */
  public setLayerOpacity(layerId: string, opacity: number): void {
    const layer = this.findLayerById(layerId);
    if (layer === undefined) {
      console.warn(`[LayerManager] [setLayerOpacity]: can't set opacity for layer id: ${layerId}`);
      return;
    }
    layer.alpha = opacity;
    if (layer.meta !== undefined) {
      (layer.meta as Record<string, unknown>).opacity = opacity;
    }
  }

  public showAllNotBase(isShow: boolean): void {
    const nonBaseLayers = this.layers.filter((layer) => {
      return !isBaseMapLayer(layer.meta);
    });
    nonBaseLayers.forEach((layer: ICesiumImageryLayer) => {
      const layerId = getLayerId(layer);
      if (layerId !== undefined) {
        this.show(layerId, isShow);
      }
    });
  }

  public get(layerId: string): ICesiumImageryLayer | undefined {
    const layerInt = this.findLayerById(layerId);

    const layerIdx = this.mapViewer.imageryLayers.indexOf(layerInt as ImageryLayer);

    return layerIdx ? this.mapViewer.imageryLayers.get(layerIdx) : undefined;
  }

  public pickImageryLayers(position: CesiumCartesian2): ICesiumImageryLayer[] | undefined {
    const pickRay = this.mapViewer.camera.getPickRay(position);
    let nonBaseLayers: ICesiumImageryLayer[] | undefined = undefined;

    if (pickRay) {
      nonBaseLayers = this.mapViewer.imageryLayers.pickImageryLayers(pickRay, this.mapViewer.scene)?.filter((layer: ICesiumImageryLayer) => {
        return !isBaseMapLayer(layer.meta);
      });
    }

    return nonBaseLayers;
  }

  public findLayerByPOI(x: number, y: number, onlyShown = true): ICesiumImageryLayer[] | undefined {
    if (this.layerManagerFootprintMetaFieldPath) {
      const position = pointToGeoJSON(this.mapViewer, x, y) as Feature<Point> | undefined;
      if (position === undefined) return undefined;

      const nonBaseLayers = this.layers.filter((layer) => {
        return !isBaseMapLayer(layer.meta);
      });

      const selectedVisibleLayers = nonBaseLayers.filter((layer) => {
        const layerFootprint = get(layer.meta, this.layerManagerFootprintMetaFieldPath as string) as Polygon | undefined;
        if (layerFootprint !== undefined) {
          /* eslint-disable */
          const isInLayer = booleanPointInPolygon(position.geometry, {
            type: 'Feature',
            properties: {},
            geometry: layerFootprint,
          });
          /* eslint-enable */

          return isInLayer && (onlyShown ? layer.show : true);
        } else {
          console.warn('[LayerManager] [findLayerByPOI] CesiumImageryLayer has no defined footprint', layer.meta);
          return false;
        }
      });

      return selectedVisibleLayers.sort((layer1, layer2) => {
        // @ts-ignore
        return layer2.meta?.zIndex - layer1.meta?.zIndex;
      });
    } else {
      console.warn('[LayerManager] [findLayerByPOI] layerManagerFootprintMetaFieldPath is not defined');
      return [];
    }
  }

  public addTransparentImageryProvider(): void {
    // Worldwide transparent layer
    const transparentTileUrl = `${import.meta.env.BASE_URL}assets/img/transparent-tile.png`;
    const rectangle = new Rectangle(-Math.PI, -Math.PI / 2, Math.PI, Math.PI / 2);

    const staleLayer = this.findLayerById(TRANSPARENT_LAYER_ID);

    void SingleTileImageryProvider.fromUrl(transparentTileUrl, { rectangle }).then((provider) => {
      const transparentLayer = this.mapViewer.imageryLayers.addImageryProvider(provider, 0);

      const transparentLayerMeta: Record<string, unknown> = {
        skipRelevancyCheck: true,
        parentBaseMapId: 'TRANSPARENT_LAYER',
      };
      set(transparentLayerMeta, mapping.layer.id, TRANSPARENT_LAYER_ID);
      (transparentLayer as ICesiumImageryLayer).meta = transparentLayerMeta;

      if (staleLayer) {
        this.mapViewer.imageryLayers.remove(staleLayer, true);
      }
      this.layerUpdated.raiseEvent(transparentLayerMeta);
    });
  }

  public addLayerUpdatedListener(callback: (meta: any) => void): void {
    this.layerUpdated.addEventListener(callback, this);
  }

  public removeLayerUpdatedListener(callback: (meta: any) => void): void {
    this.layerUpdated.removeEventListener(callback, this);
  }

  public addDataLayerUpdatedListener(callback: (meta: any) => void): void {
    this.dataLayerUpdated.addEventListener(callback, this);
  }

  public removeDataLayerUpdatedListener(callback: (meta: any) => void): void {
    this.dataLayerUpdated.removeEventListener(callback, this);
  }

  public addModelUpdatedListener(callback: (models: ICesium3DModel[]) => void): void {
    this.modelUpdated.addEventListener(callback, this);
  }

  public removeModelUpdatedListener(callback: (models: ICesium3DModel[]) => void): void {
    this.modelUpdated.removeEventListener(callback, this);
  }

  public setShouldOptimizedTileRequests(shouldOptimize: boolean): void {
    if (this.shouldOptimizedTileRequests === shouldOptimize) {
      return;
    }

    this.shouldOptimizedTileRequests = shouldOptimize;

    if (shouldOptimize) {
      this.bindRelevancyListeners();
      this.addTransparentImageryProvider();
      this.refreshRelevancyState();
      return;
    }

    this.unbindRelevancyListeners();
    this.restoreAllLayersVisibility();
    this.clearLayersRelevancy();
  }

  public findDataLayerById(dataLayerId: string): ICesiumWFSLayer | undefined {
    return this.dataLayers.find((dataLayer) => {
      return getLayerId(dataLayer) === dataLayerId;
    });
  }

  public addModel(model: ICesium3DModel): void {
    const modelId = getLayerIdFromMeta(model.meta);
    if (modelId !== undefined && this.findModelById(modelId) !== undefined) {
      this.removeModel(modelId);
    }
    this.models.push({ ...model });
    if (this.drapingLayerPredicate) {
      this.addDrapingOverlaysForModel(model);
    }
    this.modelUpdated.raiseEvent(this.models);
  }

  public removeModel(modelId: string): void {
    const model = this.findModelById(modelId);
    if (model) {
      const index = this.models.indexOf(model);
      if (index > -1) {
        this.models.splice(index, 1);
      }
      if (this.drapingLayerPredicate) {
        for (const [layer, overlays] of this.layerToOverlaysMapping.entries()) {
          const filtered = overlays.filter(({ tileset }) => tileset !== model.tileset);
          if (filtered.length !== overlays.length) {
            if (filtered.length === 0) {
              this.layerToOverlaysMapping.delete(layer);
            } else {
              this.layerToOverlaysMapping.set(layer, filtered);
            }
          }
        }
      }
      this.modelUpdated.raiseEvent(this.models);
    }
  }

  public findModelById(modelId: string): ICesium3DModel | undefined {
    return this.models.find((model) => getLayerId(model) === modelId);
  }

  private addDrapingOverlaysForModel(model: ICesium3DModel): void {
    if (!isDrapableModelTileset(model.tileset)) {
      return;
    }
    const tileset = model.tileset;
    for (const layer of this.layers) {
      if (!layer.meta) {
        continue;
      }
      if (!this.drapingLayerPredicate!(layer.meta as ICesiumImageryLayerMeta)) {
        continue;
      }
      const provider = layer.imageryProvider;
      const overlayLayer = new ImageryLayer(provider);
      this.applyDrapingOverlayConfig(overlayLayer, layer);
      tileset.imageryLayers.add(overlayLayer);
      const existing = this.layerToOverlaysMapping.get(layer) ?? [];
      existing.push({ tileset, overlay: overlayLayer });
      this.layerToOverlaysMapping.set(layer, existing);
    }
  }

  private addDrapingOverlaysByLayer(layer: ICesiumImageryLayer): void {
    if (this.models.length === 0) {
      return;
    }
    const provider = layer.imageryProvider;
    const overlays: { tileset: CesiumTileset; overlay: ImageryLayer }[] = [];
    for (const model of this.models) {
      if (!isDrapableModelTileset(model.tileset)) {
        continue;
      }
      const tileset = model.tileset;
      const overlayLayer = new ImageryLayer(provider);
      this.applyDrapingOverlayConfig(overlayLayer, layer);
      const insertionIndex = this.getBaseMapDrapingInsertionIndex(model, layer);
      tileset.imageryLayers.add(overlayLayer, insertionIndex);
      overlays.push({ tileset, overlay: overlayLayer });
    }
    this.layerToOverlaysMapping.set(layer, overlays);
  }

  private getBaseMapDrapingInsertionIndex(model: ICesium3DModel, layer: ICesiumImageryLayer): number | undefined {
    if (!isBaseMapLayer(layer.meta)) {
      return undefined;
    }
    const newZIndex = (layer.meta?.zIndex as number | undefined) ?? 0;
    let index = 0;
    for (const [existingLayer, existingOverlays] of this.layerToOverlaysMapping.entries()) {
      if (!isBaseMapLayer(existingLayer.meta)) {
        continue;
      }
      if (!existingOverlays.some(({ tileset }) => tileset === model.tileset)) {
        continue;
      }
      const existingZIndex = (existingLayer.meta?.zIndex as number | undefined) ?? 0;
      if (existingZIndex < newZIndex) {
        index++;
      }
    }
    return index;
  }

  private applyDrapingOverlayConfig(overlayLayer: ImageryLayer, sourceLayer: ICesiumImageryLayer): void {
    if (isBaseMapLayer(sourceLayer.meta)) {
      overlayLayer.alpha = sourceLayer.alpha;
    }
  }

  private removeDrapingOverlaysByLayer(layer: ICesiumImageryLayer): void {
    const overlays = this.layerToOverlaysMapping.get(layer);
    if (!overlays) {
      return;
    }
    for (const { tileset, overlay } of overlays) {
      if (!tileset.isDestroyed()) {
        tileset.imageryLayers.remove(overlay, true);
      }
    }
    this.layerToOverlaysMapping.delete(layer);
  }

  private setLegends(): void {
    if (typeof this.legendsExtractor !== 'undefined') {
      this.legendsList = this.legendsExtractor(this.layers);
    }
  }

  private getBaseLayersCount(): number {
    const baseLayers = this.layers.filter((layer) => {
      return isBaseMapLayer(layer.meta);
    });
    return baseLayers.length;
  }

  private findLayerById(layerId: string): ICesiumImageryLayer | undefined {
    return this.layers.find((layer) => {
      return getLayerId(layer) === layerId;
    });
  }

  private updateLayersOrder(_id: string, from: number, to: number): void {
    const move = from > to ? INC : DEC;
    const min = from < to ? from : to;
    const max = from < to ? to : from;
    this.layers.forEach((layer) => {
      if (!isBaseMapLayer(layer.meta)) {
        const layerOrder = layer.meta?.zIndex as number;
        (layer.meta as Record<string, unknown>).zIndex =
          layerOrder >= min && layerOrder <= max && layerOrder !== from ? layerOrder + move : layerOrder === from ? to : layerOrder;
      }
    });
  }

  private hideNonRelevantLayers(): void {
    for (const layer of this.layers) {
      if (getLayerId(layer) === TRANSPARENT_LAYER_ID) {
        continue;
      }
      const isRelevantToExtent = layer.meta?.isRelevantToExtent;
      if (typeof isRelevantToExtent !== 'boolean') {
        continue;
      }

      if (isRelevantToExtent !== layer.show) {
        layer.show = isRelevantToExtent;
      }
    }
  }

  private restoreAllLayersVisibility(): void {
    for (const layer of this.layers) {
      if (getLayerId(layer) === TRANSPARENT_LAYER_ID) {
        continue;
      }
      layer.show = true;
    }
  }

  private clearLayersRelevancy(): void {
    for (const layer of this.layers) {
      if (getLayerId(layer) === TRANSPARENT_LAYER_ID) {
        continue;
      }
      if (layer.meta && 'isRelevantToExtent' in layer.meta) {
        const { isRelevantToExtent, ...restMeta } = layer.meta;
        void isRelevantToExtent;
        layer.meta = restMeta;
      }
    }
  }

  private bindRelevancyListeners(): void {
    if (this.relevancyListenersCleanup.length > 0) {
      return;
    }

    this.relevancyLayerUpdatedHandler = (meta: Record<string, unknown>) => {
      const newMetaKeys = Object.keys(meta);
      const shouldTriggerRelevancyCheck = newMetaKeys.length === 1 && newMetaKeys[0] === HAS_TRANSPARENCY_META_PROP;
      if (shouldTriggerRelevancyCheck) {
        this.refreshRelevancyState();
      }
    };

    this.addLayerUpdatedListener(this.relevancyLayerUpdatedHandler);
    this.relevancyListenersCleanup.push(() => {
      if (this.relevancyLayerUpdatedHandler) {
        this.removeLayerUpdatedListener(this.relevancyLayerUpdatedHandler);
      }
    });

    const removeLayerRemovedListener = this.mapViewer.imageryLayers.layerRemoved.addEventListener(() => {
      this.setLegends();
      this.refreshRelevancyState();
    });
    this.relevancyListenersCleanup.push(removeLayerRemovedListener);

    const removeLayerMovedListener = this.mapViewer.imageryLayers.layerMoved.addEventListener(() => {
      this.refreshRelevancyState();
    });
    this.relevancyListenersCleanup.push(removeLayerMovedListener);

    const removeLayerAddedListener = this.mapViewer.imageryLayers.layerAdded.addEventListener(() => {
      this.refreshRelevancyState();
    });
    this.relevancyListenersCleanup.push(removeLayerAddedListener);

    const removeMoveEndListener = this.mapViewer.camera.moveEnd.addEventListener(() => {
      this.refreshRelevancyState();
    });
    this.relevancyListenersCleanup.push(removeMoveEndListener);
  }

  private unbindRelevancyListeners(): void {
    this.relevancyListenersCleanup.forEach((cleanup) => {
      cleanup();
    });
    this.relevancyListenersCleanup = [];
    this.relevancyLayerUpdatedHandler = undefined;
  }

  private reinvokeOptimizationAfterOrderChange(): void {
    if (!this.shouldOptimizedTileRequests) {
      return;
    }
    this.refreshRelevancyState();
  }

  private isViewerAvailable(): boolean {
    try {
      return !this.mapViewer.isDestroyed() && this.mapViewer.scene !== undefined;
    } catch {
      return false;
    }
  }

  private refreshRelevancyState(): void {
    if (!this.isViewerAvailable()) {
      return;
    }
    this.markRelevantLayersForExtent();
    this.hideNonRelevantLayers();
  }

  private markRelevantLayersForExtent(): void {
    if (!this.isViewerAvailable()) {
      return;
    }
    try {
      const extent = customComputeViewRectangle(this.mapViewer) as Rectangle;
      if (isEmpty(extent)) {
        for (const layer of this.layers) {
          layer.meta = { ...(layer.meta ?? {}), isRelevantToExtent: true };
        }
        return;
      }
      // Iterating in reverse order so that top layer is first
      for (let i = this.layers.length - 1; i >= 0; i--) {
        const layer = this.layers[i];
        const intersectsExtent = !isEmpty(layer.rectangle) && Rectangle.intersection(extent, layer.rectangle) instanceof Rectangle;
        if (layer.meta?.skipRelevancyCheck === true) {
          layer.meta = { ...layer.meta, isRelevantToExtent: true };
          continue;
        }
        if (!intersectsExtent) {
          layer.meta = { ...(layer.meta ?? {}), isRelevantToExtent: false };
          continue;
        }
        let isOccludedByOpaqueLayerAbove = false;
        // Iterating from top layer until the current layer (exclusive)
        for (let j = this.layers.length - 1; j > i; j--) {
          const layerAbove = this.layers[j];
          if (layerAbove.show === false) {
            continue;
          }
          const layerAboveHasTransparency = layerAbove.meta?.[HAS_TRANSPARENCY_META_PROP] === true;
          const layerAboveIsOpaque = layerAbove.meta?.[HAS_TRANSPARENCY_META_PROP] === false;
          const layerAboveIntersectsExtent =
            !isEmpty(layerAbove.rectangle) && Rectangle.intersection(extent, layerAbove.rectangle) instanceof Rectangle;
          const layerAboveCoversCurrentExtent = !isEmpty(layerAbove.rectangle) && cesiumRectangleContained(extent, layerAbove.rectangle as Rectangle);
          if (layerAboveIntersectsExtent && layerAboveCoversCurrentExtent && layerAboveIsOpaque && !layerAboveHasTransparency) {
            isOccludedByOpaqueLayerAbove = true;
            break;
          }
        }
        // Layer is relevant if it intersects extent and has no opaque layer above it
        layer.meta = {
          ...(layer.meta ?? {}),
          isRelevantToExtent: !isOccludedByOpaqueLayerAbove,
        };
      }
    } catch (e) {
      console.error(e);
    }
  }
}

export default LayerManager;
