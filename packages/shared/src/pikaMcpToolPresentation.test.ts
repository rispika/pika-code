import { describe, expect, it } from "vite-plus/test";

import {
  PIKA_MCP_TOOL_NAMES,
  resolvePikaMcpSummaryAction,
  resolvePikaMcpToolDefinition,
  resolvePikaMcpToolPresentation,
} from "./pikaMcpToolPresentation.ts";

describe("resolvePikaMcpToolPresentation", () => {
  it("recognizes every Pika tool across provider prefixes and completion suffixes", () => {
    for (const tool of PIKA_MCP_TOOL_NAMES) {
      const presentation = resolvePikaMcpToolPresentation(tool);
      for (const prefix of [
        "mcp__pika-code__",
        "mcp__pika_code__",
        "mcp__pikacode__",
        "Pika-code.",
        "pikacode.",
        "pika-code-direct.",
        "mcp__pika_code_direct__",
        "pika_code/",
        "pikacode:",
        "mcp_pika-code_",
        "Pika Code ",
        "pika-code · ",
      ]) {
        expect(resolvePikaMcpToolPresentation(`${prefix}${tool} completed`), tool).toEqual(
          presentation,
        );
      }
      expect(resolvePikaMcpToolPresentation(`mcp__another-server__${tool}`), tool).toBeNull();
    }
  });

  it("matches OpenCode 2's per-thread server names, whose thread ids hold underscores", () => {
    expect(
      resolvePikaMcpToolPresentation("pika-code-thread_opencode2-adapter_delegate_task")
        ?.displayName,
    ).toBe("Delegate a child task");
    expect(
      resolvePikaMcpToolPresentation("pika-code-thread_opencode2-adapter_not_a_tool"),
    ).toBeNull();
  });
});

describe("resolvePikaMcpToolDefinition", () => {
  it("labels an action tool call as the action it ran", () => {
    expect(
      resolvePikaMcpToolDefinition("mcp__pika-code__preview_act", { action: "type" })?.labels,
    ).toEqual(resolvePikaMcpToolDefinition("preview_type")?.labels);
    expect(
      resolvePikaMcpToolDefinition("pika_thread_transfer", { action: "fork" })?.displayName,
    ).toBe(resolvePikaMcpToolDefinition("pika_thread_fork")?.displayName);
    expect(resolvePikaMcpToolDefinition("preview_act", { action: "unknown" })?.labels[2]).toBe(
      "Used",
    );
  });
});

describe("resolvePikaMcpSummaryAction", () => {
  it("summarizes an action tool by the action each call ran", () => {
    expect(resolvePikaMcpSummaryAction("mcp__pika-code__pika_queue", { action: "list" })).toBe(
      "queue-list",
    );
    expect(resolvePikaMcpSummaryAction("pika_queue", { action: "edit" })).toBe("queue-edit");
    expect(resolvePikaMcpSummaryAction("pika_thread_transfer", { action: "status" })).toBe(
      "thread-transfers",
    );
    expect(resolvePikaMcpSummaryAction("pika_thread_configure", {})).toBe("thread-configuration");
    expect(resolvePikaMcpSummaryAction("schedule_task", { scheduledTaskId: "task-1" })).toBe(
      "schedule-update",
    );
    expect(resolvePikaMcpSummaryAction("delegate_task", { task: "x" })).toBe("delegate");
  });
});
