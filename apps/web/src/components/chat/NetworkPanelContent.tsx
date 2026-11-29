import type { NetworkRequest, NetworkStatus } from "@pikacode/contracts";
import { T, useGT } from "gt-react";
import { Circle, Network, Pause, Play, Trash2 } from "lucide-react";
import { Fragment, useState, type ReactNode } from "react";

import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Switch } from "~/components/ui/switch";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { cn } from "~/lib/utils";
import { formatBytes } from "~/lib/formatBytes";

function requestStatusLabel(status: NetworkRequest["status"], gt: ReturnType<typeof useGT>) {
  switch (status) {
    case "connecting":
      return gt("Connecting");
    case "connected":
      return gt("Connected");
    case "completed":
      return gt("Completed");
    case "failed":
      return gt("Failed");
    case "blocked":
      return gt("Blocked by egress IP check");
  }
}

function requestRouteLabel(request: NetworkRequest, gt: ReturnType<typeof useGT>) {
  switch (request.route) {
    case "direct":
      return gt("Direct");
    case "proxy":
      return gt("Proxy");
    case "unknown":
      switch (request.routeReason) {
        case "environment-proxy":
          return gt("Environment proxy rules");
        case "custom-dispatcher":
          return gt("External dispatcher");
        case "invalid-url":
          return gt("No HTTP destination");
        default:
          return gt("Route not recorded");
      }
  }
}

