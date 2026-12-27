import React, { createContext, useContext, useEffect, useState, useRef, useCallback, ComponentProps, MouseEvent, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Viewer, CesiumComponentRef } from 'resium';
import {
  Viewer as CesiumViewerCls,
  Cartesian3,
  SceneMode,
  Cartesian2,
  Matrix4,
  PerspectiveFrustum,
  PerspectiveOffCenterFrustum,
  OrthographicFrustum,
  TerrainProvider,
  Ray,
} from 'cesium';
import { get, isNumber, isArray } from 'lodash';
import { LinearProgress, ThemeProvider, useTheme } from '@map-colonies/react-core';
import type { InjectedAuth } from '../../hydration';
import { Box } from '../box';
import { useMappedCesiumTheme } from '../theme';
import { getAltitude, toDegrees } from '../utils/map';
import { withNoBasemapOption } from '../utils/no-basemap';
import { Proj } from '../utils/projections';
import { isCesiumSceneLoading } from '../utils/tile-loading';
import { ActiveLayersWidget } from './active-layers/active-layers.widget';
import { BaseMapWidget } from './base-map/base-map.widget';
import { BaseMapStatusSymbologyOptions, BaseMapStatusSymbologyProvider } from './base-map-status';
import { DebuggerWidget } from './debugger/debugger.widget';
import { GeocoderOptions } from './geocoder/geocoder-panel';
import { GeocoderWidget } from './geocoder/geocoder.widget';
import { DEFAULT_TERRAIN_PROVIDER_URL } from './helpers/constants';
import { pointToLonLat } from './helpers/geojson/point.geojson';
import LayerManager, { IRasterLayer, LegendExtractor, DrapingLayerPredicate, type ILayerManagerMetaMapping } from './layers-manager';
import { LegendWidget, IMapLegend, LegendSidebar } from './legend';
import { CesiumScreenshotMixin, type ICesiumScreenshotApi } from './mixins/screenshot.mixin';
import type { CesiumColor } from './proxied.types';
import { CesiumCompassTool } from './tools/cesium-compass.tool';
import { CoordinatesTrackerTool } from './tools/coordinates-tracker.tool';
import { InspectorTool } from './tools/inspector.tool';
import { ScaleTrackerTool } from './tools/scale-tracker.tool';
import { ZoomButtonsTool } from './tools/zoom-buttons.tool';
import { ZoomLevelTrackerTool } from './tools/zoom-level-tracker.tool';

import './map.css';
import '@map-colonies/react-core/dist/linear-progress/styles';
import '@map-colonies/react-core/dist/checkbox/styles';

interface ViewerProps extends ComponentProps<typeof Viewer> {}

const TWO = 2;
const DEFAULT_HEIGHT = 212;
const DEFAULT_WIDTH = 260;
const DEFAULT_DYNAMIC_HEIGHT_INCREMENT = 0;
const DEFAULT_CONTEXT_OPTIONS = { webgl: {} };
const SCREENSHOT_CONTEXT_OPTIONS = { webgl: { preserveDrawingBuffer: true } };

interface ICameraPosition {
  longitude: number;
  latitude: number;
  height: number | undefined;
}

interface ICameraState {
  position: ICameraPosition;
  direction?: Cartesian3;
  up?: Cartesian3;
  right?: Cartesian3;
  transform?: Matrix4;
  frustum?: PerspectiveFrustum | PerspectiveOffCenterFrustum | OrthographicFrustum;
}

export class CesiumViewer extends CesiumViewerCls {
  public layersManager?: LayerManager;
  public screenshot?: ICesiumScreenshotApi;

  public constructor(container: string | Element, options?: CesiumViewerCls.ConstructorOptions) {
    super(container, options);
  }
}

export type MapViewState = {
  currentZoomLevel: number;
  shouldOptimizedTileRequests: boolean;
  showCesiumInspector: boolean;
};

