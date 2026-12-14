import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

/** The test page has no popovers, so these only tell that one was opened or closed. */
Object.assign(HTMLElement.prototype, {
  showPopover(this: HTMLElement) {
    this.dispatchEvent(Object.assign(new Event("toggle"), { newState: "open" }));
  },
  hidePopover(this: HTMLElement) {
    this.dispatchEvent(Object.assign(new Event("toggle"), { newState: "closed" }));
  },
});

afterEach(cleanup);
