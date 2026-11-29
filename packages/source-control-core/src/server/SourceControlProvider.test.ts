import { assert, it } from "@effect/vitest";

import {
  repositoryPathFromRemoteUrl,
  transportSafeSourceControlErrorValue,
} from "./SourceControlProvider.ts";

it("removes URL credentials, query parameters, and fragments from error transport values", () => {
  assert.strictEqual(
    transportSafeSourceControlErrorValue(
      "https://user:secret@example.test/org/repo/pull/42?token=secret#discussion",
    ),
    "https://example.test/org/repo/pull/42",
  );
});

it.each([
  ["git@github.com:PikaTools/pikacode.git", "PikaTools/pikacode"],
  ["git@github.com:/PikaTools/pikacode.git", "PikaTools/pikacode"],
  ["github.com:PikaTools/pikacode.git", "PikaTools/pikacode"],
  ["github.com:/PikaTools/pikacode.git", "PikaTools/pikacode"],
  ["gitlab.com:PikaTools/platform/pikacode", "PikaTools/platform/pikacode"],
  ["hg::user@host:Owner/Repo.git", null],
  ["https://github.com/PikaTools/pikacode.git", "PikaTools/pikacode"],
  ["https://github.com/PikaTools/pikacode.git?view=compact", "PikaTools/pikacode"],
  ["https://github.com/PikaTools/pikacode.git#section", "PikaTools/pikacode"],
  ["C:/repos/pikacode", null],
  ["file:///tmp/PikaTools/pikacode.git", null],
])("reads the repository path of %s", (remoteUrl, expected) => {
  assert.strictEqual(repositoryPathFromRemoteUrl(remoteUrl), expected);
});
