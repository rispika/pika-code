import type { NetworkProxySettings } from "@pikacode/contracts";
// @effect-diagnostics-next-line nodeBuiltinImport:off -- Query the macOS proxy configuration outside the request transport.
import * as NodeChildProcess from "node:child_process";
import * as NodeNet from "node:net";

export const readSystemProxy = () =>
  new Promise<string>((resolve, reject) => {
    NodeChildProcess.execFile(
      "/usr/sbin/scutil",
      ["--proxy"],
      { timeout: 2_000 },
      (error, stdout) => {
        if (error) reject(error);
        else resolve(stdout);
      },
    );
  });

export function systemProxyResolver(output: string, inheritedEnvironment: NodeJS.ProcessEnv) {
  const value = (name: string) =>
    new RegExp(`^\\s*${name} : (.+)$`, "mu").exec(output)?.[1]?.trim();
  if (value("ProxyAutoConfigEnable") === "1" || value("ProxyAutoDiscoveryEnable") === "1")
    return null;

  const exceptions = [
    ...(output.match(/ExceptionsList : <array> \{([^}]*)\}/u)?.[1] ?? "").matchAll(
      /^\s*\d+ : (.+)$/gmu,
    ),
  ].map((match) => match[1]!.trim());
  const subnets = new NodeNet.BlockList();
  for (const exception of exceptions) {
    const [address = "", prefix] = exception.split("/");
    const family = NodeNet.isIP(address);
    if (
      family &&
      prefix !== undefined &&
      /^\d+$/u.test(prefix) &&
      Number(prefix) <= (family === 4 ? 32 : 128)
    ) {
      subnets.addSubnet(address, Number(prefix), family === 4 ? "ipv4" : "ipv6");
    }
  }

  const macProxy = (scheme: string, protocol: string) => {
    const host = value(`${scheme}Proxy`);
    const port = value(`${scheme}Port`);
    if (value(`${scheme}Enable`) !== "1" || !host || !port) return undefined;
    return `${protocol}://${NodeNet.isIPv6(host) ? `[${host}]` : host}:${port}`;
  };

  return (
    target: URL,
    settings: NetworkProxySettings,
    overrides: NodeJS.ProcessEnv = {},
  ): NetworkProxySettings => {
    const environment = { ...inheritedEnvironment, ...overrides };
    const host = target.hostname.replace(/^\[|\]$/gu, "").toLowerCase();
    const port = target.port || (target.protocol === "https:" ? "443" : "80");
    const direct = { ...settings, mode: "direct" as const };
    const bypass = (environment.no_proxy ?? environment.NO_PROXY ?? "").split(",");
    if (
      bypass.some((raw) => {
        const entry = raw.trim().toLowerCase();
        const suffix = entry.replace(/^\*?\./u, "");
        return (
          entry === "*" ||
          entry === host ||
          entry === `${target.hostname}:${port}` ||
          (suffix !== "" && (host === suffix || host.endsWith(`.${suffix}`)))
        );
      })
    )
      return direct;

    const envProxy =
      target.protocol === "https:"
        ? environment.https_proxy ||
          environment.HTTPS_PROXY ||
          environment.wss_proxy ||
          environment.WSS_PROXY
        : environment.http_proxy ||
          environment.HTTP_PROXY ||
          environment.ws_proxy ||
          environment.WS_PROXY;
    const family = NodeNet.isIP(host);
    const macBypass =
      (value("ExcludeSimpleHostnames") === "1" && family === 0 && !host.includes(".")) ||
      (family !== 0 && subnets.check(host, family === 4 ? "ipv4" : "ipv6")) ||
      exceptions.some(
        (entry) => entry === host || (entry.startsWith("*.") && host.endsWith(entry.slice(1))),
      );
    const proxy =
      envProxy ||
      environment.all_proxy ||
      environment.ALL_PROXY ||
      (macBypass
        ? undefined
        : ((target.protocol === "https:" ? macProxy("HTTPS", "http") : macProxy("HTTP", "http")) ??
          macProxy("SOCKS", "socks5")));
    if (!proxy) return direct;

    const url = new URL(proxy.includes("://") ? proxy : `http://${proxy}`);
    const protocol = url.protocol === "socks5h:" ? "socks5:" : url.protocol;
    if (!["http:", "https:", "socks5:"].includes(protocol))
      throw new Error("Unsupported system proxy protocol.");
    const username = decodeURIComponent(url.username);
    const password = decodeURIComponent(url.password);
    return {
      ...settings,
      mode: "proxy",
      url: `${protocol}//${url.host}`,
      username,
      password,
      bypass: [],
    };
  };
}
