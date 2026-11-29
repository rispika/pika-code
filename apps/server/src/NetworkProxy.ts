import {
  NetworkProxySettings,
  ServerSettingsError,
  normalizeEgressIp,
  type NetworkEgress,
  type NetworkProxyTestResult,
  type NetworkRequest,
  type ProviderDriverKind,
  type NetworkMonitoredProviders,
  type NetworkStatus,
} from "@pikacode/contracts";
import * as HostProcess from "@pikacode/shared/HostProcess";
import * as Context from "effect/Context";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import type * as Scope from "effect/Scope";
// @effect-diagnostics nodeBuiltinImport:off -- The local gateway speaks HTTP CONNECT and SOCKS5 over sockets.
import * as Undici from "undici";
import * as NodeHttp from "node:http";
import * as NodeHttps from "node:https";
import * as NodeTls from "node:tls";
import * as NodeNet from "node:net";
// @effect-diagnostics nodeBuiltinImport:off -- The local gateway uses Node's crypto random source.
import * as NodeCrypto from "node:crypto";
import * as ServerSettings from "./serverSettings.ts";
import { SECRET_REDACTED } from "./settingsSecrets.ts";
import { BUILT_IN_DRIVERS } from "./provider/builtInDrivers.ts";
import { readSystemProxy, systemProxyResolver } from "./systemProxy.ts";

const availableDrivers = BUILT_IN_DRIVERS.map(({ driverKind, metadata }) => ({
  driver: driverKind,
  label: driverKind === "claudeAgent" ? "Claude Code" : metadata.displayName,
}));
const isMonitored = (driver: ProviderDriverKind, selected: NetworkMonitoredProviders) =>
  selected === null || selected.includes(driver);

const MAX_REQUESTS = 300;
const EGRESS_PROBE = new URL("https://api64.ipify.org/");
const EGRESS_PROBE_TIMEOUT_MS = 5_000;
const EGRESS_DISPLAY_TTL_MS = 60_000;
type NetworkRoute = NetworkRequest["route"];
type GatewayServer = NodeHttp.Server<
  typeof NodeHttp.IncomingMessage,
  typeof NodeHttp.ServerResponse
>;
type GatewaySocket = NodeNet.Socket;
type RequestInput = Request | string | URL;
type RequestTarget = Pick<NetworkRequest, "target" | "method" | "path">;
type TunnelSample = () => NonNullable<NetworkRequest["tunnelBytes"]>;
type RequestRouting = Pick<NetworkRequest, "route" | "routeReason">;

export class NetworkProxyRequestError extends Schema.TaggedError<NetworkProxyRequestError>()(
  "NetworkProxyRequestError",
  { cause: Schema.Defect() },
) {
  override get message(): string {
    return isEgressBlocked(this.cause)
      ? this.cause.message
      : "The network request could not use the configured proxy.";
  }
}

class NetworkEgressBlocked extends Schema.TaggedError<
  NetworkEgressBlocked,
  { readonly brand: unique symbol }
>()("NetworkEgressBlocked", {}) {
  override get message(): string {
    return "Request blocked because the public egress IP did not match the configured IP or could not be verified.";
  }
}

const isEgressBlocked = Schema.is(NetworkEgressBlocked);

const loopbackHost = (host: string): boolean => {
  const normalized = host.toLowerCase().replace(/^\[|\]$/gu, "");
  return (
    normalized === "localhost" ||
    normalized === "::1" ||
    (NodeNet.isIPv4(normalized) && normalized.startsWith("127."))
  );
};

const bypassesHost = (host: string, bypass: ReadonlyArray<string>): boolean =>
  loopbackHost(host) ||
  bypass.some((entry) => {
    const pattern = entry.trim().toLowerCase();
    return (
      pattern === host.toLowerCase() ||
      (pattern.startsWith("*.") && host.toLowerCase().endsWith(pattern.slice(1)))
    );
  });

const targetOf = (input: RequestInput): URL | null => {
  try {
    const parsed = new URL(input instanceof Request ? input.url : String(input));
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed : null;
  } catch {
    return null;
  }
};

const sensitivePathSegment =
  /^(?:api[-_]?key|auth|authorization|access[-_]?token|credentials?|key|password|secret|token|webhooks?)$/iu;
const diagnosticPath = (path: string) =>
  path
    .split("/")
    .map((segment, index, segments) => {
      if (sensitivePathSegment.test(segments[index - 1] ?? "")) return segment ? "…" : "";
      if (/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/iu.test(segment)) return "…";
      if (segment.length > 48) return "…";
      return segment;
    })
    .join("/")
    .slice(0, 512);

