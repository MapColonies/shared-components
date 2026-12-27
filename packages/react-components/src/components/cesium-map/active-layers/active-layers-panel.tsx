import { Cesium3DTileset, Rectangle } from 'cesium';
import { get } from 'lodash';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Tooltip, Typography } from '@map-colonies/react-core';
import bbox from '@turf/bbox';
import { Box } from '../../box';
import {
  getDataLayerName,
  getLayerFootprint,
  getLayerId,
  getLayerName,
  ICesiumImageryLayer,
  isBaseMapLayer,
  isDrapableModelTileset,
  isManagedImageryLayer,
  isServiceLayer,
  getServiceLayerId,
  getServiceLayerName,
} from '../layers-manager';
import { useCesiumMap } from '../map';
import { baseMapStatusSymbologyToCssVars, useBaseMapStatusSymbology } from '../base-map-status';

import './active-layers-panel.css';

const IMAGERY = 'Imagery';
const SERVICE = 'Service';
const DATA = 'Data';
const THREE_D = '3D';

interface IActiveLayer {
  id: string;
  name: string;
  isDisabled: boolean;
  isBroken?: boolean;
  rect?: Rectangle;
  zoomToTarget?: Cesium3DTileset;
}

interface ISection {
  id: string;
  values: IActiveLayer[];
}

interface IActiveLayersPanelProps {
  locale?: { [key: string]: string };
}

const extractModelName = (rawUrl: string): string => {
  try {
    const { hostname, pathname } = new URL(rawUrl);
    const segments = pathname.split('/').filter((s) => s.length > 0);
    if (segments.length >= 2) {
      return `${segments[segments.length - 2]}/${segments[segments.length - 1]}`;
    }
    if (segments.length === 1) {
      return segments[0];
    }
    return hostname;
  } catch {
    return rawUrl;
  }
};

