import { test, expect } from "../fixtures";

test.describe("Job Stats", () => {
  test("loads the summary and switches the date range", async ({ page }) => {
    await page.goto("/dashboard/job-stats");
    await expect(page.getByRole("heading", { name: "Job Stats" })).toBeVisible();

    const month = page
      .getByRole("group", { name: "Date range" })
      .getByRole("button", { name: "30 days" });
    await month.click();
    await expect(month).toHaveAttribute("aria-pressed", "true");

    // Either outcome is a loaded page; the failure message is not.
    await expect(
      page
        .getByText("No job activity in the last 30 days.")
        .or(page.getByText("Jobs scanned")),
    ).toBeVisible();
    await expect(page.getByText("Couldn't load job stats.")).toHaveCount(0);
  });
});