const httpTarget = (url: URL, method: string): RequestTarget => ({
  target: `${url.hostname}:${url.port || (url.protocol === "https:" ? "443" : "80")}`,
  method: method.slice(0, 32),
  path: diagnosticPath(url.pathname),
});

const dispatcherRouting = (dispatcher: object): RequestRouting => {
  // Node's bundled Undici dispatchers and the npm copy have distinct prototypes.
  switch (dispatcher.constructor.name) {
    case "Agent":
      return { route: "direct" };
    case "ProxyAgent":
    case "Socks5ProxyAgent":
      return { route: "proxy" };
    case "EnvHttpProxyAgent":
      return { route: "unknown", routeReason: "environment-proxy" };
    default:
      return { route: "unknown", routeReason: "custom-dispatcher" };
  }
};

const routeFor = (settings: NetworkProxySettings, host: string): NetworkRoute => {
  if (settings.mode === "system") return "unknown";
  if (settings.mode === "direct" || bypassesHost(host, settings.bypass)) return "direct";
  return "proxy";
};

const expectedEgressIp = (settings: NetworkProxySettings) =>
  normalizeEgressIp(settings.expectedEgressIp ?? "");

const observeEgressIp = async (dispatcher: Undici.Dispatcher): Promise<string | null> => {
  try {
    const response = await Undici.fetch(EGRESS_PROBE, {
      dispatcher,
      redirect: "error",
      signal: AbortSignal.timeout(EGRESS_PROBE_TIMEOUT_MS),
    });
    const reader = response.body?.getReader();
    if (!reader) return null;
    try {
      if (!response.ok) return null;
      let text = "";
      const decoder = new TextDecoder();
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) return normalizeEgressIp(text + decoder.decode());
        text += decoder.decode(chunk.value, { stream: true });
        if (text.length > 64) return null;
      }
    } finally {
      await reader.cancel().catch(() => undefined);
    }
  } catch {
    return null;
  }
};

const proxyAuthorization = (settings: NetworkProxySettings): string | undefined => {
  if (settings.username === "") return undefined;
  const password =
    typeof settings.password === "string" && settings.password !== SECRET_REDACTED
      ? settings.password
      : "";
  return `Basic ${Buffer.from(`${settings.username}:${password}`, "utf8").toString("base64")}`;
};

const probeDispatcher = (settings: NetworkProxySettings, route: NetworkRoute) => {
  if (route !== "proxy") return new Undici.Agent();
  if (settings.url.startsWith("socks5:")) {
    return new Undici.Socks5ProxyAgent(settings.url, {
      username: settings.username,
      password: typeof settings.password === "string" ? settings.password : "",
    });
  }
  const token = proxyAuthorization(settings);
  return new Undici.ProxyAgent({ uri: settings.url, ...(token ? { token } : {}) });
};

const closeGateway = (server: GatewayServer): Promise<void> =>
  new Promise((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });

const connectTcp = (host: string, port: number): Promise<GatewaySocket> =>
  new Promise((resolve, reject) => {
    const socket = NodeNet.connect(port, host);
    socket.once("connect", () => resolve(socket));
    socket.once("error", reject);
  });

const readSocketBytes = (socket: GatewaySocket, count: number): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    let received = Buffer.alloc(0);
    const onData = (chunk: Buffer) => {
      received = Buffer.concat([received, chunk]);
      if (received.length < count) return;
      socket.off("data", onData);
      const result = received.subarray(0, count);
      const remainder = received.subarray(count);
      if (remainder.length > 0) socket.unshift(remainder);
      resolve(result);
    };
    socket.on("data", onData);
    socket.once("error", reject);
  });

const connectSocks5 = async (
  proxy: URL,
  username: string,
  password: string,
  targetHost: string,
  targetPort: number,
): Promise<GatewaySocket> => {
  const socket = await connectTcp(proxy.hostname, Number(proxy.port) || 1080);
  const authenticated = username !== "";
  socket.write(Buffer.from(authenticated ? [5, 2, 0, 2] : [5, 1, 0]));
  const greeting = await readSocketBytes(socket, 2);
  if (greeting[0] !== 5 || greeting[1] === 255) {
    socket.destroy();
    throw new Error("SOCKS5 proxy rejected authentication.");
  }
  if (greeting[1] === 2 && authenticated) {
    const user = Buffer.from(username);
    const pass = Buffer.from(password);
    socket.write(
      Buffer.concat([Buffer.from([1, user.length]), user, Buffer.from([pass.length]), pass]),
    );
    const authentication = await readSocketBytes(socket, 2);
    if (authentication[1] !== 0) {
      socket.destroy();
      throw new Error("SOCKS5 proxy rejected the credentials.");
    }
  } else if (greeting[1] !== 0) {
    socket.destroy();
    throw new Error("SOCKS5 proxy selected an unsupported authentication method.");
  }
  const address = Buffer.from(targetHost, "utf8");
  socket.write(
    Buffer.concat([
      Buffer.from([5, 1, 0, 3, address.length]),
      address,
      Buffer.from([(targetPort >> 8) & 255, targetPort & 255]),
    ]),
  );
  const response = await readSocketBytes(socket, 4);
  if (response[1] !== 0) {
    socket.destroy();
    throw new Error("SOCKS5 proxy refused the connection.");
  }
  const addressLength =
    response[3] === 1 ? 4 : response[3] === 4 ? 16 : ((await readSocketBytes(socket, 1))[0] ?? 0);
  await readSocketBytes(socket, addressLength + 2);
  return socket;
};

