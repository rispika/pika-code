import { expect } from "e2e";

import { test, WEB } from "./pika.ts";

test("An invalid host filter keeps the Issues page open", WEB, async ({ pika, app, browser }) => {
  await pika.project("demo");
  await pika.open("/issues?host=true");

  await app.screenshot("issues-invalid-host");
  await expect(browser.locator("h1")).toHaveText("Issues");
});
