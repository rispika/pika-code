import * as Exit from "effect/Exit";
import * as Schema from "effect/Schema";

import { PikaProjectFile, PIKA_PROJECT_FILE_SCHEMA_URL } from "@pikacode/contracts";

import { fromLenientJson } from "./schemaJson.ts";

export const PikaProjectFileFromJson = fromLenientJson(PikaProjectFile);

const decodePikaProjectFile = Schema.decodeExit(PikaProjectFileFromJson);

export function parsePikaProjectFile(contents: string): PikaProjectFile | null {
  const decoded = decodePikaProjectFile(contents);
  return Exit.isSuccess(decoded) ? decoded.value : null;
}

export function buildPikaProjectFileJsonSchema(): Record<string, unknown> {
  const document = Schema.toJsonSchemaDocument(PikaProjectFile, { onExcessProperty: "error" });
  const jsonSchema: Record<string, unknown> = {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: PIKA_PROJECT_FILE_SCHEMA_URL,
    ...document.schema,
  };
  if (document.definitions && Object.keys(document.definitions).length > 0) {
    jsonSchema.$defs = document.definitions;
  }
  return jsonSchema;
}