const readProxyConnectResponse = (socket: GatewaySocket): Promise<boolean> =>
  new Promise((resolve, reject) => {
    let received = Buffer.alloc(0);
    const onData = (chunk: Buffer) => {
      received = Buffer.concat([received, chunk]);
      if (!received.includes(Buffer.from("\r\n\r\n"))) return;
      socket.off("data", onData);
      resolve(/^HTTP\/\d(?:\.\d)? 200\b/iu.test(received.toString("latin1")));
    };
    socket.on("data", onData);
    socket.once("error", reject);
  });

const connectHttpProxy = async (
  proxy: URL,
  authorization: string | undefined,
  authority: string,
): Promise<GatewaySocket> => {
  const port = Number(proxy.port) || (proxy.protocol === "https:" ? 443 : 80);
  const socket =
    proxy.protocol === "https:"
      ? NodeTls.connect({ host: proxy.hostname, port, servername: proxy.hostname })
      : await connectTcp(proxy.hostname, port);
  if (proxy.protocol === "https:") {
    await new Promise<void>((resolve, reject) => {
      socket.once("secureConnect", resolve);
      socket.once("error", reject);
    });
  }
  const headers = [`CONNECT ${authority} HTTP/1.1`, `Host: ${authority}`];
  if (authorization !== undefined) headers.push(`Proxy-Authorization: ${authorization}`);
  socket.write(`${headers.join("\r\n")}\r\n\r\n`);
  if (!(await readProxyConnectResponse(socket))) {
    socket.destroy();
    throw new Error("HTTP proxy refused the connection.");
  }
  return socket;
};

export class NetworkProxy extends Context.Service<
  NetworkProxy,
  {
    readonly getStatus: Effect.Effect<NetworkStatus, ServerSettingsError>;
    readonly clear: Effect.Effect<void>;
    readonly test: Effect.Effect<NetworkProxyTestResult, ServerSettingsError>;
    readonly providerProxyEnvironment: (
      driver: ProviderDriverKind,
      overrides: NodeJS.ProcessEnv,
    ) => Effect.Effect<
      Readonly<Record<string, string>>,
      ServerSettingsError | NetworkProxyRequestError,
      Scope.Scope
    >;
  }
>()("pika/NetworkProxy") {}

const make: Effect.Effect<
  NetworkProxy["Service"],
  ServerSettingsError | NetworkProxyRequestError,
  ServerSettings.ServerSettingsService | Scope.Scope
