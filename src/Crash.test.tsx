import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { Crash } from "./Crash";
import { fakeHost } from "./testing/host";

const home = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof fakeHost> }));

vi.mock("#host", () => ({
  get host() {
    return home.current.host;
  },
}));

function Broken(): never {
  throw new Error("a screen broke");
}

it("offers a way back when a screen breaks, and reports it", async () => {
  home.current = fakeHost({ report_problem: () => null });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const reload = vi.spyOn(window.location, "reload").mockImplementation(() => undefined);
  render(
    <Crash>
      <Broken />
    </Crash>,
  );
  expect(home.current.ask).toHaveBeenCalledOnce();
  expect(JSON.stringify(home.current.ask.mock.calls[0])).toContain("a screen broke");
  await userEvent.click(screen.getByRole("button", { name: "Reload" }));
  expect(reload).toHaveBeenCalledOnce();
});

it("stays out of the way of a screen that works", () => {
  render(<Crash>fine</Crash>);
  expect(screen.getByText("fine")).toBeTruthy();
});
