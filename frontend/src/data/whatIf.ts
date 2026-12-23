/** Asks the scoring function what the models say about changed statements. */
import { useEffect, useState } from "react";
import * as z from "zod/mini";
import { BANDS } from "./bands";
import { parse } from "./load";

const share = z.number().check(z.gte(0), z.lte(1));
const modelScore = z.strictObject({ probability: share, band: z.enum(BANDS), percentile: share });
export const answerSchema = z.strictObject({
  id: z.string(),
  scores: z.strictObject({ lightgbm: modelScore, gru: modelScore, ensemble: modelScore }),
  /** SHAP by feature group for LightGBM, in log-odds. */
  reasons: z.array(z.number()),
});
export type Scored = Pick<z.infer<typeof answerSchema>, "scores" | "reasons">;

export type Scope = "latest" | "all";
export interface Change {
  scope: Scope;
  /** Only the sliders that were moved. */
  values: Record<string, number>;
}
const NO_CHANGE: Change = { scope: "latest", values: {} };
export const REST = 150; // ms without a change before a score is requested

class ScoringFailed extends Error {}

export async function askForScore(id: string, { scope, values }: Change, signal: AbortSignal): Promise<Scored> {
  const response = await fetch("/api/score", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, scope, values }), signal,
  });
  if (response.status === 429) throw new ScoringFailed("There were too many changes in a short time.");
  if (!response.ok) throw new ScoringFailed("The models couldn’t be reached.");
  const answer = parse(answerSchema, await response.json());
  if (answer.id !== id) throw new Error("The answer is for another customer");
  return answer;
}

/**
 * The state of the what-if panel. The old scores stay until the new ones arrive. If scoring fails, everything returns to
 * the original customer, so the scores on the page always belong to the sliders next to them.
 */
export function useWhatIf(id: string, original: Scored) {
  const [change, setChange] = useState(NO_CHANGE);
  const [answer, setAnswer] = useState<{ change: Change; scored: Scored } | null>(null);
  const [failure, setFailure] = useState<{ message: string; change: Change } | null>(null);
  const moved = Object.keys(change.values).length > 0;

  useEffect(() => {
    if (!moved) return;
    const request = new AbortController();
    const timer = setTimeout(() => {
      askForScore(id, change, request.signal).then(
        (scored) => !request.signal.aborted && setAnswer({ change, scored }),
        (error: unknown) => {
          if (request.signal.aborted) return;
          setFailure({ message: error instanceof ScoringFailed ? error.message : "The models couldn’t be reached.", change });
          setChange({ ...NO_CHANGE, scope: change.scope });
          setAnswer(null);
        },
      );
    }, REST);
    return () => {
      clearTimeout(timer);
      request.abort();
    };
  }, [id, change, moved]);

  const update = (next: Change) => {
    setFailure(null);
    if (Object.keys(next.values).length === 0) setAnswer(null);
    setChange(next);
  };
  return {
    change, moved, failure: failure?.message ?? null,
    updating: moved && answer?.change !== change,
    scored: answer?.scored ?? original,
    setScope: (scope: Scope) => update({ ...change, scope }),
    /** A slider that is back at its original value no longer counts as moved. */
    setValue: (name: string, value: number, before: number | null) => {
      const values = { ...change.values, [name]: value };
      if (value === before) delete values[name];
      update({ ...change, values });
    },
    reset: () => update({ ...change, values: {} }),
    retry: () => failure && update(failure.change),
  };
}