interface IMapViewState {
  viewState: MapViewState;
  setViewState: React.Dispatch<React.SetStateAction<MapViewState>>;
}

interface IMapContext extends IMapViewState {
  mapViewer: CesiumViewer;
}

const mapContext = createContext<IMapContext | null>(null);
const MapViewProvider = mapContext.Provider;

export interface IContextMenuData {
  data: Record<string, unknown>[];
  position: {
    x: number;
    y: number;
  };
  coordinates: { latitude: number; longitude: number };
  style?: Record<string, string>;
  size?: {
    height: number;
    width: number;
  };
  handleClose: () => void;
  contextEvt: MouseEvent | TouchEvent | KeyboardEvent | React.MouseEvent | React.TouchEvent | React.KeyboardEvent;
}

export interface IBaseMap {
  id: string;
  title?: string;
  thumbnail?: string;
  isCurrent?: boolean;
  isForPreview?: boolean;
  /** The base map has layers that could not be resolved (shown with the 'broken' status). */
  isBroken?: boolean;
  baseRasterLayers: IRasterLayer[];
}

export interface IBaseMaps {
  maps: IBaseMap[];
}

export interface ITerrain {
  id: string;
  url: string;
  title?: string;
  thumbnail?: string;
  isCurrent?: boolean;
  terrainProvider?: TerrainProvider;
}

interface ILegends {
  legendsList?: IMapLegend[];
  emptyText?: string;
  title?: string;
  actionsTexts?: { docText: string; imgText: string };
  mapLegendsExtractor?: LegendExtractor;
}

export interface CesiumMapProps extends ViewerProps {
  layerManagerMetaMapping: ILayerManagerMetaMapping;
  auth?: InjectedAuth;
  showMousePosition?: boolean;
  showZoomLevel?: boolean;
  showScale?: boolean;
  showLoadingProgress?: boolean;
  showCompass?: boolean;
  showZoomButtons?: boolean;
  showDebugger?: boolean;
  showActiveLayers?: boolean;
  projection?: Proj;
  center?: [number, number];
  zoom?: number;
  locale?: { [key: string]: string };
  baseMaps?: IBaseMaps;
  /** Badge colors, icons and border of the base map statuses default / preview / broken (base maps panel, active layers). */
  baseMapStatusSymbology?: BaseMapStatusSymbologyOptions;
  terrains?: ITerrain[];
  terrainProvider?: TerrainProvider;
  imageryContextMenu?: React.ReactElement<IContextMenuData>;
  imageryContextMenuSize?: {
    height: number;
    width: number;
    dynamicHeightIncrement?: number;
  };
  legends?: ILegends;
  geocoderPanel?: GeocoderOptions[];
  drapingLayerPredicate?: DrapingLayerPredicate;
  screenshotEnabled?: boolean;
  globeBaseColor?: CesiumColor;
}

export const useCesiumMap = (): CesiumViewer => {
  const mapViewer = useContext(mapContext);

  if (mapViewer == null) {
    throw new Error('map context is null, please check the provider');
  }

  return mapViewer.mapViewer;
};

export const useCesiumMapViewstate = (): IMapViewState => {
  // @ts-ignore
  const { mapViewer, ...rest } = useContext<IMapContext | null>(mapContext);

  if (rest === null) {
    throw new Error('map context viewstate is null, please check the provider');
  }

  return rest;
};

