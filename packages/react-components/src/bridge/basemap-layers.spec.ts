import type { CapabilityWMTS } from '@map-colonies/wmts-client';
import type { Basemap, BasemapLayerOutput } from '@map-colonies/app-shared';
import type { ILayerManagerMetaMapping } from '../components/cesium-map/layers-manager';
import { buildRasterLayerFromBasemapLayer, toIBaseMaps } from './basemap-layers';

type Source = BasemapLayerOutput['source'];

const mapping: ILayerManagerMetaMapping = {
  layer: { id: 'id', name: 'layerRecord.productName', footprint: 'layerRecord.footprint' },
};

const WMTS_TEMPLATE = 'https://example.com/wmts/ortho/{TileMatrixSet}/{TileMatrix}/{TileCol}/{TileRow}.png';

const capability: CapabilityWMTS = {
  id: 'ortho-1.0',
  style: [{ value: 'default', isDefault: 'true' }],
  format: ['image/png'],
  tileMatrixSet: [{ tileMatrixSetID: 'newGrids', tileMatrixLabels: ['0', '1', '2'] }],
  url: [{ format: 'image/png', resourceType: 'tile', template: WMTS_TEMPLATE }],
};

const uniqueness = { productId: 'ortho', productType: 'Orthophoto' };

const record = (links: { protocol: string; url: string }[]): Source => {
  const source = {
    type: 'CATALOG_RESOURCE',
    domain: 'RASTER',
    uniqueness,
    status: 'RESOLVED',
    layer: {
      ...uniqueness,
      productName: 'Ortho best',
      footprint: {
        type: 'Polygon',
        coordinates: [
          [
            [34, 31],
            [35, 31],
            [35, 32],
            [34, 32],
            [34, 31],
          ],
        ],
      },
      links,
    },
    capabilities: capability,
  } as Source;
  return source;
};

const external = (protocol: string, extras?: Record<string, unknown>): Source => {
  const source = {
    type: 'EXTERNAL',
    status: 'RESOLVED',
    details: { protocol, name: 'OSM', url: 'https://tiles.example.test/{z}/{x}/{y}.png', extras },
  } as Source;
  return source;
};

const layer = (source: Source, overrides: Partial<BasemapLayerOutput> = {}): BasemapLayerOutput => {
  const basemapLayer = { id: 'basemap-layer-1', order: 2, opacity: 0.5, shouldBeUsedInModelDraping: true, source, ...overrides };
  return basemapLayer;
};

const rectangle = { west: 34, south: 31, east: 35, north: 32 };

