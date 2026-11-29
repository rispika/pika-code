import type { PullRequestChangeBreakdown } from "@pikacode/contracts";
import { summarizeChangedFiles } from "@pikacode/shared/changedFileKind";
import type { ProviderFileStats } from "@pikacode/source-control-core/server/PullRequestProvider";

export function toChangeBreakdown(stats: ProviderFileStats): PullRequestChangeBreakdown {
  if (stats.truncated) return null;
  return summarizeChangedFiles(stats.files);
}
