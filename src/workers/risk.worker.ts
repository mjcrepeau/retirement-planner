import { depletionAges, planHistories, type RiskPlan } from '../utils/riskModel';

/** One batch: the plan through its histories from `from` up to `to`. */
export interface RiskBatch {
  plan: RiskPlan;
  from: number;
  to: number;
}

export type RiskBatchResult = (number | null)[];

self.onmessage = ({ data: { plan, from, to } }: MessageEvent<RiskBatch>) => {
  self.postMessage(depletionAges(plan, planHistories(plan).slice(from, to)) satisfies RiskBatchResult);
};
