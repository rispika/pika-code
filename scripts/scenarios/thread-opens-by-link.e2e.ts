import { expect } from "e2e";

import { test, WEB } from "./pika.ts";

test(
  "A seeded thread opens by its link and shows its history",
  WEB,
  async ({ pika, app, screen }) => {
    const project = await pika.project("demo");
    const thread = await pika.thread({
      project,
      title: "Earlier work",
      messages: ["first", "second"],
    });
    await pika.open(thread);

    await expect(screen.getByText("second fixture turn complete", { exact: false })).toBeVisible();
    await app.screenshot("thread");
  },
);
