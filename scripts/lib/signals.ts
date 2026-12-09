import type { ChildProcess } from 'node:child_process';

/**
 * The signals that ask a program to stop: Ctrl+C (SIGINT), Ctrl+\ (SIGQUIT), a closed
 * terminal (SIGHUP) and `kill` (SIGTERM). Node ends on each one no handler takes, and a
 * child it started keeps running, so a script that waits for a child passes them on.
 */
export const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGQUIT'] as const;

/**
 * Waits for the child to end, passing every signal of SIGNALS this process receives
 * meanwhile on to it. Resolves with the child's exit code, 1 when a signal ended it, and the
 * signal this process received, if one came.
 */
export function exitOf(child: ChildProcess): Promise<{ code: number; signal?: NodeJS.Signals }> {
  return new Promise((resolve, reject) => {
    let received: NodeJS.Signals | undefined;
    const forward = (signal: NodeJS.Signals) => {
      received = signal;
      child.kill(signal);
    };
    const stopForwarding = () => {
      for (const signal of SIGNALS) process.off(signal, forward);
    };
    for (const signal of SIGNALS) process.on(signal, forward);
    child.on('error', error => {
      stopForwarding();
      reject(error);
    });
    child.on('close', code => {
      stopForwarding();
      resolve({ code: code ?? 1, signal: received });
    });
  });
}
