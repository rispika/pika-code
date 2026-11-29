import {
  PIKA_PROJECT_FILE_NAME,
  type EnvironmentId,
  type PikaProjectFile,
  type PikaProjectFileScript,
} from "@pikacode/contracts";
import { parsePikaProjectFile } from "@pikacode/shared/pikaProjectFile";

import { useProjectFileQuery } from "~/components/files/projectFilesQueryState";

const NO_SCRIPTS: ReadonlyArray<PikaProjectFileScript> = [];

export interface PikaProjectFileState {
  status: "loading" | "missing" | "invalid" | "valid";
  file: PikaProjectFile | null;
  scripts: ReadonlyArray<PikaProjectFileScript>;
  refresh: () => void;
}

export function usePikaProjectFileState(
  environmentId: EnvironmentId,
  cwd: string | null,
): PikaProjectFileState {
  const query = useProjectFileQuery(environmentId, cwd ?? "", PIKA_PROJECT_FILE_NAME, cwd !== null);
  const contents = query.data && !query.data.truncated ? query.data.contents : null;
  const isPending = query.isPending;
  const refresh = query.refresh;
  if (contents === null) {
    return {
      status: isPending ? "loading" : "missing",
      file: null,
      scripts: NO_SCRIPTS,
      refresh,
    } as const;
  }
  const file = parsePikaProjectFile(contents);
  if (file === null) {
    return { status: "invalid", file: null, scripts: NO_SCRIPTS, refresh } as const;
  }
  return { status: "valid", file, scripts: file.scripts ?? NO_SCRIPTS, refresh } as const;
}
