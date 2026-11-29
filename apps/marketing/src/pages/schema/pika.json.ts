import type { APIRoute } from "astro";

import { buildPikaProjectFileJsonSchema } from "@pikacode/shared/pikaProjectFile";

export const GET: APIRoute = () =>
  new Response(`${JSON.stringify(buildPikaProjectFileJsonSchema(), null, 2)}\n`, {
    headers: { "Content-Type": "application/json" },
  });