export const CesiumMap: React.FC<CesiumMapProps> = (props) => {
  const { auth, ...restProps } = props;
  const ref = useRef<CesiumComponentRef<CesiumViewer>>(null);
  const [mapViewRef, setMapViewRef] = useState<CesiumViewer>();
  const [locale, setLocale] = useState<{ [key: string]: string }>();
  const [projection, setProjection] = useState<Proj>();
  const [showMousePosition, setShowMousePosition] = useState<boolean>();
  const [showZoomLevel, setShowZoomLevel] = useState<boolean>();
  const [showScale, setShowScale] = useState<boolean>();
  const [showCompass, setShowCompass] = useState<boolean>();
  const [showZoomButtons, setShowZoomButtons] = useState<boolean>();
  const [showActiveLayers, setShowActiveLayers] = useState<boolean>();
  const [showLoadingProgress, setShowLoadingProgress] = useState<boolean>();
  const [isLoadingTiles, setIsLoadingTiles] = useState<boolean>(false);
  const [isLoadingDataLayer, setIsLoadingDataLayer] = useState<boolean>(false);
  const cameraStateRef = useRef<ICameraState | undefined>();
  const [legendsList, setLegendsList] = useState<IMapLegend[]>([]);
  const [baseMaps, setBaseMaps] = useState<IBaseMaps | undefined>();
  const [terrains, setTerrains] = useState<ITerrain[] | undefined>();
  const [showImageryMenu, setShowImageryMenu] = useState<boolean>(false);
  const imageryMenuEvent = useRef<MouseEvent>();
  const [imageryMenuPosition, setImageryMenuPosition] = useState<Record<string, unknown> | undefined>(undefined);
  const [isLegendsSidebarOpen, setIsLegendsSidebarOpen] = useState<boolean>(false);
  const [rightClickCoordinates, setRightClickCoordinates] = useState<{ longitude: number; latitude: number }>();
  const [viewState, setViewState] = useState<MapViewState>();
  const theme = useTheme();
  const themeCesium = useMappedCesiumTheme(theme);

  const isLoadingProgress = useMemo(() => {
    return isLoadingTiles || isLoadingDataLayer;
  }, [isLoadingTiles, isLoadingDataLayer]);

  useEffect(() => {
    setViewState({
      currentZoomLevel: -1,
      shouldOptimizedTileRequests: false,
      showCesiumInspector: false,
    });
  }, []);

  // In resium v1.23, cesiumElement is set asynchronously — extend is called by Cesium after the
  // viewer is fully created, making it the reliable "onReady" hook.
  const onViewerReady = useCallback((viewer: CesiumViewerCls) => {
    if (props.globeBaseColor) {
      viewer.scene.globe.baseColor = props.globeBaseColor;
    }
    setMapViewRef(viewer as CesiumViewer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const userExtend = (props as ViewerProps).extend;
  const userExtendList = userExtend ? (Array.isArray(userExtend) ? userExtend : [userExtend]) : [];
  const mergedExtend = [...userExtendList, ...(props.screenshotEnabled ? [CesiumScreenshotMixin] : []), onViewerReady];

  const viewerProps: ViewerProps = {
    fullscreenButton: true,
    timeline: false,
    animation: false,
    baseLayerPicker: false,
    geocoder: false,
    navigationHelpButton: false,
    homeButton: isNumber(props.zoom) && isArray(props.center),
    sceneModePicker: true,
    baseLayer: false,
    contextOptions: props.screenshotEnabled ? SCREENSHOT_CONTEXT_OPTIONS : DEFAULT_CONTEXT_OPTIONS,
    ...(restProps as ViewerProps),
    extend: mergedExtend,
  };

  const getImageryMenuStyle = (
    x: number,
    y: number,
    menuWidth: number,
    menuHeight: number,
    menuDynamicHeightIncrement: number
  ): Record<string, string> => {
    const container = (mapViewRef as CesiumViewer).container;
    const mapWidth = container.clientWidth;
    const mapHeight = container.clientHeight;
    const calculatedHeight = menuHeight + menuDynamicHeightIncrement;
    return {
      left: `${mapWidth - x < menuWidth ? x - (menuWidth - (mapWidth - x)) : x}px`,
      top: `${mapHeight - y < calculatedHeight ? y - (calculatedHeight - (mapHeight - y)) : y}px`,
    };
  };

  const contextMenuHandler = useCallback(
    (evt: any) => {
      if (mapViewRef) {
        const pos = { x: evt.offsetX, y: evt.offsetY } as Record<string, unknown>;

        setShowImageryMenu(false);
        setImageryMenuPosition(pos);
        setRightClickCoordinates(pointToLonLat(mapViewRef, pos.x as number, pos.y as number));
        setShowImageryMenu(true);
        imageryMenuEvent.current = evt as unknown as MouseEvent;
      }
    },
    [mapViewRef]
  );

  useEffect(() => {
    if (mapViewRef && props.imageryContextMenu) {
      // Previews implementation with cesium's events wont expose the native 'contextmenu' event in its callback.
      // We need the native event for the new context menu component.
      // This is a workaround.
      mapViewRef.scene.canvas.removeEventListener('contextmenu', contextMenuHandler);
      mapViewRef.scene.canvas.addEventListener('contextmenu', contextMenuHandler);
      return () => {
        mapViewRef.scene.canvas.removeEventListener('contextmenu', contextMenuHandler);
      };
    }
  }, [mapViewRef, props.imageryContextMenu, contextMenuHandler]);

  const contextValue = useMemo(() => {
    if (!mapViewRef) {
      return null;
    }

    if (!mapViewRef.layersManager) {
      Object.assign(mapViewRef, {
        layersManager: new LayerManager(
          mapViewRef,
          props.layerManagerMetaMapping,
          props.legends?.mapLegendsExtractor,
          () => {
            setLegendsList(mapViewRef.layersManager?.legendsList as IMapLegend[]);
          },
          viewState?.shouldOptimizedTileRequests,
          props.drapingLayerPredicate,
          auth
        ),
      });
    }

    return {
      mapViewer: mapViewRef,
      viewState,
      setViewState,
    };
  }, [props.layerManagerMetaMapping, props.legends, props.drapingLayerPredicate, auth, mapViewRef, viewState]);

  useEffect(() => {
    const augmentedBaseMaps = props.baseMaps ? withNoBasemapOption(props.baseMaps, get(props.locale, 'NONE') ?? 'None') : undefined;
    setBaseMaps(augmentedBaseMaps);
    mapViewRef?.layersManager?.registerBaseMaps(augmentedBaseMaps?.maps ?? []);
    const currentMap = augmentedBaseMaps?.maps.find((map: IBaseMap) => map.isCurrent);
    if (currentMap && mapViewRef) {
      mapViewRef.layersManager?.setBaseMapLayers(currentMap);
    }
  }, [props.baseMaps, props.locale, mapViewRef]);

  useEffect(() => {
    if (mapViewRef?.layersManager) {
      mapViewRef.layersManager.setShouldOptimizedTileRequests(viewState?.shouldOptimizedTileRequests ?? false);
    }
  }, [viewState?.shouldOptimizedTileRequests, mapViewRef]);

  useEffect(() => {
    const newTerrains =
      props.terrains ||
      (mapViewRef && mapViewRef.terrainProvider
        ? [
            {
              id: '1',
              url: DEFAULT_TERRAIN_PROVIDER_URL,
              title: 'Default Terrain',
              thumbnail: 'Cesium/Widgets/Images/TerrainProviders/Ellipsoid.png',
              isCurrent: true,
              terrainProvider: mapViewRef.terrainProvider,
            },
          ]
        : undefined);
    setTerrains(newTerrains);
  }, [props.terrains, mapViewRef]);

  useEffect(() => {
    setProjection(props.projection ?? Proj.WGS84);
  }, [props.projection]);

  useEffect(() => {
    setLocale(props.locale);
  }, [props.locale]);

  useEffect(() => {
    setShowMousePosition(props.showMousePosition ?? true);
  }, [props.showMousePosition]);

  useEffect(() => {
    setShowZoomLevel(props.showZoomLevel ?? true);
  }, [props.showZoomLevel]);

  useEffect(() => {
    setShowScale(props.showScale ?? true);
  }, [props.showScale]);

  useEffect(() => {
    setShowCompass(props.showCompass ?? true);
  }, [props.showCompass]);

  useEffect(() => {
    setShowLoadingProgress(props.showLoadingProgress ?? true);
  }, [props.showLoadingProgress]);

  useEffect(() => {
    setShowActiveLayers(props.showActiveLayers ?? true);
  }, [props.showActiveLayers]);

  useEffect(() => {
    const getCameraPosition = (): ICameraPosition => {
      if (mapViewRef === undefined) {
        return {
          longitude: 0,
          latitude: 0,
          height: 0,
        };
      }

      const getCameraPositionCartographic = (): ICameraPosition => {
        const camPos = mapViewRef.camera.positionCartographic;
        return {
          longitude: toDegrees(camPos.longitude),
          latitude: toDegrees(camPos.latitude),
          height: camPos.height,
        };
      };

      // https://stackoverflow.com/questions/33348761/get-center-in-cesium-map
      if (mapViewRef.scene.mode === SceneMode.SCENE3D) {
        const windowPosition = new Cartesian2(mapViewRef.container.clientWidth / TWO, mapViewRef.container.clientHeight / TWO);
        const pickRay = mapViewRef.scene.camera.getPickRay(windowPosition);
        const pickPosition = mapViewRef.scene.globe.pick(pickRay as Ray, mapViewRef.scene);

        // When camera is tilted towards the sky in 3d mode, pick couldn't pick the position and returns undefined,
        // Then the cartesianToCartographic will crash the map.
        if (!pickPosition)
          return {
            longitude: 0,
            latitude: 0,
            height: 0,
          };

        const pickPositionCartographic = mapViewRef.scene.globe.ellipsoid.cartesianToCartographic(pickPosition as Cartesian3);

        // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
        return pickPositionCartographic !== undefined
          ? {
              longitude: toDegrees(pickPositionCartographic.longitude),
              latitude: toDegrees(pickPositionCartographic.latitude),
              height: mapViewRef.scene.camera.positionCartographic.height,
            }
          : getCameraPositionCartographic();
      } else {
        return getCameraPositionCartographic();
      }
    };

    if (mapViewRef) {
      const moveEndHandler = () => {
        if (mapViewRef.scene.mode !== SceneMode.MORPHING) {
          const camera = mapViewRef.camera;

          const store: ICameraState = {
            position: getCameraPosition(),
            direction: camera.direction.clone(),
            up: camera.up.clone(),
            right: camera.right.clone(),
            transform: camera.transform.clone(),
            frustum: camera.frustum.clone(),
          };
          cameraStateRef.current = store;
        }
      };

      const removeMoveEndListener = mapViewRef.camera.moveEnd.addEventListener(moveEndHandler);
      let removeTilesLoadingListener: (() => void) | undefined;
      let dataLayerUpdatedHandler: ((meta: any) => void) | undefined;

      if (showLoadingProgress) {
        let isTilesLoadingTracked = isCesiumSceneLoading(mapViewRef);
        setIsLoadingTiles(isTilesLoadingTracked);
        const checkTilesLoadingHandler = () => {
          const nextIsLoading = isCesiumSceneLoading(mapViewRef);
          if (nextIsLoading !== isTilesLoadingTracked) {
            isTilesLoadingTracked = nextIsLoading;
            setIsLoadingTiles(nextIsLoading);
          }
        };
        removeTilesLoadingListener = mapViewRef.scene.postRender.addEventListener(checkTilesLoadingHandler);

        dataLayerUpdatedHandler = () => {
          let loading = false;
          mapViewRef.layersManager?.dataLayerList.forEach((dataLayer) => {
            if (
              typeof dataLayer.meta.items === 'number' &&
              typeof dataLayer.meta.total === 'number' &&
              dataLayer.meta.items > 0 &&
              dataLayer.meta.items < dataLayer.meta.total
            ) {
              loading = true;
              return;
            }
          });
          setIsLoadingDataLayer(loading);
        };
        mapViewRef.layersManager?.addDataLayerUpdatedListener(dataLayerUpdatedHandler);
      }

      return () => {
        try {
          removeMoveEndListener();
          removeTilesLoadingListener?.();
          if (dataLayerUpdatedHandler) {
            mapViewRef.layersManager?.removeDataLayerUpdatedListener(dataLayerUpdatedHandler);
          }
        } catch (e) {
          console.error('Cesium map listeners cleanup failed:', e);
        }
      };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapViewRef]);

  useEffect(() => {
    const morphCompleteHandler = (): void => {
      if (mapViewRef && cameraStateRef.current) {
        const cameraState = cameraStateRef.current;
        void mapViewRef.camera.flyTo({
          destination: Cartesian3.fromDegrees(cameraState.position.longitude, cameraState.position.latitude, cameraState.position.height),
          duration: 0,
        });
      }
    };

    const removeMorphCompleteListener = mapViewRef?.scene.morphComplete.addEventListener(morphCompleteHandler);

    return (): void => {
      try {
        removeMorphCompleteListener?.();
      } catch (e) {
        console.error('morphCompleteHandler event not cleaned:', e);
      }
    };
  }, [mapViewRef]);

  useEffect(() => {
    const zoom = props.zoom;
    const center = props.center;
    if (mapViewRef && isNumber(zoom) && isArray(center)) {
      const longitude = center[0];
      const latitude = center[1];
      const height = getAltitude(zoom);
      void mapViewRef.camera.flyTo({
        destination: Cartesian3.fromDegrees(longitude, latitude, height),
        duration: 0,
      });
      const homeButtonCommand = mapViewRef.homeButton.viewModel.command;
      const customHomeButtonHandler = function (event: any) {
        void mapViewRef.camera.flyTo({
          destination: Cartesian3.fromDegrees(longitude, latitude, height),
          duration: 1,
        });
        event.cancel = true;
      };
      homeButtonCommand.beforeExecute.addEventListener(customHomeButtonHandler);
      return (): void => {
        homeButtonCommand.beforeExecute.removeEventListener(customHomeButtonHandler);
        try {
          homeButtonCommand.beforeExecute.removeEventListener(customHomeButtonHandler);
        } catch (e) {
          console.error('customHomeButtonHandler event not cleaned');
        }
      };
    }
  }, [props.zoom, props.center, mapViewRef]);

  useEffect(() => {
    setShowZoomButtons(props.showZoomButtons ?? true);
  }, [props.showZoomButtons]);

  const updateLegendToggle = () => {
    setIsLegendsSidebarOpen((prev) => !prev);
  };

  const getViewerPortalTarget = useCallback(
    (selector: string): Element | null | undefined => {
      return mapViewRef?.container?.querySelector(selector);
    },
    [mapViewRef]
  );

  const bindCustomToolsToViewer = useCallback((): JSX.Element | undefined => {
    const viewerContainer = getViewerPortalTarget('.cesium-viewer');
    if (!viewerContainer) {
      return undefined;
    }
    return (
      mapViewRef &&
      createPortal(
        <>
          {showLoadingProgress && isLoadingProgress && <LinearProgress style={{ position: 'absolute', top: 0, height: '10px', zIndex: 4 }} />}
          {showCompass && <CesiumCompassTool locale={locale} />}
          <Box className="bottomToolsContainer">
            {showMousePosition && <CoordinatesTrackerTool projection={projection} />}
            {showZoomLevel && <ZoomLevelTrackerTool locale={locale} valueBy="RENDERED_TILES" />}
            {showScale && <ScaleTrackerTool locale={locale} />}
          </Box>
          {showZoomButtons && <ZoomButtonsTool />}
        </>,
        viewerContainer
      )
    );
  }, [
    getViewerPortalTarget,
    locale,
    projection,
    showMousePosition,
    showScale,
    isLoadingProgress,
    showCompass,
    showLoadingProgress,
    showZoomButtons,
    showZoomLevel,
    mapViewRef,
  ]);

  const bindToolsToToolbar = useCallback((): JSX.Element | undefined => {
    const toolbarContainer = getViewerPortalTarget('.cesium-viewer-toolbar');
    if (!toolbarContainer) {
      return undefined;
    }
    return (
      mapViewRef &&
      createPortal(
        <>
          {props.geocoderPanel && <GeocoderWidget options={[...props.geocoderPanel]} locale={locale} />}
          <BaseMapWidget baseMaps={baseMaps} terrains={terrains} locale={locale} />
          {props.showDebugger && <DebuggerWidget locale={locale} />}
          <LegendWidget legendToggle={updateLegendToggle} />
        </>,
        toolbarContainer
      )
    );
  }, [getViewerPortalTarget, locale, baseMaps, terrains, props.geocoderPanel, props.showDebugger, mapViewRef]);

  const bindInspectorsToWidgets = useCallback((): JSX.Element | undefined => {
    const widgetContainer = getViewerPortalTarget('.cesium-widget');
    if (!widgetContainer) {
      return undefined;
    }
    return (
      mapViewRef &&
      createPortal(
        <Box className="cesium-viewer-cesiumInspectorContainer widgetsContainer">
          {showActiveLayers && <ActiveLayersWidget locale={locale} />}
          {viewState?.showCesiumInspector && <InspectorTool />}
        </Box>,
        widgetContainer
      )
    );
  }, [getViewerPortalTarget, locale, viewState?.showCesiumInspector, showActiveLayers, mapViewRef]);

  return (
    <ThemeProvider id="cesiumTheme" options={themeCesium}>
      <Viewer className="viewer" full ref={ref} {...viewerProps}>
        {contextValue && (
          <MapViewProvider value={contextValue as IMapContext}>
            <BaseMapStatusSymbologyProvider symbology={props.baseMapStatusSymbology}>
              <LegendSidebar
                title={props.legends?.title}
                isOpen={isLegendsSidebarOpen}
                toggleSidebar={updateLegendToggle}
                noLegendsText={props.legends?.emptyText}
                legends={props.legends?.legendsList ?? legendsList}
                actionsTexts={props.legends?.actionsTexts}
              />
              {props.children}
              {bindCustomToolsToViewer()}
              {bindToolsToToolbar()}
              {bindInspectorsToWidgets()}
              {props.imageryContextMenu &&
                showImageryMenu &&
                imageryMenuPosition &&
                rightClickCoordinates &&
                React.cloneElement(props.imageryContextMenu, {
                  data: mapViewRef?.layersManager?.findLayerByPOI(
                    imageryMenuPosition.x as number,
                    imageryMenuPosition.y as number,
                    false
                  ) as unknown as Record<string, unknown>[],
                  position: {
                    x: imageryMenuPosition.x as number,
                    y: imageryMenuPosition.y as number,
                  },
                  coordinates: rightClickCoordinates,
                  style: getImageryMenuStyle(
                    imageryMenuPosition.x as number,
                    imageryMenuPosition.y as number,
                    props.imageryContextMenuSize?.width ?? DEFAULT_WIDTH,
                    props.imageryContextMenuSize?.height ?? DEFAULT_HEIGHT,
                    props.imageryContextMenuSize?.dynamicHeightIncrement ?? DEFAULT_DYNAMIC_HEIGHT_INCREMENT
                  ),
                  size: props.imageryContextMenuSize ?? {
                    height: DEFAULT_HEIGHT,
                    width: DEFAULT_WIDTH,
                  },
                  handleClose: () => {
                    setShowImageryMenu(!showImageryMenu);
                  },
                  contextEvt: imageryMenuEvent.current,
                })}
            </BaseMapStatusSymbologyProvider>
          </MapViewProvider>
        )}
      </Viewer>
    </ThemeProvider>
  );
};
