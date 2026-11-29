import {
  normalizeEgressIp,
  type EnvironmentId,
  type NetworkProxySettings as NetworkProxySettingsValue,
  type NetworkProxyTestResult,
} from "@pikacode/contracts";
import { T, useGT } from "gt-react";
import { useState, type FormEvent } from "react";

import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { useAtomValue } from "@effect/atom-react";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Textarea } from "~/components/ui/textarea";
import { SettingsRow, SettingsSection } from "./settingsLayout";
import { useSettingsScope } from "./SettingsScopeContext";

const EMPTY_BYPASS = ["localhost", "127.0.0.1", "::1"];

function NetworkProxyEditor({
  environmentId,
  saved,
}: {
  readonly environmentId: EnvironmentId;
  readonly saved: NetworkProxySettingsValue;
}) {
  const gt = useGT();
  const saveSettings = useAtomCommand(serverEnvironment.updateSettings, {
    label: "save network proxy settings",
  });
  const testSavedProxy = useAtomCommand(serverEnvironment.testNetworkProxy, {
    label: "test saved network proxy",
  });
  const canSave = useAtomValue(serverEnvironment.updateSettings.permissionAtom(environmentId));
  const [draft, setDraft] = useState<NetworkProxySettingsValue>(saved);
  const [passwordDraft, setPasswordDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [testFeedback, setTestFeedback] = useState<NetworkProxyTestResult | null>(null);
  const passwordValue = passwordDraft ?? "";
  const hasSavedPassword = saved.password !== "";

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const input = draft.expectedEgressIp?.trim() ?? "";
    const expectedEgressIp = input === "" ? "" : normalizeEgressIp(input);
    if (expectedEgressIp === null) {
      setFeedback(gt("Enter a valid IPv4 or IPv6 address."));
      return;
    }
    setSaving(true);
    setFeedback(null);
    setTestFeedback(null);
    const result = await saveSettings({
      environmentId,
      input: {
        patch: {
          networkProxy: {
            ...draft,
            expectedEgressIp,
            password: passwordDraft === null ? saved.password : passwordDraft,
          },
        },
      },
    });
    setSaving(false);
    setFeedback(
      result._tag === "Success"
        ? gt("Proxy settings saved.")
        : gt("Could not save proxy settings."),
    );
    if (result._tag === "Success") setPasswordDraft(null);
  };

  const runSavedProxyTest = async () => {
    setTesting(true);
    setTestFeedback(null);
    const result = await testSavedProxy({ environmentId, input: {} });
    setTesting(false);
    if (result._tag === "Success") {
      setTestFeedback(result.value);
    } else {
      setTestFeedback({ ok: false, message: gt("Could not test the saved proxy.") });
    }
  };

  return (
    <SettingsSection id="network-proxy" title={gt("Network proxy")}>
      <form className="grid gap-4 px-4 py-3" onSubmit={save}>
        <fieldset disabled={saving} className="contents">
          <div className="grid gap-1.5">
            <Label htmlFor="network-proxy-mode">
              <T>Proxy mode</T>
            </Label>
            <Select
              value={draft.mode}
              onValueChange={(mode) => {
                if (mode === "system" || mode === "direct" || mode === "proxy") {
                  setDraft((current) => ({ ...current, mode }));
                }
              }}
            >
              <SelectTrigger id="network-proxy-mode" size="sm" className="w-full sm:max-w-sm">
                <SelectValue>
                  {(mode: NetworkProxySettingsValue["mode"]) =>
                    mode === "system"
                      ? gt("Use system proxy settings")
                      : mode === "direct"
                        ? gt("Connect directly")
                        : gt("Use a proxy")
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectPopup>
                <SelectItem value="system">
                  <T>Use system proxy settings</T>
                </SelectItem>
                <SelectItem value="direct">
                  <T>Connect directly</T>
                </SelectItem>
                <SelectItem value="proxy">
                  <T>Use a proxy</T>
                </SelectItem>
              </SelectPopup>
            </Select>
          </div>
          <label className="grid gap-1.5">
            <span className="text-xs font-medium">
              <T>Required public egress IP</T>
            </span>
            <Input
              size="sm"
              className="w-full sm:max-w-sm"
              placeholder="203.0.113.10"
              autoComplete="off"
              spellCheck={false}
              value={draft.expectedEgressIp ?? ""}
              onChange={(event) =>
                setDraft((current) => ({ ...current, expectedEgressIp: event.target.value }))
              }
            />
            <span className="text-2xs text-muted-foreground">
              <T>
                Leave blank to allow any IP. When set, requests that fail the egress check are
                blocked.
              </T>
            </span>
          </label>
          {draft.mode === "proxy" ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1.5 sm:col-span-2">
                <span className="text-xs font-medium">
                  <T>Proxy URL</T>
                </span>
                <Input
                  size="sm"
                  type="url"
                  autoComplete="url"
                  placeholder="http://proxy.example:8080"
                  value={draft.url}
                  onChange={(event) =>
                    setDraft((current) => ({ ...current, url: event.target.value }))
                  }
                />
                <span className="text-2xs text-muted-foreground">
                  <T>
                    HTTP, HTTPS, and SOCKS5 URLs are supported. Leave credentials out of the URL.
                  </T>
                </span>
              </label>
              <label className="grid gap-1.5">
                <span className="text-xs font-medium">
                  <T>Username</T>
                </span>
                <Input
                  size="sm"
                  autoComplete="username"
                  value={draft.username}
                  onChange={(event) =>
                    setDraft((current) => ({ ...current, username: event.target.value }))
                  }
                />
              </label>
              <label className="grid gap-1.5">
                <span className="text-xs font-medium">
                  <T>Password</T>
                </span>
                <Input
                  size="sm"
                  type="password"
                  autoComplete="new-password"
                  value={passwordValue}
                  placeholder={
                    passwordDraft === null && hasSavedPassword ? gt("Saved password") : ""
                  }
                  onChange={(event) => setPasswordDraft(event.target.value)}
                />
                <span className="text-2xs text-muted-foreground">
                  <T>Leave blank to keep the saved password.</T>
                </span>
                {hasSavedPassword ? (
                  <Button
                    size="xs"
                    type="button"
                    variant="ghost-muted"
                    className="justify-self-start"
                    disabled={saving}
                    onClick={() => setPasswordDraft("")}
                  >
                    <T>Clear saved password</T>
                  </Button>
                ) : null}
              </label>
              <label className="grid gap-1.5 sm:col-span-2">
                <span className="text-xs font-medium">
                  <T>Bypass proxy for</T>
                </span>
                <Textarea
                  className="min-h-20 resize-y"
                  value={draft.bypass.join("\n")}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      bypass: event.target.value
                        .split(/\r?\n|,/)
                        .map((host) => host.trim())
                        .filter(Boolean),
                    }))
                  }
                  aria-label={gt("Bypass proxy for")}
                />
                <span className="text-2xs text-muted-foreground">
                  <T>Enter hostnames or IP addresses, one per line.</T>
                </span>
              </label>
            </div>
          ) : null}
        </fieldset>
        <div className="flex flex-wrap items-center gap-3">
          <Button size="sm" type="submit" disabled={!canSave || saving || testing}>
            {saving ? <T>Saving…</T> : <T>Save proxy settings</T>}
          </Button>
          <Button
            size="sm"
            type="button"
            variant="secondary"
            disabled={!canSave || saving || testing}
            onClick={() => void runSavedProxyTest()}
          >
            {testing ? <T>Testing…</T> : <T>Test saved proxy</T>}
          </Button>
          {feedback ? (
            <span role="status" className="text-xs text-muted-foreground">
              {feedback}
            </span>
          ) : null}
          {testFeedback ? (
            <span
              role="status"
              className={testFeedback.ok ? "text-xs text-success" : "text-xs text-destructive"}
            >
              {testFeedback.message}
              {testFeedback.egress?.ip ? ` ${testFeedback.egress.ip}` : null}
            </span>
          ) : null}
        </div>
      </form>
    </SettingsSection>
  );
}

export function NetworkProxySettings() {
  const gt = useGT();
  const { target } = useSettingsScope();
  if (!target) {
    return (
      <SettingsSection id="network-proxy" title={gt("Network proxy")}>
        <SettingsRow
          title={<T>No server environment selected</T>}
          description={<T>Select an environment to configure its network proxy.</T>}
        />
      </SettingsSection>
    );
  }
  return (
    <NetworkProxyEditor
      key={target.environmentId}
      environmentId={target.environmentId}
      saved={
        target.settings.networkProxy ?? {
          mode: "system",
          url: "",
          username: "",
          password: "",
          bypass: EMPTY_BYPASS,
        }
      }
    />
  );
}
