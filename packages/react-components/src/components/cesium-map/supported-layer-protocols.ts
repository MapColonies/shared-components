import { ProtocolType } from '../models/protocol-type.enum';

export const SUPPORTED_LAYER_PROTOCOLS = [ProtocolType.WMTS, ProtocolType.WMS, ProtocolType.XYZ] as const;
