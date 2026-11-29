import * as Schema from "effect/Schema";
import { SettingsSecretValue } from "./settingsSecretValue.ts";
import { ProviderDriverKind } from "./providerInstance.ts";

export const NetworkMonitoredProviders = Schema.NullOr(
  Schema.Array(ProviderDriverKind).check(Schema.isMaxLength(64)),
);
export type NetworkMonitoredProviders = typeof NetworkMonitoredProviders.Type;

export const NetworkProxyMode = Schema.Literals(["system", "direct", "proxy"]);
export type NetworkProxyMode = typeof NetworkProxyMode.Type;

export function normalizeEgressIp(input: string): string | null {
  const address = input.trim();
  if (/^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/u.test(address)) {
    return address.split(".").every((part) => Number(part) <= 255) ? address : null;
  }
  if (!address.includes(":") || !/^[\da-f:.]+$/iu.test(address)) return null;
  try {
    return new URL(`http://[${address}]`).hostname.slice(1, -1);
  } catch {
    return null;
  }
}

const ProxyUrl = Schema.String.check(
  Schema.isMaxLength(2048),
  Schema.makeFilter((value) => {
    if (value === "") return true;
    try {
      const url = new URL(value);
      return (
        ["http:", "https:", "socks5:"].includes(url.protocol) &&
        url.hostname.length > 0 &&
        !url.username &&
        !url.password &&
        !url.search &&
        !url.hash
      );
    } catch {
      return false;
    }
  }),
);

export const NetworkProxySettings = Schema.Struct({
  mode: NetworkProxyMode,
  url: ProxyUrl,
  username: Schema.String.check(Schema.isMaxLength(1024)),
  password: SettingsSecretValue.pipe(Schema.annotateKey({ settingsSecret: true })),
  bypass: Schema.Array(Schema.String.check(Schema.isMaxLength(255))).check(Schema.isMaxLength(256)),
  expectedEgressIp: Schema.optionalKey(
    Schema.String.check(
      Schema.isMaxLength(45),
      Schema.makeFilter((value) => value === "" || normalizeEgressIp(value) !== null),
    ),
  ),
});
export type NetworkProxySettings = typeof NetworkProxySettings.Type;
export const DEFAULT_NETWORK_PROXY_SETTINGS: NetworkProxySettings = {
  mode: "system",
  url: "",
  username: "",
  password: "",
  bypass: ["localhost", "127.0.0.1", "::1"],
};

export const NetworkRequest = Schema.Struct({
  id: Schema.String,
  startedAt: Schema.String,
  source: Schema.String,
  target: Schema.String,
  method: Schema.optionalKey(Schema.String),
  path: Schema.optionalKey(Schema.String),
  route: Schema.Literals(["direct", "proxy", "unknown"]),
  routeReason: Schema.optionalKey(
    Schema.Literals(["environment-proxy", "custom-dispatcher", "invalid-url"]),
  ),
  status: Schema.Literals(["connecting", "connected", "completed", "failed", "blocked"]),
  durationMs: Schema.NullOr(Schema.Number),
  statusCode: Schema.NullOr(Schema.Number),
  tunnelBytes: Schema.optionalKey(Schema.Struct({ sent: Schema.Number, received: Schema.Number })),
});
export type NetworkRequest = typeof NetworkRequest.Type;

const NetworkEgress = Schema.Struct({
  ip: Schema.NullOr(Schema.String),
  expectedIp: Schema.NullOr(Schema.String),
  checkedAt: Schema.String,
});
export type NetworkEgress = typeof NetworkEgress.Type;

export const NetworkStatus = Schema.Struct({
  gatewayUrl: Schema.NullOr(Schema.String),
  revision: Schema.Number,
  requests: Schema.Array(NetworkRequest),
  providers: Schema.Literal("configured-unverified"),
  mode: NetworkProxyMode,
  egress: Schema.optionalKey(NetworkEgress),
  codexEgress: Schema.optionalKey(NetworkEgress),
  providerMonitoring: Schema.optionalKey(
    Schema.Struct({
      available: Schema.Array(Schema.Struct({ driver: ProviderDriverKind, label: Schema.String })),
      selected: NetworkMonitoredProviders,
      egress: Schema.Record(ProviderDriverKind, NetworkEgress),
    }),
  ),
});
export type NetworkStatus = typeof NetworkStatus.Type;

export const NetworkProxyTestResult = Schema.Struct({
  ok: Schema.Boolean,
  message: Schema.String,
  egress: Schema.optionalKey(NetworkEgress),
});
export type NetworkProxyTestResult = typeof NetworkProxyTestResult.Type;
