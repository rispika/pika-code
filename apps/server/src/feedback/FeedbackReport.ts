import { AgentFeedbackKind, AgentFeedbackTrace } from "@pikacode/contracts";
import { resolvePikaMcpToolId } from "@pikacode/shared/pikaMcpToolPresentation";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Struct from "effect/Struct";

// Code points, as the scrubber caps them, so a valid input stays a valid report after redaction.
const FeedbackText = Schema.String.check(Schema.isMaxCodePoints(300));

/** Turns the outline of a requested report covers at least. */
export const FEEDBACK_TRACE_TURNS = 5;

const reportFields = {
  kind: AgentFeedbackKind,
  subject: Schema.String.annotate({ description: "Pika tool name, `pika` command, or `general`." }),
  expected: FeedbackText,
  actual: FeedbackText,
  workaround: FeedbackText.annotate({ description: "What you did instead, or empty." }),
  // Annotate before the default: an annotation after it never reaches the JSON schema.
  userRequested: Schema.Boolean.annotate({ description: "The user asked for this report." }).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(false)),
  ),
};

export const FeedbackInput = Schema.Struct({
  ...reportFields,
  turns: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))
    .annotate({
      description: "How many recent turns, counting this one, the problem spans.",
    })
    .pipe(Schema.withDecodingDefaultKey(Effect.succeed(1))),
});

export const FeedbackTrace = AgentFeedbackTrace;
export type FeedbackTrace = AgentFeedbackTrace;

const storedFields = {
  id: Schema.String,
  threadId: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
  source: Schema.Literals(["mcp", "cli"]),
  sent: Schema.Boolean,
};

export const FeedbackReport = Schema.Struct({
  ...reportFields,
  ...storedFields,
  trace: Schema.NullOr(FeedbackTrace),
});

/** What `pika_feedback` answers: the report, with only the size of what its trace attached. */
export const FeedbackSubmitResult = Schema.Struct({
  ...reportFields,
  ...storedFields,
  trace: Schema.NullOr(FeedbackTrace.mapFields(Struct.omit(["entries"]))),
});

export const FEEDBACK_AWAITING_APPROVAL_NOTE =
  "The user sees this report in a card and chooses there whether to send it and whether to include the conversation. Nothing is sent until they do, and you will not learn their choice. Do not wait for it or send it another way. Call again only if the user asks to change it; that shows a new card.";

/** What `pika_feedback` answers for a requested report: shown to the user, not yet sent. */
export const FeedbackAwaitingApproval = Schema.Struct({
  status: Schema.Literal("awaiting_approval"),
  note: Schema.String,
});
export type FeedbackAwaitingApproval = typeof FeedbackAwaitingApproval.Type;

export const FEEDBACK_OFF_MESSAGE =
  "Agent feedback is off. Turn it on in Pika Code under Settings > Labs, then try again.";

export class FeedbackOffError extends Schema.TaggedError<FeedbackOffError>()(
  "FeedbackOffError",
  {},
) {
  override get message() {
    return FEEDBACK_OFF_MESSAGE;
  }
}

export type FeedbackSource = "mcp" | "cli";

// Requested reports count when their card is shown, unprompted ones when stored.
export const MAX_REPORTS_PER_TURN = 3;
// Reports from no turn, such as `pika feedback`, have no turn to count in.
export const MAX_REPORTS_OUTSIDE_TURNS_PER_HOUR = 10;

export class FeedbackLimitError extends Schema.TaggedError<FeedbackLimitError>()(
  "FeedbackLimitError",
  { scope: Schema.Literals(["turn", "hour", "cards"]) },
) {
  override get message() {
    switch (this.scope) {
      case "turn":
        return `This turn already sent ${MAX_REPORTS_PER_TURN} agent feedback reports; nothing was sent.`;
      case "cards":
        return `This turn already showed the user ${MAX_REPORTS_PER_TURN} agent feedback reports to approve; nothing was shown.`;
      case "hour":
        return `This machine already sent ${MAX_REPORTS_OUTSIDE_TURNS_PER_HOUR} agent feedback reports outside a turn in the last hour; nothing was sent.`;
    }
  }
}

export class FeedbackNotRequestedError extends Schema.TaggedError<FeedbackNotRequestedError>()(
  "FeedbackNotRequestedError",
  { source: Schema.Literals(["mcp", "cli"]) },
) {
  override get message() {
    return this.source === "cli"
      ? "Agent feedback is set to When I ask: ask your agent in a thread to send it, so you can approve what is sent."
      : "Agent feedback is set to When I ask: send a report only when the user asks for one.";
  }
}