describe('buildRasterLayerFromBasemapLayer', () => {
  it('builds an external XYZ layer from its details', () => {
    expect(buildRasterLayerFromBasemapLayer(layer(external('XYZ', { maximumLevel: 18 })), mapping)).toEqual({
      id: 'basemap-layer-1',
      type: 'XYZ',
      opacity: 0.5,
      zIndex: 2,
      show: true,
      shouldBeUsedInModelDraping: true,
      noAuth: true,
      layerRecord: { productName: 'OSM' },
      options: { maximumLevel: 18, url: 'https://tiles.example.test/{z}/{x}/{y}.png' },
    });
  });

  it('fills the WMTS options an external WMTS layer does not set', () => {
    const rasterLayer = buildRasterLayerFromBasemapLayer(layer(external('WMTS', { layer: 'osm', format: 'image/jpeg' })), mapping);

    expect(rasterLayer?.options).toEqual({
      url: 'https://tiles.example.test/{z}/{x}/{y}.png',
      layer: 'osm',
      style: 'default',
      format: 'image/jpeg',
      tileMatrixSetID: 'XXX_DEFAULT_tileMatrixSetID_XXX',
    });
  });

  it('skips an external layer of a protocol the map does not support', () => {
    expect(buildRasterLayerFromBasemapLayer(layer(external('OSM')), mapping)).toBeUndefined();
  });

  it('skips an unresolved catalog layer', () => {
    const unresolved = { type: 'CATALOG_RESOURCE', domain: 'RASTER', uniqueness, status: 'UNRESOLVED', layer: null, capabilities: null };

    expect(buildRasterLayerFromBasemapLayer(layer(unresolved as Source), mapping)).toBeUndefined();
  });

  it("builds a catalog layer from its capability, preferring the record's WMTS link, under the basemap layer's id", () => {
    const source = record([
      { protocol: 'WMS', url: 'https://example.com/wms' },
      { protocol: 'WMTS', url: 'https://example.com/wmts' },
    ]);

    const rasterLayer = buildRasterLayerFromBasemapLayer(layer(source), mapping);

    expect(rasterLayer).toMatchObject({
      id: 'basemap-layer-1',
      type: 'WMTS',
      opacity: 0.5,
      zIndex: 2,
      show: true,
      shouldBeUsedInModelDraping: true,
      options: { url: WMTS_TEMPLATE, layer: 'ortho-1.0', tileMatrixSetID: 'newGrids', rectangle },
    });
    expect(rasterLayer?.layerRecord).toBe((source as { layer: unknown }).layer);
  });

  it("builds a WMS catalog layer of the record's product", () => {
    const rasterLayer = buildRasterLayerFromBasemapLayer(layer(record([{ protocol: 'WMS', url: 'https://example.com/wms' }])), mapping);

    expect(rasterLayer).toMatchObject({ type: 'WMS', options: { url: 'https://example.com/wms', layers: 'ortho', rectangle } });
  });

  it('builds an XYZ catalog layer from its link', () => {
    const rasterLayer = buildRasterLayerFromBasemapLayer(layer(record([{ protocol: 'XYZ', url: 'https://example.com/{z}/{x}/{y}' }])), mapping);

    expect(rasterLayer).toMatchObject({ type: 'XYZ', options: { url: 'https://example.com/{z}/{x}/{y}', rectangle } });
  });

  it('skips a catalog layer whose record has no link URL', () => {
    expect(buildRasterLayerFromBasemapLayer(layer(record([])), mapping)).toBeUndefined();
  });

  it('skips a catalog layer whose capability cannot give WMTS options', () => {
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const source = { ...record([{ protocol: 'WMTS', url: 'https://example.com/wmts' }]), capabilities: { ...capability, url: [] } };

    expect(buildRasterLayerFromBasemapLayer(layer(source as Source), mapping)).toBeUndefined();
    expect(consoleError).toHaveBeenCalledTimes(1);
    consoleError.mockRestore();
  });
});

describe('toIBaseMaps', () => {
  const basemap: Basemap = {
    id: 'basemap-1',
    name: 'Streets',
    thumbnail: { url: 'https://example.com/thumb.png' },
    isCurrent: true,
    isForPreview: false,
    layers: [
      layer(external('XYZ'), { id: 'top', order: 1 }),
      layer(external('OSM'), { id: 'unsupported', order: 2 }),
      layer(external('XYZ'), { id: 'bottom', order: 0 }),
    ],
  };

  it('gives the map each basemap with its drawable layers, bottom first', () => {
    const { maps } = toIBaseMaps([basemap], mapping, {
      resolveThumbnailUrl: (url: string): string => {
        const withToken = `${url}?token=secret`;
        return withToken;
      },
    });

    expect(maps).toHaveLength(1);
    expect(maps[0]).toMatchObject({
      id: 'basemap-1',
      title: 'Streets',
      thumbnail: 'https://example.com/thumb.png?token=secret',
      isCurrent: true,
      isForPreview: false,
    });
    expect(
      maps[0].baseRasterLayers.map((rasterLayer) => {
        return rasterLayer.id;
      })
    ).toEqual(['bottom', 'top']);
  });

  it('builds the layers with the given builder', () => {
    const buildRasterLayer = jest.fn().mockReturnValue(undefined);

    const { maps } = toIBaseMaps([basemap], mapping, { buildRasterLayer });

    expect(buildRasterLayer).toHaveBeenCalledTimes(3);
    expect(maps[0].baseRasterLayers).toEqual([]);
    expect(maps[0].thumbnail).toBe('https://example.com/thumb.png');
  });
});
