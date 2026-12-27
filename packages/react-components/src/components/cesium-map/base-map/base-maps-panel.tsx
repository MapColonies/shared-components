import React, { useState, useEffect, useMemo } from 'react';
import { get } from 'lodash';
import { Box } from '../../box';
import { CesiumViewer, IBaseMap, IBaseMaps, useCesiumMap } from '../map';
import { CesiumTitle } from '../widget/cesium-title';
import { BaseMapStatus } from '../base-map-status';
import { CesiumItem } from './cesium-item';

interface BaseMapsPanelProps {
  title: string;
  baseMaps: IBaseMaps;
  setCurrent: (map: IBaseMap) => void;
  locale?: { [key: string]: string };
}

export const BaseMapsPanel: React.FC<BaseMapsPanelProps> = ({ title, baseMaps, setCurrent, locale }) => {
  const mapViewer: CesiumViewer = useCesiumMap();
  const [selectedBaseMap, setSelectedBaseMap] = useState<IBaseMap | undefined>();
  const fallbackColor = mapViewer.scene.globe.baseColor.toCssColorString();
  // `isCurrent` is moved by the layers manager on every selection: the default status follows the
  // value the host app gave, captured whenever `baseMaps` changes.
  const defaultMapIds = useMemo(() => new Set(baseMaps.maps.filter((map: IBaseMap) => map.isCurrent).map((map: IBaseMap) => map.id)), [baseMaps]);
  const statusTitles = useMemo<Partial<Record<BaseMapStatus, string>>>(
    () => ({
      default: get(locale, 'BASE_MAP_DEFAULT') ?? 'Default',
      preview: get(locale, 'BASE_MAP_PREVIEW') ?? 'Preview',
      broken: get(locale, 'BASE_MAP_BROKEN') ?? 'Has unresolved layers',
    }),
    [locale]
  );

  useEffect(() => {
    const defaultMap = baseMaps.maps.find((map: IBaseMap) => map.isCurrent);
    if (defaultMap) {
      setSelectedBaseMap(defaultMap);
      setCurrent(defaultMap);
    }
  }, [baseMaps, setCurrent]);

  // Follows every base map change, including programmatic ones (layersManager.setBaseMapById)
  useEffect(() => {
    const removeListener = mapViewer.layersManager?.addBaseMapChangedListener((changed: IBaseMap) => {
      const match = baseMaps.maps.find((map: IBaseMap) => map.id === changed.id);
      setSelectedBaseMap(match);
      if (match) {
        setCurrent(match);
      }
    });
    return (): void => {
      removeListener?.();
    };
  }, [mapViewer, baseMaps, setCurrent]);

  const handleItemSelection = (id: string): void => {
    const layersManager = mapViewer.layersManager;
    if (layersManager?.setBaseMapById(id)) {
      return;
    }
    // Fallback if the base maps were not registered on the layers manager
    const selected = baseMaps.maps.find((map: IBaseMap) => map.id === id);
    if (selected) {
      layersManager?.removeBaseMapLayers();
      layersManager?.setBaseMapLayers(selected);
      baseMaps.maps.forEach((map: IBaseMap) => {
        map.isCurrent = selected === map;
      });
    }
  };

  return (
    <>
      <CesiumTitle title={title} />
      <Box className="cesium-mc-choices">
        {baseMaps.maps.map((map: IBaseMap) => (
          <CesiumItem
            key={map.id}
            item={map}
            isSelected={selectedBaseMap === map}
            onClick={() => handleItemSelection(map.id)}
            fallbackColor={fallbackColor}
            statuses={{
              isDefault: defaultMapIds.has(map.id),
              isPreview: map.isForPreview,
              isBroken: map.isBroken,
            }}
            statusTitles={statusTitles}
          />
        ))}
      </Box>
    </>
  );
};