export class FeedbackStorageError extends Schema.TaggedError<FeedbackStorageError>()(
  "FeedbackStorageError",
  { cause: Schema.Defect() },
) {
  override get message() {
    return "Could not save agent feedback.";
  }
}

/** The MCP client label `pika feedback` signs in with, so its reports count as `cli`. */
export const FEEDBACK_CLI_CLIENT_LABEL = "pika feedback cli";

/** Listed `pika` command paths a report may name. A CLI test keeps this in step with binCli. */
export const PIKA_CLI_COMMANDS: ReadonlyArray<string> = [
  "pika",
  "pika help",
  "pika serve",
  "pika app",
  "pika pair",
  "pika auth",
  "pika auth connect-device",
  "pika auth connect-device approve",
  "pika auth connect-device list",
  "pika auth connect-device revoke",
  "pika auth pairing",
  "pika auth pairing create",
  "pika auth pairing list",
  "pika auth pairing revoke",
  "pika auth session",
  "pika auth session issue",
  "pika auth session list",
  "pika auth session revoke",
  "pika environment",
  "pika environment link",
  "pika environment list",
  "pika environment unlink",
  "pika browser",
  "pika browser setup",
  "pika project",
  "pika project add",
  "pika project remove",
  "pika project rename",
  "pika thread",
  "pika thread list",
  "pika thread start",
  "pika thread send",
  "pika thread show",
  "pika feedback",
  "pika feedback list",
  "pika workflow",
  "pika workflow start",
  "pika workflow list",
  "pika workflow show",
  "pika workflow resume",
  "pika workflow cancel",
  "pika workflow signal",
  "pika workflow withdraw",
  "pika workflow questions",
  "pika workflow hooks",
  "pika workflow store",
  "pika workflow store list",
  "pika workflow store set",
  "pika workflow store delete",
  "pika up",
  "pika status",
  "pika service",
  "pika service install",
  "pika service restart",
  "pika service uninstall",
  "pika service status",
  "pika service protect",
  "pika update",
  "pika install",
  "pika uninstall",
  "pika theme",
  "pika theme set",
  "pika theme clear",
  "pika theme show",
  "pika trace",
  "pika trace summary",
  "pika doctor",
  "pika policy",
  "pika policy show",
  "pika policy check",
  "pika policy templates",
  "pika policy settings",
  "pika triage",
  "pika connect",
  "pika connect link",
  "pika connect login",
  "pika connect logout",
  "pika connect publish",
  "pika connect status",
  "pika connect unlink",
];

export type FeedbackInput = typeof FeedbackInput.Type;
export type FeedbackReport = typeof FeedbackReport.Type;

export const FEEDBACK_SUBJECT_MESSAGE =
  "Set subject to the exact Pika tool name, the pika command, or `general`.";

// The shared resolver knows the presented tools; the prefix covers the rest, such as these.
// Codex also registers `pika-code-direct` for Pika tools it keeps out of Code Mode.
const PIKA_PREFIX = /^(?:mcp__pika[-_]?code(?:[-_]direct)?__|pika[-_]?code(?:[-_]direct)?[.:/])/iu;

/** The bare name of a registered Pika tool however a provider prefixed it, else undefined. */
export const resolvePikaToolName = (name: string, toolNames: ReadonlyArray<string>) => {
  const tool = resolvePikaMcpToolId(name) ?? name.replace(PIKA_PREFIX, "");
  if (toolNames.includes(tool)) return tool;
  // OpenCode 2 prefixes tools with `pika-code-<thread>_`, underscores and all: the longest name wins.
  if (!/^pika-code-/iu.test(name)) return undefined;
  return toolNames
    .filter((candidate) => name.endsWith(`_${candidate}`))
    .toSorted((a, b) => b.length - a.length)[0];
};

/** The stored subject, or undefined when the value names no Pika tool, `pika` command, or `general`. */
export const resolveFeedbackSubject = (value: string, toolNames: ReadonlyArray<string>) => {
  const subject = value.trim();
  if (subject === "general" || PIKA_CLI_COMMANDS.includes(subject)) return subject;
  return resolvePikaToolName(subject, toolNames);
};
