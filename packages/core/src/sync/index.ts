/** Internal barrel for the sync module. Not the public export surface — see `src/index.ts`. */
export {
  createCrosshairSyncBus,
  snapshotCrosshairState,
  snapshotRangeState,
  allocateSourceId,
  type SyncChannelKind,
  type CrosshairSyncState,
  type CrosshairSyncListener,
  type RangeSyncPhase,
  type RangeSyncState,
  type RangeSyncListener,
  type CrosshairSyncBusOptions,
  type CrosshairSyncBus,
} from "./sync-bus.js";

export {
  attachBroadcastSync,
  type BroadcastMessageEventLike,
  type BroadcastChannelLike,
  type CrosshairWireEnvelope,
  type RangeWireEnvelope,
  type SyncWireEnvelope,
  type BroadcastSyncOptions,
  type BroadcastSyncBridge,
} from "./broadcast-bridge.js";

export {
  createSampleReadout,
  createTraceSampleReadout,
  resolveNearestSample,
  resolveTraceCollectionReadout,
  type SampleReadout,
  type TraceSampleReadout,
  type NearestSampleOptions,
} from "./nearest-sample.js";
