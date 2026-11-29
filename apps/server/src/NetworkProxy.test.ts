import { ProviderDriverKind } from "@pikacode/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
// @effect-diagnostics-next-line nodeBuiltinImport:off -- The fixture handles raw HTTP CONNECT tunnels.
import * as NodeHttp from "node:http";
import {
  Agent,
  MockAgent,
  ProxyAgent,
  getGlobalDispatcher,
  request,
  setGlobalDispatcher,
} from "undici";
import { expect, it } from "@effect/vitest";

import * as NetworkProxy from "./NetworkProxy.ts";
import * as ServerSettings from "./serverSettings.ts";

// @effect-diagnostics-next-line globalFetch:off -- Exercise the patched global fetch entry point.
const fetchDestination = (path: string) => fetch(`https://destination.example/${path}`);
const fetchWithAgent = async (url: string, dispatcher: Agent) => {
  const previous = getGlobalDispatcher();
  setGlobalDispatcher(dispatcher);
  try {
    // @effect-diagnostics-next-line globalFetch:off -- Exercise the server fetch wrapper with a real transport.
    return await fetch(url);
  } finally {
    setGlobalDispatcher(previous);
  }
};

const startProxy = async () => {
  const destinations: string[] = [];
  const server = NodeHttp.createServer();
  server.on("request", (_incoming, response) =>
    response.writeHead(200, { connection: "close" }).end("local fixture"),
  );
  server.on("connect", (incoming, socket) => {
    destinations.push(incoming.url ?? "");
    socket.end("HTTP/1.1 502 Bad Gateway\r\n\r\n");
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("Proxy did not bind.");
  return {
    destinations,
    url: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
};

it.effect(
  "blocks mismatched and unavailable egress before dispatching, and allows matching or cleared IPs",
  () =>
    Effect.gen(function* () {
      const dispatcher = yield* Effect.acquireRelease(
        Effect.sync(() => {
          const original = getGlobalDispatcher();
          const mock = new MockAgent();
          mock.disableNetConnect();
          setGlobalDispatcher(mock);
          return { mock, original };
        }),
        ({ mock, original }) =>
          Effect.promise(async () => {
            setGlobalDispatcher(original);
            await mock.close();
          }),
      ).pipe(Effect.map(({ mock }) => mock));
      const probe = dispatcher.get("https://api64.ipify.org");
      const destination = dispatcher.get("https://destination.example");

      yield* Effect.gen(function* () {
        const network = yield* NetworkProxy.NetworkProxy;
        const settings = yield* ServerSettings.ServerSettingsService;

        probe.intercept({ path: "/" }).reply(200, "203.0.113.10\n");
        destination
          .intercept({ path: "/token/fixture-key/health?credential=private-fixture" })
          .reply(200, "allowed");
        const matched = yield* Effect.promise(() =>
          fetchDestination("token/fixture-key/health?credential=private-fixture"),
        );
        expect(yield* Effect.promise(() => matched.text())).toBe("allowed");

        probe.intercept({ path: "/" }).reply(200, "203.0.113.11\n");
        const mismatched = yield* Effect.tryPromise({
          try: () => fetchDestination("mismatched"),
          catch: (cause) => new NetworkProxy.NetworkProxyRequestError({ cause }),
        }).pipe(Effect.flip);
        expect(mismatched.cause).toMatchObject({
          message: expect.stringContaining("Request blocked"),
        });
        const status = yield* network.getStatus;
        expect(status.egress).toMatchObject({ ip: "203.0.113.11", expectedIp: "203.0.113.10" });
        expect(status.requests[0]).toMatchObject({
          target: "destination.example:443",
          method: "GET",
          path: "/token/…/health",
          route: "unknown",
          routeReason: "custom-dispatcher",
        });
        expect(status.requests.at(-1)?.status).toBe("blocked");

        probe.intercept({ path: "/" }).reply(502, "unavailable");
        const unavailable = yield* Effect.tryPromise({
          try: () => fetchDestination("unavailable"),
          catch: (cause) => new NetworkProxy.NetworkProxyRequestError({ cause }),
        }).pipe(Effect.flip);
        expect(unavailable.cause).toMatchObject({
          message: expect.stringContaining("Request blocked"),
        });
        expect((yield* network.getStatus).egress?.ip).toBeNull();

        const current = yield* settings.getSettings;
        yield* settings.updateSettings({
          networkProxy: { ...current.networkProxy, expectedEgressIp: "" },
        });
        destination.intercept({ path: "/cleared" }).reply(200, "allowed");
        const cleared = yield* Effect.promise(() => fetchDestination("cleared"));
        expect(yield* Effect.promise(() => cleared.text())).toBe("allowed");
        dispatcher.assertNoPendingInterceptors();
      }).pipe(
        Effect.provide(
          NetworkProxy.layer.pipe(
            Layer.provideMerge(
              ServerSettings.layerTest({ networkProxy: { expectedEgressIp: "203.0.113.10" } }),
            ),
          ),
        ),
      );
    }),
);

it.live("selects agent capture independently of egress enforcement", () =>
  Effect.gen(function* () {
    const upstream = yield* Effect.acquireRelease(Effect.promise(startProxy), (proxy) =>
      Effect.promise(proxy.close),
    );
    const claude = ProviderDriverKind.make("claudeAgent");
    const agy = ProviderDriverKind.make("antigravity");
    yield* Effect.gen(function* () {
      const network = yield* NetworkProxy.NetworkProxy;
      const settings = yield* ServerSettings.ServerSettingsService;
      const setupProxy = Effect.fn("test.setupProviderProxy")(function* (
        driver: ProviderDriverKind,
      ) {
        const environment = yield* network.providerProxyEnvironment(driver, {});
        const url = environment.HTTPS_PROXY;
        if (!url) return yield* Effect.die("Provider gateway did not bind.");
        expect(environment.WSS_PROXY).toBe(url);
        return yield* Effect.acquireRelease(
          Effect.sync(() => new ProxyAgent(url)),
          (agent) => Effect.promise(() => agent.destroy()),
        );
      });
      const claudeProxy = yield* setupProxy(claude);
      const agyProxy = yield* setupProxy(agy);
      const checkRefused = Effect.fn("test.checkRefused")(function* (dispatcher: ProxyAgent) {
        const refused = yield* Effect.tryPromise({
          try: () => request("https://destination.example/", { dispatcher }),
          catch: (cause) => new NetworkProxy.NetworkProxyRequestError({ cause }),
        }).pipe(Effect.flip);
        expect(refused.cause).toMatchObject({ message: expect.stringContaining("403") });
      });

      yield* checkRefused(claudeProxy);
      yield* checkRefused(agyProxy);
      const initial = yield* network.getStatus;
      expect(initial.requests).toMatchObject([
        { source: claude, method: "CONNECT", status: "blocked" },
      ]);
      expect(initial.requests[0]).not.toHaveProperty("path");
      expect(initial.providerMonitoring).toMatchObject({
        selected: [claude],
        egress: { [claude]: { ip: null } },
      });
      expect(initial.providerMonitoring?.egress).not.toHaveProperty(agy);

      yield* settings.updateSettings({ networkMonitoredProviders: null });
      yield* checkRefused(agyProxy);
      const updated = yield* network.getStatus;
      expect(updated.requests.at(-1)).toMatchObject({ source: agy, status: "blocked" });
      expect(
        upstream.destinations.every((destination) => destination === "api64.ipify.org:443"),
      ).toBe(true);
    }).pipe(
      Effect.provide(
        NetworkProxy.layer.pipe(
          Layer.provideMerge(
            ServerSettings.layerTest({
              networkProxy: { mode: "proxy", url: upstream.url, expectedEgressIp: "203.0.113.10" },
              networkMonitoredProviders: [claude],
            }),
          ),
        ),
      ),
    );
  }),
);

it.live("reports direct fetch paths and counts bytes through provider tunnels", () =>
  Effect.gen(function* () {
    const target = yield* Effect.acquireRelease(Effect.promise(startProxy), (server) =>
      Effect.promise(server.close),
    );
    yield* Effect.acquireRelease(
      Effect.sync(() => {
        const original = getGlobalDispatcher();
        const mock = new MockAgent();
        mock.disableNetConnect();
        mock.get("https://api64.ipify.org").intercept({ path: "/" }).reply(200, "203.0.113.10");
        setGlobalDispatcher(mock);
        return { original, mock };
      }),
      ({ original, mock }) =>
        Effect.promise(async () => {
          setGlobalDispatcher(original);
          await mock.close();
        }),
    );
    yield* Effect.gen(function* () {
      const network = yield* NetworkProxy.NetworkProxy;
      const agent = yield* Effect.acquireRelease(
        Effect.sync(() => new Agent()),
        (agent) => Effect.promise(() => agent.destroy()),
      );
      const url = `${target.url}/health`;
      const direct = yield* Effect.promise(() => fetchWithAgent(url, agent));
      expect(yield* Effect.promise(() => direct.text())).toBe("local fixture");

      const provider = ProviderDriverKind.make("codex");
      const { HTTPS_PROXY: gateway } = yield* network.providerProxyEnvironment(provider, {});
      if (!gateway) return yield* Effect.die("Provider gateway did not bind.");
      const dispatcher = yield* Effect.acquireRelease(
        Effect.sync(() => new ProxyAgent({ uri: gateway, proxyTunnel: true })),
        (agent) => Effect.promise(() => agent.destroy()),
      );
      const tunneled = yield* Effect.promise(() => request(url, { dispatcher }));
      expect(yield* Effect.promise(() => tunneled.body.text())).toBe("local fixture");
      const [server, tunnel] = (yield* network.getStatus).requests;
      expect(server).toMatchObject({ route: "direct", method: "GET", path: "/health" });
      expect(tunnel).toMatchObject({ route: "direct", source: provider, method: "CONNECT" });
      expect(tunnel).not.toHaveProperty("path");
      expect(tunnel?.tunnelBytes?.sent).toBeGreaterThan(0);
      expect(tunnel?.tunnelBytes?.received).toBeGreaterThan(0);
    }).pipe(Effect.provide(NetworkProxy.layer.pipe(Layer.provide(ServerSettings.layerTest()))));
  }),
);
