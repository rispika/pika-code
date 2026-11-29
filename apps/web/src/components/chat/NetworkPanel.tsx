import {
  AuthDiagnosticsReadScope,
  type EnvironmentId,
  type NetworkStatus,
  type NetworkMonitoredProviders,
} from "@pikacode/contracts";
import { useAtomValue } from "@effect/atom-react";
import { T, useGT } from "gt-react";
import { useState } from "react";

import { useEnvironment } from "~/state/environments";
import { useEnvironmentQuery } from "~/state/query";
import { useEnvironmentScope } from "~/state/session";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { NetworkPanelContent } from "./NetworkPanelContent";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "~/components/ui/popover";

function MonitoredAgents({
  monitoring,
  canSave,
  onSave,
}: {
  readonly monitoring: NonNullable<NetworkStatus["providerMonitoring"]>;
  readonly canSave: boolean;
  readonly onSave: (selected: NetworkMonitoredProviders) => Promise<boolean>;
}) {
  const { available, selected } = monitoring;
  const initial = selected ?? available.map(({ driver }) => driver);
  const [draft, setDraft] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const allSelected = available.every(({ driver }) => draft.includes(driver));
  const changed = available.some(
    ({ driver }) => draft.includes(driver) !== initial.includes(driver),
  );
  const save = async () => {
    setSaving(true);
    setFailed(false);
    const ok = await onSave(allSelected ? null : draft);
    setSaving(false);
    setFailed(!ok);
    if (ok) setOpen(false);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button size="xs" variant="secondary" />}>
        <T>Monitored agents</T>
      </PopoverTrigger>
      <PopoverPopup align="start">
        <div className="grid min-w-56 gap-3 px-3 py-1">
          <PopoverTitle>
            <T>Monitored agents</T>
          </PopoverTitle>
          <label className="flex items-center gap-2 border-b border-border pb-2 text-xs font-medium">
            <Checkbox
              checked={allSelected}
              indeterminate={!allSelected && draft.length > 0}
              disabled={!canSave || saving}
              onCheckedChange={(checked) =>
                setDraft(checked ? available.map(({ driver }) => driver) : [])
              }
            />
            <T>All agents</T>
          </label>
          <div className="grid max-h-64 gap-2 overflow-y-auto">
            {available.map(({ driver, label }) => (
              <label key={driver} className="flex items-center gap-2 text-xs">
                <Checkbox
                  checked={draft.includes(driver)}
                  disabled={!canSave || saving}
                  onCheckedChange={(checked) =>
                    setDraft((current) =>
                      checked ? [...current, driver] : current.filter((item) => item !== driver),
                    )
                  }
                />
                {label}
              </label>
            ))}
          </div>
          {canSave ? (
            <Button size="xs" onClick={() => void save()} disabled={!changed || saving}>
              {saving ? <T>Saving…</T> : <T>Apply</T>}
            </Button>
          ) : null}
          {failed ? (
            <p role="alert" className="text-xs text-destructive">
              <T>Could not save monitored agents.</T>
            </p>
          ) : null}
        </div>
      </PopoverPopup>
    </Popover>
  );
}

export function NetworkPanel({
  environmentId,
  visible,
}: {
  readonly environmentId: EnvironmentId;
  readonly visible: boolean;
}) {
  const gt = useGT();
  const environment = useEnvironment(environmentId);
  const [paused, setPaused] = useState(false);
  const [lastStatus, setLastStatus] = useState<NetworkStatus | null>(null);
  const canRead = useEnvironmentScope(environmentId, AuthDiagnosticsReadScope);
  const canClear = useAtomValue(
    serverEnvironment.clearNetworkRequests.permissionAtom(environmentId),
  );
  const canSaveMonitoring = useAtomValue(
    serverEnvironment.updateSettings.permissionAtom(environmentId),
  );
  const statusAtom = serverEnvironment.networkStatus({ environmentId, input: {} });
  const query = useEnvironmentQuery(visible && !paused && canRead ? statusAtom : null);
  const clearRequests = useAtomCommand(serverEnvironment.clearNetworkRequests, {
    label: "clear network requests",
  });
  const saveSettings = useAtomCommand(serverEnvironment.updateSettings, {
    label: "save monitored network agents",
  });

  const clear = async () => {
    const result = await clearRequests({ environmentId, input: {} });
    if (result._tag === "Success") {
      setLastStatus((current) => (current === null ? null : { ...current, requests: [] }));
      query.refresh();
    }
  };
  const saveMonitoring = async (selected: NetworkMonitoredProviders) => {
    const result = await saveSettings({
      environmentId,
      input: { patch: { networkMonitoredProviders: selected } },
    });
    if (result._tag !== "Success") return false;
    setLastStatus((current) =>
      current?.providerMonitoring
        ? {
            ...current,
            providerMonitoring: { ...current.providerMonitoring, selected },
          }
        : current,
    );
    query.refresh();
    return true;
  };
  const status = canRead ? (query.data ?? lastStatus) : null;
  const monitoring = status?.providerMonitoring;

  return (
    <NetworkPanelContent
      status={status}
      monitoringControl={
        monitoring ? (
          <MonitoredAgents
            key={JSON.stringify([environmentId, monitoring.selected])}
            monitoring={monitoring}
            canSave={canSaveMonitoring}
            onSave={saveMonitoring}
          />
        ) : null
      }
      environmentLabel={environment?.label ?? gt("Current environment")}
      loading={canRead && query.isPending}
      error={canRead ? query.error : gt("You do not have permission to view network diagnostics.")}
      paused={paused}
      canClear={canClear}
      onTogglePaused={() => {
        if (!paused) setLastStatus(status);
        setPaused(!paused);
      }}
      onClear={() => void clear()}
    />
  );
}
