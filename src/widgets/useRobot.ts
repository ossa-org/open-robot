import { host } from "#host";
import { useCallback, useEffect, useRef, useState } from "react";
import { controlRobot, errorMessage, getDashboard, getRuns } from "../api";
import { ignoredText } from "../model";
import type { Command, Dashboard, Run } from "../types";

const PROBLEM_MS = 5000;

/** The robot of a widget as it is now. Between two answers it stays the way it was. */
export function useRobot(robotId: string): Dashboard | undefined {
  const [dashboard, setDashboard] = useState<Dashboard>();

  const refresh = useCallback(async () => {
    const next = await getDashboard(robotId).catch(() => undefined);
    if (next) {
      setDashboard(next);
    }
  }, [robotId]);

  useEffect(() => {
    void refresh();
    return host.onRobotChanged((changed) => {
      if (changed === null || changed === robotId) {
        void refresh();
      }
    });
  }, [robotId, refresh]);

  return dashboard;
}

/** The drives that were kept, read again when one begins or ends. */
export function useRuns(robotId: string, live: Run | null): Run[] {
  const [runs, setRuns] = useState<Run[]>([]);
  useEffect(() => {
    getRuns(robotId).then(setRuns, () => undefined);
  }, [robotId, live?.id]);
  return runs;
}

/** Sends commands one at a time. When the robot does not do one, that is said for a moment. */
export function useCommands(robotId: string) {
  const [pending, setPending] = useState<Command | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const send = async (command: Command, room?: string) => {
    const complain = (text: string) => {
      setProblem(text);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setProblem(null), PROBLEM_MS);
    };
    setPending(command);
    setProblem(null);
    try {
      if (!(await controlRobot(robotId, command, room))) {
        complain(ignoredText(command));
      }
    } catch (error) {
      complain(errorMessage(error));
    } finally {
      setPending(null);
    }
  };

  return { pending, problem, send };
}
