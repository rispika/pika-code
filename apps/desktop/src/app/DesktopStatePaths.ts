import * as Option from "effect/Option";

export type JoinPath = (first: string, ...segments: string[]) => string;

function normalizeConfiguredBaseDir(pikaHome: Option.Option<string>): Option.Option<string> {
  if (Option.isNone(pikaHome)) {
    return Option.none();
  }
  const trimmed = pikaHome.value.trim();
  return trimmed.length > 0 ? Option.some(trimmed) : Option.none();
}

export function resolveDesktopBaseDir(input: {
  readonly homeDirectory: string;
  readonly joinPath: JoinPath;
  readonly pikaHome: Option.Option<string>;
}): string {
  return Option.getOrElse(normalizeConfiguredBaseDir(input.pikaHome), () =>
    input.joinPath(input.homeDirectory, ".pikacode"),
  );
}

export function resolveDesktopStateDir(input: {
  readonly baseDir: string;
  readonly isDevelopment: boolean;
  readonly joinPath: JoinPath;
  readonly pikaHome: Option.Option<string>;
}): string {
  const useDevSubdir =
    input.isDevelopment && Option.isNone(normalizeConfiguredBaseDir(input.pikaHome));
  return input.joinPath(input.baseDir, useDevSubdir ? "dev" : "userdata");
}