export function NetworkPanelContent({
  status,
  monitoringControl,
  environmentLabel,
  loading,
  error,
  paused,
  canClear,
  onTogglePaused,
  onClear,
}: {
  readonly status: NetworkStatus | null;
  readonly monitoringControl: ReactNode;
  readonly environmentLabel: string;
  readonly loading: boolean;
  readonly error: string | null;
  readonly paused: boolean;
  readonly canClear: boolean;
  readonly onTogglePaused: () => void;
  readonly onClear: () => void;
}) {
  const gt = useGT();
  const [sourceFilter, setSourceFilter] = useState("");
  const [failedOnly, setFailedOnly] = useState(false);
  const egress = status?.egress;
  const monitoring = status?.providerMonitoring;
  const labels = new Map<string, string>(
    monitoring?.available.map(({ driver, label }) => [driver, label]),
  );
  const selected = monitoring?.selected == null ? null : new Set<string>(monitoring.selected);
  const providerEgress = Object.entries(
    monitoring?.egress ?? (status?.codexEgress ? { codex: status.codexEgress } : {}),
  ).filter(([driver]) => selected === null || selected.has(driver));
  const visibleRequests = (status?.requests ?? []).filter(
    ({ source }) => selected === null || !labels.has(source) || selected.has(source),
  );
  const filter = sourceFilter.trim().toLowerCase();
  const requests = visibleRequests
    .filter(
      ({ source }) =>
        source.toLowerCase().includes(filter) || labels.get(source)?.toLowerCase().includes(filter),
    )
    .filter((request) => !failedOnly || request.status === "failed" || request.status === "blocked")
    .toSorted((left, right) => right.startedAt.localeCompare(left.startedAt))
    .slice(0, 100);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <Network aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <div className="flex min-w-0 flex-col">
            <span className="truncate text-sm font-medium">
              <T>Network</T>
            </span>
            <span className="truncate text-2xs text-muted-foreground">{environmentLabel}</span>
          </div>
          <span className="text-2xs text-muted-foreground">
            {status
              ? gt("{count} observed", { count: visibleRequests.length })
              : loading
                ? gt("Loading")
                : ""}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <Button size="xs" variant="ghost-muted" onClick={onTogglePaused}>
            {paused ? <Play aria-hidden /> : <Pause aria-hidden />}
            {paused ? <T>Resume capture</T> : <T>Pause capture</T>}
          </Button>
          <Button
            size="icon-xs"
            variant="ghost-muted"
            aria-label={gt("Clear network requests")}
            disabled={!canClear || status === null || visibleRequests.length === 0}
            onClick={onClear}
          >
            <Trash2 aria-hidden />
          </Button>
        </div>
      </div>
      <div className="grid gap-3 border-b border-border px-3 py-3">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 text-xs">
          <div className="min-w-0">
            <p className="font-medium">
              <T>Observed traffic</T>
            </p>
            <p className="text-muted-foreground">
              {status?.gatewayUrl
                ? gt("Gateway {url}", { url: status.gatewayUrl })
                : gt("Requests recorded by this environment.")}
            </p>
          </div>
          {status ? (
            <span className="shrink-0 rounded-sm bg-muted px-1.5 py-0.5 font-mono text-2xs text-muted-foreground">
              {status.mode === "system"
                ? gt("System proxy")
                : status.mode === "direct"
                  ? gt("Direct mode")
                  : gt("Proxy mode")}
            </span>
          ) : null}
        </div>
        {egress ? (
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-1 text-xs">
            <dt className="text-muted-foreground">
              <T>Server public egress IP</T>
            </dt>
            <dd className={egress.ip ? "break-all font-mono" : "text-muted-foreground"}>
              {egress.ip ?? gt("Could not verify")}
            </dd>
            {providerEgress.map(([driver, result]) => (
              <Fragment key={driver}>
                <dt className="text-muted-foreground">
                  {gt("{agent} public egress IP", { agent: labels.get(driver) ?? driver })}
                </dt>
                <dd className="break-all font-mono">{result.ip ?? gt("Could not verify")}</dd>
              </Fragment>
            ))}
            {egress.expectedIp ? (
              <>
                <dt className="text-muted-foreground">
                  <T>Required public egress IP</T>
                </dt>
                <dd
                  className={cn(
                    "break-all font-mono",
                    egress.expectedIp !== egress.ip && "text-destructive",
                  )}
                >
                  {egress.expectedIp}
                </dd>
              </>
            ) : null}
          </dl>
        ) : null}
        {monitoring?.selected?.length === 0 || providerEgress.length > 0 ? null : (
          <div className="flex items-start gap-2 text-xs text-muted-foreground">
            <Circle aria-hidden className="mt-0.5 size-2 fill-muted-foreground" />
            <span>
              <T>
                Provider traffic is configured but unverified. Provider routes have not been
                observed.
              </T>
            </span>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3">
          {monitoringControl}
          <Input
            size="sm"
            className="min-w-40 flex-1 sm:max-w-64"
            value={sourceFilter}
            onChange={(event) => setSourceFilter(event.target.value)}
            placeholder={gt("Filter by source")}
            aria-label={gt("Filter by source")}
          />
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <Switch checked={failedOnly} onCheckedChange={setFailedOnly} />
            <T>Failed only</T>
          </label>
        </div>
      </div>
      {error ? (
        <div role="alert" className="px-3 py-3 text-xs text-destructive">
          {error}
        </div>
      ) : loading && status === null ? (
        <div role="status" className="px-3 py-4 text-xs text-muted-foreground">
          <T>Loading network activity…</T>
        </div>
      ) : requests.length === 0 ? (
        <div className="px-3 py-6 text-center text-xs text-muted-foreground">
          {visibleRequests.length ? (
            <T>No requests match these filters.</T>
          ) : (
            <T>No observed network requests yet.</T>
          )}
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="hidden grid-cols-[minmax(0,0.8fr)_minmax(0,1.3fr)_minmax(0,11rem)] border-b border-border px-3 py-1.5 text-2xs font-medium text-muted-foreground sm:grid">
            <span>
              <T>Source</T>
            </span>
            <span>
              <T>Target</T>
            </span>
            <span className="flex justify-between gap-3">
              <span>
                <T>Route</T>
              </span>
              <span>
                <T>Status</T>
              </span>
            </span>
          </div>
          <ul className="divide-y divide-border">
            {requests.map((request) => (
              <li
                key={request.id}
                className="grid gap-2 px-3 py-2.5 text-xs sm:grid-cols-[minmax(0,0.8fr)_minmax(0,1.3fr)_minmax(0,11rem)] sm:items-center"
              >
                <div className="min-w-0">
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <p className="truncate font-medium">
                          <span className="mr-1 text-2xs font-normal text-muted-foreground sm:hidden">
                            <T>Source</T>
                          </span>
                          {labels.get(request.source) ?? request.source}
                        </p>
                      }
                    />
                    <TooltipPopup>{labels.get(request.source) ?? request.source}</TooltipPopup>
                  </Tooltip>
                  <p className="text-2xs text-muted-foreground">
                    {new Date(request.startedAt).toLocaleTimeString()}
                  </p>
                </div>
                <div className="min-w-0">
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <p className="min-w-0 truncate font-mono text-2xs text-muted-foreground">
                          <span className="mr-1 font-sans sm:hidden">
                            <T>Target</T>
                          </span>
                          {request.target}
                        </p>
                      }
                    />
                    <TooltipPopup className="max-w-sm break-all">
                      {request.method ? `${request.method} ` : ""}
                      {request.target}
                      {request.path ?? ""}
                      {request.method === "CONNECT" ? (
                        <div>
                          <T>HTTPS and WebSocket paths are encrypted inside the tunnel.</T>
                        </div>
                      ) : null}
                    </TooltipPopup>
                  </Tooltip>
                  {request.path ? (
                    <p className="truncate font-mono text-2xs text-muted-foreground">
                      {request.method} {request.path}
                    </p>
                  ) : request.method === "CONNECT" ? (
                    <p className="truncate text-2xs text-muted-foreground">
                      <T>CONNECT tunnel</T>
                    </p>
                  ) : null}
                  {request.tunnelBytes ? (
                    <p className="text-2xs text-muted-foreground">
                      {gt("{sent} sent · {received} received", {
                        sent: formatBytes(request.tunnelBytes.sent),
                        received: formatBytes(request.tunnelBytes.received),
                      })}
                    </p>
                  ) : null}
                </div>
                <div className="flex items-center gap-2 sm:justify-end">
                  <span className="mr-auto text-2xs text-muted-foreground sm:hidden">
                    <T>Route</T>
                  </span>
                  <span className="rounded-sm bg-muted px-1.5 py-0.5 text-2xs text-muted-foreground">
                    {requestRouteLabel(request, gt)}
                  </span>
                  <span className="text-2xs text-muted-foreground sm:hidden">
                    <T>Status</T>
                  </span>
                  <span
                    className={cn(
                      "text-end sm:max-w-32",
                      request.status === "failed" || request.status === "blocked"
                        ? "text-destructive"
                        : "text-muted-foreground",
                    )}
                  >
                    {requestStatusLabel(request.status, gt)}
                    {request.statusCode === null ? "" : ` · ${request.statusCode}`}
                    {request.durationMs === null
                      ? ""
                      : ` · ${gt("{duration} ms", { duration: Math.round(request.durationMs) })}`}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
