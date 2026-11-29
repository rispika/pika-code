import { makeSecretProviderDefinitionRegistry } from "@pikacode/secret-provider-core/shared/definition";
import * as OnePassword from "@pikacode/secret-provider-onepassword/shared/definition";

export const builtInSecretProviderDefinitions = makeSecretProviderDefinitionRegistry([
  OnePassword.definition,
]);