> = Effect.gen(function* () {
  const settingsService = yield* ServerSettings.ServerSettingsService;
  const clock = yield* Clock.Clock;
  const platform = yield* HostProcess.Platform;
  const requests = yield* Ref.make<ReadonlyArray<NetworkRequest>>([]);
  const tunnelSamples = new Map<string, TunnelSample>();
  const revision = yield* Ref.make(0);
  const gatewayUrl = yield* Ref.make<string | null>(null);
  let gateway: GatewayServer | undefined;
  const gatewaySockets = new Set<GatewaySocket>();
  const providerSockets = new Set<GatewaySocket>();
  const originalDispatcher = Undici.getGlobalDispatcher();
  const originalProxyEnvironment = Object.fromEntries(
    [
      "HTTP_PROXY",
      "HTTPS_PROXY",
      "ALL_PROXY",
      "WS_PROXY",
      "WSS_PROXY",
      "http_proxy",
      "https_proxy",
      "all_proxy",
      "ws_proxy",
      "wss_proxy",
      "NO_PROXY",
      "no_proxy",
    ].map((name) => [name, process.env[name]]),
  );
  let activeDispatcher: Undici.Dispatcher | undefined;
  let appliedMode: NetworkProxySettings["mode"] | undefined;
  let appliedExpectedIp: string | null = null;
  const runPromise = Effect.runPromiseWith(yield* Effect.context<never>());
  const latestEgress = new Map<NetworkRoute, { key: string; result: NetworkEgress }>();
  const activeProbes = new Map<string, Promise<NetworkEgress>>();
  let systemLookup:
    | { expiresAt: number; result: Promise<ReturnType<typeof systemProxyResolver>> }
    | undefined;
  const providerEgress = new Map<ProviderDriverKind, NetworkEgress>();

  const systemRoute = () => {
    const now = clock.currentTimeMillisUnsafe();
    if (systemLookup && now < systemLookup.expiresAt) return systemLookup.result;
    const result =
      platform === "darwin"
        ? readSystemProxy()
            .then((output) => systemProxyResolver(output, originalProxyEnvironment))
            .catch(() => null)
        : Promise.resolve(
            platform === "linux" ? systemProxyResolver("", originalProxyEnvironment) : null,
          );
    systemLookup = { expiresAt: now + 5_000, result };
    return result;
  };

  const checkEgress = (settings: NetworkProxySettings, route: NetworkRoute, useRecent = false) => {
    const expectedIp = expectedEgressIp(settings);
    const key = JSON.stringify([
      settings.mode,
      route,
      settings.url,
      settings.username,
      settings.password,
      expectedIp,
    ]);
    const recent = latestEgress.get(route);
    if (
      useRecent &&
      recent?.key === key &&
      clock.currentTimeMillisUnsafe() - Date.parse(recent.result.checkedAt) < EGRESS_DISPLAY_TTL_MS
    ) {
      return Promise.resolve(recent.result);
    }
    const active = activeProbes.get(key);
    if (active) return active;
    const probe = (async () => {
      let ip: string | null = null;
      let dispatcher: Undici.Dispatcher | undefined;
      try {
        dispatcher = route === "unknown" ? originalDispatcher : probeDispatcher(settings, route);
        ip = await observeEgressIp(dispatcher);
      } catch {
        // Missing or invalid upstream settings are treated as an unavailable probe.
      } finally {
        if (dispatcher && dispatcher !== originalDispatcher) {
          void dispatcher.destroy().catch(() => undefined);
        }
      }
      const checkedAt = DateTime.formatIso(DateTime.makeUnsafe(clock.currentTimeMillisUnsafe()));
      const result = { ip, expectedIp, checkedAt };
      latestEgress.set(route, { key, result });
      return result;
    })().finally(() => activeProbes.delete(key));
    activeProbes.set(key, probe);
    return probe;
  };

  const requireEgress = async (
    settings: NetworkProxySettings,
    host: string,
    route: NetworkRoute,
    monitoredDriver?: ProviderDriverKind,
  ) => {
    const expected = expectedEgressIp(settings);
    if (loopbackHost(host)) return;
    if (expected === null) {
      if (monitoredDriver)
        void checkEgress(settings, route, true).then((result) => {
          providerEgress.set(monitoredDriver, result);
        });
      return;
    }
    const result = await checkEgress(settings, route);
    if (monitoredDriver) providerEgress.set(monitoredDriver, result);
    if (result.ip !== expected) throw new NetworkEgressBlocked();
  };

  const append = (entry: NetworkRequest) =>
    Ref.update(requests, (items) => [...items, entry].slice(-MAX_REQUESTS));
  const update = (id: string, patch: Partial<NetworkRequest>) =>
    Ref.update(requests, (items) =>
      items.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    );
  const track = async (
    source: string,
    target: RequestTarget,
    route: NetworkRoute,
    run: (connected: (sample: TunnelSample) => Promise<void>) => Promise<number | null>,
    record: boolean,
  ) => {
    if (!record) return await run(async () => {});
    // @effect-diagnostics globalDate:off -- Request timestamps originate from Node HTTP callbacks.
    const startedAt = new Date();
    const id = NodeCrypto.randomUUID();
    await runPromise(
      append({
        id,
        startedAt: startedAt.toISOString(),
        source,
        ...target,
        route,
        status: "connecting",
        durationMs: null,
        statusCode: null,
      }),
    );
    try {
      const statusCode = await run((sample) => {
        tunnelSamples.set(id, sample);
        return runPromise(update(id, { status: "connected" }));
      });
      const sample = tunnelSamples.get(id);
      // @effect-diagnostics globalDate:off -- Duration is measured around a Node HTTP callback.
      await runPromise(
        update(id, {
          status: "completed",
          statusCode,
          ...(sample ? { tunnelBytes: sample() } : {}),
          durationMs: Date.now() - startedAt.getTime(),
        }),
      );
    } catch (cause) {
      // @effect-diagnostics globalDate:off -- Duration is measured around a Node HTTP callback.
      await runPromise(
        update(id, {
          status: isEgressBlocked(cause) ? "blocked" : "failed",
          durationMs: Date.now() - startedAt.getTime(),
        }),
      );
      throw cause;
    } finally {
      tunnelSamples.delete(id);
    }
  };

  const forwardHttpRequest = async (
    request: NodeHttp.IncomingMessage,
    response: NodeHttp.ServerResponse,
    settings: NetworkProxySettings,
    source: string,
    record: boolean,
    monitoredDriver?: ProviderDriverKind,
  ) => {
    let target: URL;
    try {
      target = new URL(request.url ?? "");
    } catch {
      response.writeHead(400).end();
      return;
    }
    const route = routeFor(settings, target.hostname);
    const targetPort = Number(target.port) || 80;
    const start = async () => {
      await requireEgress(settings, target.hostname, route, monitoredDriver);
      if (response.destroyed) throw new Error("The proxy client disconnected.");
      return new Promise<number | null>((resolve, reject) => {
        const proxy = route === "proxy" ? new URL(settings.url) : null;
        const socks = proxy?.protocol === "socks5:";
        const send = (socket?: GatewaySocket) => {
          const client = proxy?.protocol === "https:" ? NodeHttps : NodeHttp;
          const outgoing = client.request(
            {
              protocol: socks || proxy === null ? "http:" : proxy.protocol,
              hostname: proxy?.hostname ?? target.hostname,
              port: proxy
                ? Number(proxy.port) || (proxy.protocol === "https:" ? 443 : 80)
                : targetPort,
              method: request.method,
              path: proxy && !socks ? target.href : `${target.pathname}${target.search}`,
              headers: {
                ...request.headers,
                host: target.host,
                ...(proxy && !socks && proxyAuthorization(settings)
                  ? { "proxy-authorization": proxyAuthorization(settings) }
                  : {}),
              },
              ...(socket === undefined ? {} : { agent: false, createConnection: () => socket }),
            },
            (upstream) => {
              response.writeHead(upstream.statusCode ?? 502, upstream.headers);
              upstream.pipe(response);
              upstream.once("end", () => resolve(upstream.statusCode ?? null));
            },
          );
          outgoing.once("error", reject);
          request.pipe(outgoing);
        };
        if (socks && proxy !== null) {
          const password = typeof settings.password === "string" ? settings.password : "";
          void connectSocks5(proxy, settings.username, password, target.hostname, targetPort).then(
            send,
            reject,
          );
        } else {
          send();
        }
      });
    };
    await track(source, httpTarget(target, request.method ?? "GET"), route, start, record).catch(
      (error) => {
        if (!response.headersSent) response.writeHead(isEgressBlocked(error) ? 403 : 502);
        response.end();
      },
    );
  };

  const forwardConnectRequest = async (
    request: NodeHttp.IncomingMessage,
    client: GatewaySocket,
    settings: NetworkProxySettings,
    source: string,
    head: Buffer,
    record: boolean,
    monitoredDriver?: ProviderDriverKind,
  ) => {
    let target: URL;
    try {
      target = new URL(`http://${request.url ?? ""}`);
    } catch {
      client.write("HTTP/1.1 400 Bad Request\r\n\r\n");
      client.destroy();
      return;
    }
    const host = target.hostname;
    const port = Number(target.port) || 80;
    const route = routeFor(settings, host);
    const open = async (connected: (sample: TunnelSample) => Promise<void>) => {
      await requireEgress(settings, host, route, monitoredDriver);
      if (client.destroyed) throw new Error("The proxy client disconnected.");
      const password = typeof settings.password === "string" ? settings.password : "";
      const upstream =
        route === "proxy"
          ? settings.url.startsWith("socks5:")
            ? await connectSocks5(new URL(settings.url), settings.username, password, host, port)
            : await connectHttpProxy(
                new URL(settings.url),
                proxyAuthorization(settings),
                `${host}:${port}`,
              )
          : await connectTcp(host, port);
      const sentBefore = upstream.bytesWritten;
      const receivedBefore = upstream.bytesRead;
      client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      if (head.length > 0) upstream.write(head);
      upstream.on("error", () => client.destroy());
      client.on("error", () => upstream.destroy());
      upstream.pipe(client as unknown as GatewaySocket);
      client.pipe(upstream as unknown as GatewaySocket);
      const closed = new Promise<void>((resolve) => client.once("close", resolve));
      await connected(() => ({
        sent: upstream.bytesWritten - sentBefore,
        received: upstream.bytesRead - receivedBefore,
      }));
      await closed;
      upstream.destroy();
      return null;
    };
    await track(
      source,
      { target: `${host}:${port}`, method: "CONNECT" },
      route,
      open,
      record,
    ).catch((error) => {
      client.write(
        isEgressBlocked(error)
          ? "HTTP/1.1 403 Forbidden\r\n\r\n"
          : "HTTP/1.1 502 Bad Gateway\r\n\r\n",
      );
      client.destroy();
    });
  };

  const openGateway = Effect.fn("NetworkProxy.openGateway")(function* (
    source: string,
    sockets: Set<GatewaySocket>,
    provider?: { driver: ProviderDriverKind; overrides: NodeJS.ProcessEnv },
  ) {
    const resolveSettings = async (target: URL) => {
      const { networkProxy, networkMonitoredProviders } = await runPromise(
        settingsService.getSettings,
      );
      const record =
        provider === undefined || isMonitored(provider.driver, networkMonitoredProviders);
      const monitoredDriver = record ? provider?.driver : undefined;
      if (!provider || networkProxy.mode !== "system")
        return { settings: networkProxy, record, monitoredDriver };
      const resolver = await systemRoute();
      if (!resolver) throw new NetworkEgressBlocked();
      return {
        settings: resolver(target, networkProxy, provider.overrides),
        record,
        monitoredDriver,
      };
    };
    const server = NodeHttp.createServer((request, response) => {
      void Promise.resolve()
        .then(() => resolveSettings(new URL(request.url ?? "")))
        .then(({ settings, record, monitoredDriver }) =>
          forwardHttpRequest(request, response, settings, source, record, monitoredDriver),
        )
        .catch((error) => response.writeHead(isEgressBlocked(error) ? 403 : 502).end());
    });
    server.on("connect", (request, socket, head) => {
      void Promise.resolve()
        .then(() => resolveSettings(new URL(`https://${request.url ?? ""}`)))
        .then(({ settings, record, monitoredDriver }) =>
          forwardConnectRequest(
            request,
            socket as GatewaySocket,
            settings,
            source,
            head,
            record,
            monitoredDriver,
          ),
        )
        .catch((error) =>
          socket.end(
            isEgressBlocked(error)
              ? "HTTP/1.1 403 Forbidden\r\n\r\n"
              : "HTTP/1.1 502 Bad Gateway\r\n\r\n",
          ),
        );
    });
    server.on("connection", (socket) => {
      sockets.add(socket);
      if (provider) providerSockets.add(socket);
      socket.once("close", () => {
        sockets.delete(socket);
        if (provider) providerSockets.delete(socket);
      });
    });
    yield* Effect.tryPromise({
      try: () =>
        new Promise<void>((resolve, reject) => {
          server.once("error", reject);
          server.listen(0, "127.0.0.1", () => resolve());
        }),
      catch: (cause) => new NetworkProxyRequestError({ cause }),
    });
    const address = server.address();
    if (address === null || typeof address === "string") {
      return yield* new NetworkProxyRequestError({
        cause: new Error("Network proxy gateway did not bind."),
      });
    }
    return { server, url: `http://127.0.0.1:${address.port}` };
  });

  const providerProxyEnvironment = Effect.fn("NetworkProxy.providerProxyEnvironment")(function* (
    driver: ProviderDriverKind,
    overrides: NodeJS.ProcessEnv,
  ) {
    const settings = (yield* settingsService.getSettings).networkProxy;
    if (settings.mode === "system" && !(yield* Effect.promise(systemRoute))) {
      if (expectedEgressIp(settings) === null) return {};
      return yield* new NetworkProxyRequestError({ cause: new NetworkEgressBlocked() });
    }
    const sockets = new Set<GatewaySocket>();
    const gateway = yield* openGateway(driver, sockets, { driver, overrides });
    yield* Effect.addFinalizer(() =>
      Effect.promise(async () => {
        for (const socket of sockets) socket.destroy();
        await closeGateway(gateway.server);
      }),
    );
    return { ...proxyVariables(gateway.url, "localhost,127.0.0.1,::1"), NODE_USE_ENV_PROXY: "1" };
  });

  const updateDispatcher = Effect.fn("NetworkProxy.updateDispatcher")(function* (
    settings: NetworkProxySettings,
  ) {
    const needsGateway = settings.mode === "proxy" && settings.url !== "";
    const hadGateway = gateway !== undefined;
    const expectedIp = expectedEgressIp(settings);
    if (hadGateway && (!needsGateway || expectedIp !== appliedExpectedIp)) {
      for (const socket of gatewaySockets) socket.destroy();
    }
    if (!needsGateway && gateway !== undefined) {
      yield* Effect.promise(() => closeGateway(gateway!));
      gateway = undefined;
      yield* Ref.set(gatewayUrl, null);
    }
    if (needsGateway && gateway === undefined) {
      const opened = yield* openGateway("server-gateway", gatewaySockets);
      gateway = opened.server;
      yield* Ref.set(gatewayUrl, opened.url);
    }
    if (appliedMode !== settings.mode || expectedIp !== appliedExpectedIp) {
      for (const socket of providerSockets) socket.destroy();
      providerEgress.clear();
    }

    const loopbackGateway = yield* Ref.get(gatewayUrl);
    if (appliedMode !== settings.mode || needsGateway !== hadGateway) {
      const previous = activeDispatcher;
      activeDispatcher =
        settings.mode === "system"
          ? undefined
          : settings.mode === "direct"
            ? new Undici.Agent()
            : new Undici.ProxyAgent({ uri: loopbackGateway ?? "http://127.0.0.1:1" });
      Undici.setGlobalDispatcher(activeDispatcher ?? originalDispatcher);
      appliedMode = settings.mode;
      if (previous !== undefined) void previous.destroy().catch(() => undefined);
    }

    const proxyEnvironment = providerEnvironment(settings, loopbackGateway);
    appliedExpectedIp = expectedIp;
    // @effect-diagnostics processEnvInEffect:off -- Child provider processes inherit the configured local gateway, which contains no proxy credentials.
    for (const [name, value] of Object.entries(originalProxyEnvironment)) {
      if (settings.mode === "system" && value !== undefined) process.env[name] = value;
      else delete process.env[name];
    }
    Object.assign(process.env, proxyEnvironment);
    // @effect-diagnostics processEnvInEffect:error
  });

  const request = Effect.fn("NetworkProxy.request")(function* (
    input: RequestInput,
    init?: RequestInit,
    source = "server-fetch",
  ) {
    const settings = yield* settingsService.getSettings;
    const url = targetOf(input);
    const host = url?.hostname ?? "";
    const dispatcher = init?.dispatcher ?? Undici.getGlobalDispatcher();
    const method = init?.method ?? (input instanceof Request ? input.method : "GET");
    // @effect-diagnostics globalDateInEffect:off -- This ID is allocated when the request starts.
    const startedAt = new Date();
    const id = NodeCrypto.randomUUID();
    const route = routeFor(settings.networkProxy, host);
    const routing: RequestRouting =
      url === null
        ? { route: "unknown", routeReason: "invalid-url" }
        : settings.networkProxy.mode === "proxy" && dispatcher === activeDispatcher
          ? { route }
          : dispatcherRouting(dispatcher);
    yield* append({
      id,
      startedAt: startedAt.toISOString(),
      source,
      ...(url ? httpTarget(url, method) : { target: "unknown" }),
      ...routing,
      status: "connecting",
      durationMs: null,
      statusCode: null,
    });
    const fetchRequest = Undici.fetch as typeof fetch;
    const response = yield* Effect.tryPromise({
      try: async (signal) => {
        if (expectedEgressIp(settings.networkProxy) !== null && !loopbackHost(host)) {
          if (settings.networkProxy.mode !== appliedMode) throw new NetworkEgressBlocked();
          const currentDispatcher = activeDispatcher;
          await requireEgress(settings.networkProxy, host, route);
          if (currentDispatcher !== activeDispatcher) throw new NetworkEgressBlocked();
        }
        return fetchRequest(input, { ...init, signal: init?.signal ?? signal });
      },
      catch: (cause) => new NetworkProxyRequestError({ cause }),
    }).pipe(
      Effect.tapError((error) =>
        update(id, {
          status: isEgressBlocked(error.cause) ? "blocked" : "failed",
          durationMs: Date.now() - startedAt.getTime(),
        }),
      ),
    );
    // @effect-diagnostics globalDateInEffect:off -- Duration is sampled on request completion.
    yield* update(id, {
      status: "completed",
      statusCode: response.status,
      durationMs: Date.now() - startedAt.getTime(),
    });
    return response;
  });

  const getStatus = Effect.fn("NetworkProxy.getStatus")(function* () {
    const settings = yield* settingsService.getSettings;
    const route = routeFor(settings.networkProxy, "");
    const egress = yield* Effect.promise(() => checkEgress(settings.networkProxy, route, true));
    const selected = settings.networkMonitoredProviders;
    const exportedEgress = Object.fromEntries(
      [...providerEgress].filter(([driver]) => isMonitored(driver, selected)),
    );
    const codexEgress = exportedEgress.codex;
    return {
      gatewayUrl: yield* Ref.get(gatewayUrl),
      revision: yield* Ref.get(revision),
      requests: (yield* Ref.get(requests))
        .filter(
          (request) =>
            selected === null ||
            !availableDrivers.some(
              ({ driver }) => driver === request.source && !isMonitored(driver, selected),
            ),
        )
        .map((request) => {
          const sample = tunnelSamples.get(request.id);
          return sample ? { ...request, tunnelBytes: sample() } : request;
        }),
      providers: "configured-unverified" as const,
      mode: settings.networkProxy.mode,
      egress,
      ...(codexEgress === undefined ? {} : { codexEgress }),
      providerMonitoring: { available: availableDrivers, selected, egress: exportedEgress },
    } satisfies NetworkStatus;
  });

  const clear = Effect.fn("NetworkProxy.clear")(function* () {
    yield* Ref.set(requests, []);
    yield* Ref.update(revision, (value) => value + 1);
  });

  const test = Effect.fn("NetworkProxy.test")(function* () {
    const settings = (yield* settingsService.getSettings).networkProxy;
    const egress = yield* Effect.promise(() => checkEgress(settings, routeFor(settings, "")));
    const ok =
      egress.ip !== null && (egress.expectedIp === null || egress.ip === egress.expectedIp);
    return {
      ok,
      egress,
      message:
        egress.ip === null
          ? "Could not verify the public egress IP."
          : ok
            ? "Connection succeeded."
            : "The public egress IP does not match the configured IP.",
    } satisfies NetworkProxyTestResult;
  });

  const settingsChanges = yield* settingsService.subscribeChanges;
  yield* updateDispatcher((yield* settingsService.getSettings).networkProxy);
  yield* settingsChanges.pipe(
    Stream.runForEach((settings) => updateDispatcher(settings.networkProxy)),
    Effect.forkScoped,
  );
  yield* Effect.addFinalizer(() =>
    Effect.promise(async () => {
      for (const socket of gatewaySockets) socket.destroy();
      if (gateway !== undefined) await closeGateway(gateway);
    }),
  );
  yield* Effect.addFinalizer(() => {
    for (const [name, value] of Object.entries(originalProxyEnvironment)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    Undici.setGlobalDispatcher(originalDispatcher);
    return activeDispatcher === undefined
      ? Effect.void
      : Effect.promise(() => activeDispatcher!.destroy());
  });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = ((input: string | Request | URL, init?: RequestInit) =>
    runPromise(request(input, init))) as typeof fetch;
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      globalThis.fetch = originalFetch;
    }),
  );

  return NetworkProxy.of({
    getStatus: getStatus(),
    clear: clear(),
    test: test(),
    providerProxyEnvironment,
  });
});

