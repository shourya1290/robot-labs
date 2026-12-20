import { expect, test } from "@playwright/test";

test("Line Follower Lab completes a lap and captures screenshot", async ({ page }) => {
  await page.goto("http://127.0.0.1:4173/");
  await expect(page.getByRole("heading", { name: "Line Follower Lab" })).toBeVisible();

  const skip = page.getByRole("button", { name: "Skip" });
  if (await skip.isVisible()) await skip.click();

  await page.getByLabel("Sim Time-Scale").fill("8");
  await page.getByRole("button", { name: "Start", exact: true }).click();

  await expect(page.getByText("#2", { exact: true })).toBeVisible({ timeout: 20_000 });
  await page.screenshot({ path: "docs/screenshots/line-follower.png" });
});

test("Maze Solver Lab solves Line Maze and Grid Maze and captures screenshots", async ({ page }) => {
  await page.goto("http://127.0.0.1:4174/");
  await expect(page.getByRole("heading", { name: "Maze Solver Lab" })).toBeVisible();

  const skip = page.getByRole("button", { name: "Skip" });
  if (await skip.isVisible()) await skip.click();

  await page.getByLabel("Total Attempts (Final = Optimal)").fill("2");
  await page.getByLabel("Sim Time-Scale").fill("8");
  await page.getByRole("button", { name: "Start", exact: true }).click();

  await expect(page.getByText("SOLVED — Shortest-Path Final Attempt Complete!")).toBeVisible({ timeout: 25_000 });
  await page.screenshot({ path: "docs/screenshots/line-maze.png" });

  await page.getByRole("button", { name: /Grid Maze/i }).click();
  await page.getByRole("button", { name: "Maze Editor" }).click();
  await page.getByRole("button", { name: "8×8" }).click();
  await page.getByRole("button", { name: "Solve & Speed" }).click();
  await page.getByRole("button", { name: "Start", exact: true }).click();

  await expect(page.getByText("SOLVED — Shortest-Path Final Attempt Complete!")).toBeVisible({ timeout: 25_000 });
  await page.screenshot({ path: "docs/screenshots/grid-maze.png" });
});
