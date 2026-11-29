import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import { PIKA_PROJECT_FILE_NAME, type PikaProjectFile } from "@pikacode/contracts";
import { PikaProjectFileFromJson } from "@pikacode/shared/pikaProjectFile";

const decodePikaProjectFileJson = Schema.decodeEffect(PikaProjectFileFromJson);

export class PikaProjectFileLoadError extends Schema.TaggedError<PikaProjectFileLoadError>()(
  "PikaProjectFileLoadError",
  {
    operation: Schema.Literals(["read", "decode"]),
    workspaceRoot: Schema.String,
    filePath: Schema.String,
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return `Failed to ${this.operation} ${PIKA_PROJECT_FILE_NAME} at ${this.filePath}.`;
  }
}

export class PikaProjectFileLoader extends Context.Service<
  PikaProjectFileLoader,
  {
    /** Never fails; missing/unreadable/invalid files return none, with warnings for invalid files. */
    readonly load: (workspaceRoot: string) => Effect.Effect<Option.Option<PikaProjectFile>>;
  }
>()("pika/project/PikaProjectFileLoader") {}

const logPikaProjectFileLoadError = (error: PikaProjectFileLoadError) =>
  Effect.logWarning(error).pipe(
    Effect.annotateLogs({
      operation: error.operation,
      workspaceRoot: error.workspaceRoot,
      filePath: error.filePath,
      errorTag: error._tag,
    }),
  );

/** @public */
export const make = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  const load: PikaProjectFileLoader["Service"]["load"] = Effect.fn("PikaProjectFileLoader.load")(
    function* (workspaceRoot) {
      const filePath = path.join(workspaceRoot, PIKA_PROJECT_FILE_NAME);
      const raw = yield* fileSystem.readFileString(filePath).pipe(
        Effect.asSome,
        Effect.catchTags({
          PlatformError: (error) =>
            error.reason._tag === "NotFound"
              ? Effect.succeed(Option.none<string>())
              : logPikaProjectFileLoadError(
                  new PikaProjectFileLoadError({
                    operation: "read",
                    workspaceRoot,
                    filePath,
                    cause: error,
                  }),
                ).pipe(Effect.as(Option.none<string>())),
        }),
      );
      if (Option.isNone(raw)) {
        return Option.none<PikaProjectFile>();
      }
      return yield* decodePikaProjectFileJson(raw.value).pipe(
        Effect.asSome,
        Effect.catchTags({
          SchemaError: (error) =>
            logPikaProjectFileLoadError(
              new PikaProjectFileLoadError({
                operation: "decode",
                workspaceRoot,
                filePath,
                cause: error,
              }),
            ).pipe(Effect.as(Option.none<PikaProjectFile>())),
        }),
      );
    },
  );

  return PikaProjectFileLoader.of({ load });
});

export const layer = Layer.effect(PikaProjectFileLoader, make);