const providerEnvironment = (
  settings: NetworkProxySettings,
  gatewayUrl: string | null,
): Readonly<Record<string, string>> => {
  if (settings.mode === "system") return {};
  if (settings.mode === "direct") {
    return Object.fromEntries(
      [
        "HTTP_PROXY",
        "HTTPS_PROXY",
        "ALL_PROXY",
        "WS_PROXY",
        "WSS_PROXY",
        "http_proxy",
        "https_proxy",
        "all_proxy",
        "ws_proxy",
        "wss_proxy",
        "NO_PROXY",
        "no_proxy",
      ].map((name) => [name, ""]),
    );
  }
  const proxyUrl = gatewayUrl ?? "http://127.0.0.1:1";
  const noProxy =
    expectedEgressIp(settings) === null ? settings.bypass.join(",") : "localhost,127.0.0.1,::1";
  return proxyVariables(proxyUrl, noProxy);
};

const proxyVariables = (proxyUrl: string, noProxy: string) => ({
  HTTP_PROXY: proxyUrl,
  HTTPS_PROXY: proxyUrl,
  ALL_PROXY: proxyUrl,
  WS_PROXY: proxyUrl,
  WSS_PROXY: proxyUrl,
  http_proxy: proxyUrl,
  https_proxy: proxyUrl,
  all_proxy: proxyUrl,
  ws_proxy: proxyUrl,
  wss_proxy: proxyUrl,
  NO_PROXY: noProxy,
  no_proxy: noProxy,
});

export const layer = Layer.effect(NetworkProxy, make);
export const layerTest = Layer.succeed(
  NetworkProxy,
  NetworkProxy.of({
    getStatus: Effect.succeed({
      gatewayUrl: null,
      revision: 0,
      requests: [],
      providers: "configured-unverified",
      mode: "direct",
    }),
    clear: Effect.void,
    test: Effect.succeed({
      ok: false,
      message: "Could not connect using the saved network settings.",
    }),
    providerProxyEnvironment: Effect.fn("NetworkProxy.providerProxyEnvironment.test")(() =>
      Effect.succeed({}),
    ),
  }),
);
