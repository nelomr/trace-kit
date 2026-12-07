/**
 * Internal barrel for `@nmdevs/trace-kit-core`'s pure, DOM-free accessibility projection module.
 */
export type {
  A11yTableSource,
  A11yDomainWindow,
  A11yRowKind,
  A11yTableOptions,
  A11yTableRow,
  A11yTraceSummary,
  A11yTableSummary,
  A11yTableProjection,
  A11yLiveStatus,
} from "./types.js";
export { formatA11yNumber } from "./number-format.js";
export {
  DEFAULT_A11Y_MAX_ROWS,
  MIN_A11Y_ROWS,
  MAX_A11Y_ROWS,
  projectA11yTable,
  formatA11yDomainSummary,
} from "./project-table.js";
