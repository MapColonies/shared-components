# Public API — @map-colonies/react-components

## Single entry point

All public types and components are exported from the package root. Never import from `dist/`; the only subpaths are the ones listed under [Subpath entry points](#subpath-entry-points).

```ts
// Correct
import { CesiumMap, IRasterLayer, IMapLegend, GeocoderOptions } from '@map-colonies/react-components';

// Wrong — do not use dist subpaths
import { IRasterLayer } from '@map-colonies/react-components/dist/cesium-map/layers-manager';
import { IMapLegend }   from '@map-colonies/react-components/dist/cesium-map/legend';
```

## Subpath entry points

Two subpaths are published on purpose (`package.json#exports`), each with its own build:

| Subpath | Source | Contents |
| --- | --- | --- |
| `@map-colonies/react-components/schemas` | `src/schemas` | zod schemas of the layer options: `WmtsOptionsSchema`, `WmsOptionsSchema`, `XyzOptionsSchema` and their `*Options` / `*OptionsInput` types |
| `@map-colonies/react-components/bridge` | `src/bridge` (`vite.bridge.config.mts`) | adapters from `MCOptions` to Cesium / OpenLayers options, and from basemap-management basemaps to `IBaseMaps` |

```ts
import type { WmtsOptions } from '@map-colonies/react-components/schemas';
import { adaptCapabilityToWmtsOptions, adaptToCesiumOptions, adaptToOlOptions, toIBaseMaps } from '@map-colonies/react-components/bridge';
```

Bridge adapters:

- `adaptCapabilityToWmtsOptions(capability?)` — catalog WMTS capability → `WmtsOptions` (layer = `capability.id`, geographic tiling scheme).
- `adaptToCesium*Options(options, auth?)` / `adaptToCesiumOptions(type, options, auth?)` — `MCOptions` → Cesium imagery provider constructor options.
- `adaptToXYZOptions` / `adaptToWMTSOptions` / `adaptToWMSOptions(options, auth?)` / `adaptToOlOptions(type, options, auth?)` — `MCOptions` → OL source options. `adaptToOlLayerExtent(options, viewProjection)` gives the layer extent.

All adapters validate the options with their schema and throw when they are invalid.

`auth` (`InjectedAuth`) is applied at runtime and never stored in the options:
- `queryParameters` are appended to the tile URL(s).
- `headers`: Cesium sends them with its `Resource`; OL sends them by a `tileLoadFunction` (fetch + object URL), so cross-origin tile servers must allow the headers (CORS preflight).

`CesiumMap` takes `auth` once, when its `LayerManager` is created; changing the prop later does not reach the existing manager.

## Basemaps from basemap-management

Basemaps as basemap-management / the BFF return them (`Basemap` of `@map-colonies/app-shared`, or any object with the same fields) become map basemaps here, by the adapter in `src/bridge/basemap-layers.ts`, exported only from `@map-colonies/react-components/bridge`:

- `buildRasterLayerFromBasemapLayer(layer, layerManagerMetaMapping)` - the `IRasterLayer` of one basemap layer, under the basemap layer's id. Where and how the layer is served (protocol, url, options, record, capability) comes from `getBasemapLayerImagery` of `@map-colonies/app-shared/basemap`; only the protocols of `SUPPORTED_LAYER_PROTOCOLS` (`src/components/cesium-map/supported-layer-protocols.ts`, exported from the package root: the ones the map draws, and the source of `LayerType`) that `BasemapSupportedImageryProtocolsType` of `@map-colonies/app-shared` also allows. The layer's record becomes `layerRecord`, and its data is read and written only through `layerManagerMetaMapping`: the extent from `layer.footprint`, and a layer without a record gets its name at `layer.name`. WMTS options come from the capability when there is one, otherwise from the options with defaults. `undefined` for an undrawable layer or unusable capabilities.
- `toIBaseMaps(basemaps, layerManagerMetaMapping, { resolveThumbnailUrl?, buildRasterLayer? })` - the `IBaseMaps` a map takes, layers bottom first and undrawable ones dropped. `isCurrent` / `isForPreview` are passed through as they are. Pass the same mapping the `CesiumMap` gets.

## Barrel structure

```
src/index.ts                          ← package entry point
└── src/components/index.ts           ← aggregates all component modules
    ├── cesium-map/index.ts           ← CesiumMap + all cesium types
    │   ├── map.tsx                   → CesiumMap, IBaseMaps, IBaseMap, useCesiumMap, …
    │   ├── layers-manager.ts         → IRasterLayer, ICesiumImageryLayer, …
    │   ├── supported-layer-protocols.ts → SUPPORTED_LAYER_PROTOCOLS
    │   ├── proxied.types.ts          → CesiumXxx proxy classes
    │   ├── legend/index.tsx          → IMapLegend, LegendSidebar, LegendWidget
    │   ├── geocoder/index.ts         → GeocoderOptions, GeocoderPanel, GeocoderWidget
    │   ├── layers/, entities/, …
    │   └── tools/
    ├── ol-map/index.ts               ← OpenLayers map
    ├── date-picker/                  ← date/time pickers
    ├── file-picker/                  ← file picker
    └── … (other components)
```

## How to expose a new public type

1. Define (or import) the type in its source file, e.g. `src/components/cesium-map/my-feature.ts`.
2. Add an `export` for it in the nearest barrel — e.g. `src/components/cesium-map/index.ts`.
   ```ts
   export type { MyNewType } from './my-feature';
   // or
   export * from './my-feature';
   ```
3. The root barrel (`src/index.ts → src/components/index.ts`) will pick it up automatically.
4. Rebuild (`yarn build`) to regenerate `dist/index.d.ts`.

**Do not** create a new top-level barrel file. Everything flows through `src/components/index.ts`.

## CSS / asset imports

CSS-only imports (not types) may still reference `dist/` where no alternative exists:

```ts
import '@map-colonies/react-components/dist/date-range-picker-with-presets/styles';
```

This is acceptable until a proper CSS export strategy is in place.

## Declaration file

Types are declared in `dist/index.d.ts` (generated by `vite-plugin-dts` with `rollupTypes: true`).
The `package.json#types` field points there. No manual declaration changes are needed.
