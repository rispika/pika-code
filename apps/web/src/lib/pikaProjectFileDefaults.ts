import {
  PIKA_PROJECT_FILE_NAME,
  type EnvironmentId,
  type ProjectReadFileResult,
  type PikaProjectFile,
} from "@pikacode/contracts";
import { parsePikaProjectFile } from "@pikacode/shared/pikaProjectFile";
import { executeAtomQuery } from "@pikacode/client-runtime/state/runtime";
import { AsyncResult } from "effect/reactivity";

import {
  getProjectFileQueryAtom,
  resolveProjectFileQueryData,
} from "~/components/files/projectFilesQueryState";
import { appAtomRegistry } from "~/rpc/atomRegistry";

function toPikaProjectFile(
  environmentId: EnvironmentId,
  workspaceRoot: string,
  result: ProjectReadFileResult | null,
): PikaProjectFile | null {
  const data = resolveProjectFileQueryData(
    environmentId,
    workspaceRoot,
    PIKA_PROJECT_FILE_NAME,
    result,
  );
  if (data === null || data.exists === false || data.truncated) return null;
  return parsePikaProjectFile(data.contents);
}

export async function readPikaProjectFile(
  environmentId: EnvironmentId,
  workspaceRoot: string,
  signal?: AbortSignal,
): Promise<PikaProjectFile | null> {
  const result = await executeAtomQuery(
    appAtomRegistry,
    getProjectFileQueryAtom(environmentId, workspaceRoot, PIKA_PROJECT_FILE_NAME),
    { reportDefect: false, reportFailure: false, signal },
  );
  return toPikaProjectFile(
    environmentId,
    workspaceRoot,
    result._tag === "Success" ? result.value : null,
  );
}

/** The project's pika.json from an earlier read, or `undefined` when none has loaded yet. */
export function peekPikaProjectFile(
  environmentId: EnvironmentId,
  workspaceRoot: string,
): PikaProjectFile | null | undefined {
  const result = appAtomRegistry.get(
    getProjectFileQueryAtom(environmentId, workspaceRoot, PIKA_PROJECT_FILE_NAME),
  );
  return AsyncResult.isSuccess(result)
    ? toPikaProjectFile(environmentId, workspaceRoot, result.value)
    : undefined;
}