export const ActiveLayersPanel: React.FC<IActiveLayersPanelProps> = ({ locale }) => {
  const mapViewer = useCesiumMap();
  const symbology = useBaseMapStatusSymbology();
  const symbologyStyle = useMemo(() => baseMapStatusSymbologyToCssVars(symbology), [symbology]);
  const [sections, setSections] = useState<ISection[]>([
    { id: IMAGERY, values: [] },
    { id: SERVICE, values: [] },
    { id: DATA, values: [] },
    { id: THREE_D, values: [] },
  ]);
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});

  const getLabel = (key: string) => {
    return get(locale, key.toUpperCase()) ?? key;
  };

  const getLayerList = useCallback((): ICesiumImageryLayer[] => {
    return mapViewer.layersManager?.layerList ?? [];
  }, [mapViewer]);

  const getImageryLayers = useCallback((): IActiveLayer[] => {
    const layerList = getLayerList();
    return layerList.length > 0
      ? layerList
          .map((layer): IActiveLayer | undefined => {
            const meta = get(layer, 'meta');
            const layerId = getLayerId(layer);
            if (!isManagedImageryLayer(layerId)) {
              return undefined;
            }
            return {
              id: layerId as string,
              name: (getLayerName(layer) ?? layerId) as string,
              rect: layer.rectangle,
              isDisabled: isBaseMapLayer(meta as Record<string, unknown>),
              isBroken: get(meta, 'isBroken') === true,
            };
          })
          .filter((item): item is IActiveLayer => item !== undefined)
      : [];
  }, [getLayerList]);

  const getServiceLayers = useCallback((): IActiveLayer[] => {
    const layerList = getLayerList();
    return layerList.length > 0
      ? layerList
          .map((layer, i): IActiveLayer | undefined => {
            if (!isServiceLayer(getLayerId(layer))) {
              return undefined;
            }
            return {
              id: getServiceLayerId(layer, i),
              name: getServiceLayerName(layer, i),
              rect: layer.rectangle,
              isDisabled: true,
            };
          })
          .filter((item): item is IActiveLayer => item !== undefined)
      : [];
  }, [getLayerList]);

  const getDataLayers = useCallback((): IActiveLayer[] => {
    return (
      mapViewer.layersManager?.dataLayerList.map((dataLayer) => {
        return {
          id: getLayerId(dataLayer) as string,
          name: (getDataLayerName(dataLayer.meta) ?? getLayerName(dataLayer)) as string,
          rect: Rectangle.fromDegrees(...bbox(getLayerFootprint(dataLayer.meta))),
          isDisabled: false,
        };
      }) || []
    );
  }, [mapViewer]);

  const get3DModels = useCallback((): IActiveLayer[] => {
    return (mapViewer.layersManager?.modelList ?? []).map((model, index): IActiveLayer => {
      const modelUrl = get(model.tileset, 'resource.url') as string | undefined;
      const modelName = getLayerName(model) ?? extractModelName(modelUrl ?? `Model #${String(index + 1)}`);
      // Non-tileset models (e.g. COPC point clouds) have no Cesium.zoomTo-compatible target,
      // so fly to their footprint from meta instead, same as data layers do.
      const footprint = isDrapableModelTileset(model.tileset) ? undefined : getLayerFootprint(model.meta);
      return {
        id: (getLayerId(model) as string) ?? `3D_MODEL_${String(index)}`,
        name: modelName,
        zoomToTarget: isDrapableModelTileset(model.tileset) ? model.tileset : undefined,
        rect: footprint !== undefined ? Rectangle.fromDegrees(...bbox(footprint)) : undefined,
        isDisabled: false,
      };
    });
  }, [mapViewer]);

  const refreshSections = useCallback((): void => {
    setSections([
      {
        id: IMAGERY,
        values: getImageryLayers(),
      },
      {
        id: SERVICE,
        values: getServiceLayers(),
      },
      {
        id: DATA,
        values: getDataLayers(),
      },
      {
        id: THREE_D,
        values: get3DModels(),
      },
    ]);
  }, [getImageryLayers, getServiceLayers, getDataLayers, get3DModels]);

  useEffect(() => {
    refreshSections();
    setCollapsedSections({
      [IMAGERY]: true,
      [SERVICE]: true,
      [DATA]: true,
      [THREE_D]: true,
    });
  }, [refreshSections]);

  useEffect(() => {
    if (!mapViewer.layersManager) {
      return;
    }
    const handleLayerEvent = (): void => {
      refreshSections();
    };
    mapViewer.layersManager.addLayerUpdatedListener(handleLayerEvent);
    mapViewer.imageryLayers.layerAdded.addEventListener(handleLayerEvent);
    mapViewer.imageryLayers.layerRemoved.addEventListener(handleLayerEvent);
    mapViewer.imageryLayers.layerMoved.addEventListener(handleLayerEvent);
    return () => {
      mapViewer.layersManager?.removeLayerUpdatedListener(handleLayerEvent);
      mapViewer.imageryLayers.layerAdded.removeEventListener(handleLayerEvent);
      mapViewer.imageryLayers.layerRemoved.removeEventListener(handleLayerEvent);
      mapViewer.imageryLayers.layerMoved.removeEventListener(handleLayerEvent);
    };
  }, [
    mapViewer.layersManager,
    mapViewer.imageryLayers.layerAdded,
    mapViewer.imageryLayers.layerRemoved,
    mapViewer.imageryLayers.layerMoved,
    refreshSections,
  ]);

  useEffect(() => {
    if (!mapViewer.layersManager) {
      return;
    }
    const handleDataLayerEvent = (): void => {
      setSections((prev) =>
        prev.map((item) =>
          item.id === DATA
            ? {
                ...item,
                values: getDataLayers(),
              }
            : item
        )
      );
    };
    mapViewer.layersManager.addDataLayerUpdatedListener(handleDataLayerEvent);
    return () => {
      mapViewer.layersManager?.removeDataLayerUpdatedListener(handleDataLayerEvent);
    };
  }, [mapViewer.layersManager, mapViewer.layersManager?.dataLayerList, getDataLayers]);

  useEffect(() => {
    if (!mapViewer.layersManager) {
      return;
    }
    const handle3DModelEvent = (): void => {
      setSections((prev) =>
        prev.map((item) =>
          item.id === THREE_D
            ? {
                ...item,
                values: get3DModels(),
              }
            : item
        )
      );
    };
    mapViewer.layersManager.addModelUpdatedListener(handle3DModelEvent);
    return () => {
      mapViewer.layersManager?.removeModelUpdatedListener(handle3DModelEvent);
    };
  }, [mapViewer.layersManager, mapViewer.layersManager?.modelList, get3DModels]);

  const toggleSection = (id: string) => {
    setCollapsedSections((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleFlyTo = (activeLayer: IActiveLayer) => {
    if (activeLayer.zoomToTarget !== undefined) {
      void mapViewer.zoomTo(activeLayer.zoomToTarget);
      return;
    }
    if (activeLayer.rect !== undefined) {
      mapViewer.camera.flyTo({ destination: activeLayer.rect });
    }
  };

  return (
    <Box className="activeLayersPanel" style={symbologyStyle}>
      {sections
        .filter((item) => item.values.length > 0)
        .map((section) => (
          <Box
            key={section.id}
            className={`cesium-cesiumInspector-section ${collapsedSections[section.id] ? 'cesium-cesiumInspector-section-collapsed' : ''}`}
            onClick={() => toggleSection(section.id)}
          >
            <Typography tag="h3" className="cesium-cesiumInspector-sectionHeader">
              {getLabel(section.id)}
            </Typography>
            <Box className="cesium-cesiumInspector-sectionContent">
              {section.values.map((activeLayer: IActiveLayer) => (
                <Box key={activeLayer.id} className="layer">
                  <Tooltip content={activeLayer.name}>
                    <Box className={`name ${activeLayer.isDisabled ? 'disabled' : ''} ${activeLayer.isBroken ? 'broken' : ''}`}>
                      {activeLayer.isBroken && <span className={`brokenIcon ${symbology.broken.icon}`} />}
                      <bdi>{activeLayer.name}</bdi>
                    </Box>
                  </Tooltip>
                  <Box className="icons">
                    <Tooltip content={get(locale, 'FLY_TO') ?? 'Fly To'}>
                      <Box
                        className="icon"
                        onClick={(event) => {
                          event.stopPropagation();
                          handleFlyTo(activeLayer);
                        }}
                      >
                        <svg fill="var(--mdc-theme-cesium-color)" width="100%" height="100%" viewBox="0 0 256 256">
                          <path d="M236,120H223.66406A96.15352,96.15352,0,0,0,136,32.33618V20a8,8,0,0,0-16,0V32.33618A96.15352,96.15352,0,0,0,32.33594,120H20a8,8,0,0,0,0,16H32.33594A96.15352,96.15352,0,0,0,120,223.66382V236a8,8,0,0,0,16,0V223.66382A96.15352,96.15352,0,0,0,223.66406,136H236a8,8,0,0,0,0-16Zm-40,16h11.59912A80.14164,80.14164,0,0,1,136,207.59912V196a8,8,0,0,0-16,0v11.59912A80.14164,80.14164,0,0,1,48.40088,136H60a8,8,0,0,0,0-16H48.40088A80.14164,80.14164,0,0,1,120,48.40088V60a8,8,0,0,0,16,0V48.40088A80.14164,80.14164,0,0,1,207.59912,120H196a8,8,0,0,0,0,16Z" />
                          <polygon points="128,80 80,170 128,150 176,170" fill="var(--mdc-theme-cesium-color)" />
                        </svg>
                      </Box>
                    </Tooltip>
                    {/* <Tooltip content={get(locale, 'REMOVE') ?? 'Remove'}>
                        <Box className={`icon ${activeLayer.isDisabled ? 'disabled' : ''}`} onClick={(event) => { event.stopPropagation(); }}>
                          <svg width="100%" height="100%" viewBox="0 0 16 16" fill="var(--mdc-theme-cesium-color)">
                            <path fillRule="evenodd" clipRule="evenodd" d="M10 3h3v1h-1v9l-1 1H4l-1-1V4H2V3h3V2a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v1zM9 2H6v1h3V2zM4 13h7V4H4v9zm2-8H5v7h1V5zm1 0h1v7H7V5zm2 0h1v7H9V5z"/>
                          </svg>
                        </Box>
                      </Tooltip> */}
                  </Box>
                </Box>
              ))}
            </Box>
          </Box>
        ))}
    </Box>
  );
};
