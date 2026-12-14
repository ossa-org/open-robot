import { vi } from "vitest";
import type { Host } from "../host";

type Answer = (input: Record<string, unknown>) => unknown;

/** A failure as both hosts report it. */
export const failure = (code: string, message = code) => ({ code, message });

/** A host that answers each command as a test tells it to. A command without an answer fails. */
export function fakeHost(answers: Record<string, Answer> = {}) {
  const heard = new Set<(robotId: string | null) => void>();
  const ask = vi.fn(async (command: string, input: object = {}) => {
    const answer = answers[command];
    if (!answer) {
      throw failure("other", `nobody answers ${command}`);
    }
    return answer(input as Record<string, unknown>);
  });
  const host: Host = {
    keeper: "this computer",
    ask: ask as Host["ask"],
    onRobotChanged: (listener) => {
      heard.add(listener);
      return () => heard.delete(listener);
    },
    mayAdd: async () => true,
    popupMenu: vi.fn(),
    confirm: vi.fn(async () => true),
    saveText: vi.fn(async () => true),
  };
  return { host, ask, answers, changed: (robotId: string | null) => heard.forEach((listener) => listener(robotId)) };
}
