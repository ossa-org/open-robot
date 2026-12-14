import { expect, test } from "./home";

const PLUGIN_MEMORY_MIB = 24;

test.afterEach(async ({ home }, about) => {
  if (about.status !== about.expectedStatus) {
    await about.attach("portal.log", { body: home.portalLog() });
    await about.attach("robot.log", { body: home.robotLog() });
  }
});

test("from an empty home to a floor that was cleaned", async ({ page, home }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const robot = page.frameLocator("iframe");
  const labels = robot.locator(".room-labels > *");
  const status = robot.locator(".toolbar .status");
  const whole = robot.getByRole("button", { name: "Whole floor" });

  await test.step("the first person makes an account", async () => {
    await page.goto(home.address);
    await page.locator("input[name=username]").fill("Ala");
    await page.locator("input[type=password]").fill("correct horse battery");
    await page.locator("button[type=submit]").click();
    await page.getByRole("complementary", { name: "Safety" }).getByRole("button").last().click();
  });

  await test.step("the plugin is installed from a file", async () => {
    await page.goto(`${home.address}/settings/plugins`);
    await page.locator("input[type=file]").first().setInputFiles(home.package);
    await page.getByRole("button", { name: "Install", exact: true }).click();
    await expect(page.getByText("Running").first()).toBeVisible();
  });

  await test.step("the robot is found and gives its password once the button is held", async () => {
    await page.goto(`${home.address}/open/open-robot`);
    await robot.getByRole("button", { name: "Add robot" }).click();
    await robot.getByRole("textbox", { name: "Address of the robot" }).fill(home.robotAddress);
    await robot.locator("form.address button").click();
    await robot.getByRole("button", { name: "Testbot" }).click();
    await expect(robot.getByRole("button", { name: "Clean", exact: true })).toBeEnabled();
    expect(home.robotLog()).toMatch(/password refused[^]*password given[^]*connected/);
  });

  await test.step("the robot cleans and the map grows", async () => {
    await robot.getByRole("button", { name: "Clean", exact: true }).click();
    await expect(status).toHaveText("Cleaning");
    await expect(labels.first()).toContainText("m²", { timeout: 60_000 });
    expect(home.robotLog()).toContain("command start");
  });

  await test.step("a map that is turned stays so while the robot drives on", async () => {
    await expect(whole).toHaveAttribute("aria-pressed", "true");
    const box = (await robot.locator(".floor-map").boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 4];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 140, y, { steps: 8 });
    await page.mouse.up();
    await expect(whole).toHaveAttribute("aria-pressed", "false");
    await expect.poll(() => home.robotLog(), { timeout: 150_000 }).toContain("whole floor driven");
    await expect(whole).toHaveAttribute("aria-pressed", "false");
  });

  await test.step("the robot goes back to its base", async () => {
    await robot.getByRole("button", { name: "Send to base" }).click();
    await expect(status).toHaveText("Ready");
  });

  await test.step("its widgets work on a dashboard", async () => {
    await page.getByRole("link", { name: "Open Home" }).click();
    await page.getByRole("button", { name: "New dashboard" }).click();
    await page.getByRole("dialog").getByLabel("Name").fill("Floors");
    await page.getByRole("button", { name: "Create" }).click();
    for (const [offer, size] of [["Robot", "Mini"], ["Cleanings", "Mini"], ["Robot", "Small"], ["Robot", "Wide"], ["Cleanings", "Wide"], ["Map", "Wide"], ["Map", "Large"]]) {
      await page.getByRole("button", { name: "Add widget", exact: true }).first().click();
      await page.locator(".offers").getByText(offer, { exact: true }).click();
      const sheet = page.getByRole("dialog");
      await sheet.getByRole("button", { name: size, exact: true }).click();
      await sheet.getByRole("button", { name: "Add", exact: true }).click();
      await expect(sheet).toHaveCount(0);
    }
    await page.getByRole("button", { name: "Done" }).click();
    const faces = page.locator(".board > .widget");
    const face = (index: number) => faces.nth(index).frameLocator("iframe");
    await expect(face(0).getByText("Ready")).toBeVisible();
    await expect(face(1).getByText("m²")).toBeVisible();
    await expect(face(4).getByText("1×")).toBeVisible();
    await expect(face(6).locator(".room-labels > *").first()).toContainText("m²", { timeout: 60_000 });
    await page.screenshot({ path: test.info().outputPath("dashboard.png") });
    const steer = (name: string) => face(3).getByRole("button", { name });
    await steer("Clean").click();
    await expect(face(2).getByText(/^Cleaning, /)).toBeVisible();
    await steer("Send to base").click();
    await expect(face(0).getByText("Ready")).toBeVisible({ timeout: 60_000 });
    await face(3).getByRole("img", { name: "Testbot" }).click({ force: true });
    await expect(status).toHaveText("Ready");
  });

  await test.step("everything is still there after a restart", async () => {
    await home.restartPortal();
    await expect(async () => {
      await page.goto(`${home.address}/open/open-robot`);
      await expect(status).toHaveText("Ready", { timeout: 5_000 });
    }).toPass({ timeout: 60_000 });
    await expect(labels.first()).toContainText("m²");
    expect(home.robotLog()).not.toContain("second session refused");
  });

  await test.step("nothing was said that should stay quiet, and little memory is held", async () => {
    expect(errors).toEqual([]);
    expect(home.portalLog()).not.toContain(home.robotPassword);
    const memory = home.memoryOf("bin/open-robot");
    console.log(`the plugin holds ${memory.toFixed(1)} MiB`);
    expect(memory).toBeLessThan(PLUGIN_MEMORY_MIB);
  });
});
