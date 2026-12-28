// Inlined in the main script rather than built as a file of its own, so the
// offline copy (public/sw.js), which caches what the page loads at startup,
// always has it.
import RiskWorker from './risk.worker?worker&inline';
import type { RiskBatch, RiskBatchResult } from './risk.worker';
import { SIMULATION_COUNT, type RiskPlan } from '../utils/riskModel';

/**
 * Thousands of engine runs take seconds on a phone, so they run off the
 * page's thread, spread over its cores. Batches are small and handed out one
 * at a time: phones pair fast cores with slow ones, and an even split would
 * wait on the slowest.
 */
const BATCH_SIZE = 100;
const MAX_WORKERS = 6;
const workerCount = () => Math.max(1, Math.min(MAX_WORKERS, navigator.hardwareConcurrency || 2));

interface Job {
  batch: RiskBatch;
  done: (result: RiskBatchResult) => void;
  failed: (error: Error) => void;
}

const queue: Job[] = [];
const idle: Worker[] = [];
let workers: Worker[] = [];
const running = new Map<Worker, Job>();

function fail(message: string) {
  const jobs = [...queue, ...running.values()];
  // Start afresh next time.
  workers.forEach(worker => worker.terminate());
  workers = [];
  idle.length = 0;
  queue.length = 0;
  running.clear();
  jobs.forEach(job => job.failed(new Error(message)));
}

function startWorker(): Worker {
  const worker = new RiskWorker();
  worker.onmessage = ({ data }: MessageEvent<RiskBatchResult>) => {
    const job = running.get(worker);
    running.delete(worker);
    idle.push(worker);
    job?.done(data);
    work();
  };
  worker.onerror = event => fail(event.message || 'A risk worker failed to start');
  workers.push(worker);
  return worker;
}

function work() {
  while (queue.length > 0) {
    const worker = idle.pop() ?? (workers.length < workerCount() ? startWorker() : null);
    if (!worker) return;
    const job = queue.shift()!;
    running.set(worker, job);
    worker.postMessage(job.batch);
  }
}

/** Runs the plan through all its histories. Aborting drops the batches not yet started. */
export async function simulateInWorkers(plan: RiskPlan, signal: AbortSignal): Promise<(number | null)[]> {
  signal.throwIfAborted();
  const jobs: Job[] = [];
  const batches: Promise<RiskBatchResult>[] = [];
  for (let from = 0; from < SIMULATION_COUNT; from += BATCH_SIZE) {
    const batch = { plan, from, to: Math.min(from + BATCH_SIZE, SIMULATION_COUNT) };
    batches.push(new Promise((done, failed) => jobs.push({ batch, done, failed })));
  }
  const drop = () => {
    for (const job of jobs) {
      const index = queue.indexOf(job);
      if (index !== -1) queue.splice(index, 1);
      job.failed(signal.reason);
    }
  };
  signal.addEventListener('abort', drop);
  queue.push(...jobs);
  work();
  try {
    return (await Promise.all(batches)).flat();
  } finally {
    signal.removeEventListener('abort', drop);
  }
}
