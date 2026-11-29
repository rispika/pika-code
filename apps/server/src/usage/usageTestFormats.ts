import type { UsageProviderKind } from "@pikacode/contracts";
import type { TranscriptUsageFormat } from "@pikacode/provider-core/server/usage";
import { piUsageFormat } from "@pikacode/provider-pi/server/usage";
import { grokUsageFormat } from "@pikacode/provider-grok/server/usage";
import { museUsageFormat } from "@pikacode/provider-muse/server/usage";

import { claudeUsageFormat } from "../provider/Drivers/claudeUsage.ts";
import { codexUsageFormat } from "../provider/Drivers/codexUsage.ts";

export const TEST_FORMATS: Record<
  "claude" | "codex" | "grok" | "pi" | "muse",
  TranscriptUsageFormat<unknown>
> = {
  claude: claudeUsageFormat,
  codex: codexUsageFormat,
  grok: grokUsageFormat,
  pi: piUsageFormat,
  muse: museUsageFormat,
};

export const TEST_FORMAT_MAP = new Map<UsageProviderKind, TranscriptUsageFormat<unknown>>(
  Object.entries(TEST_FORMATS) as Array<[UsageProviderKind, TranscriptUsageFormat<unknown>]>,
);
