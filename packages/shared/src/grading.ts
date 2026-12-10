export const PASS_MARK = 10;

export const round1 = (n: number) => Math.round(n * 10) / 10;

export type SubjectStatus = "approved" | "failed" | "in_progress";

export interface SubjectSummary {
  t1: number | null;
  t2: number | null;
  t3: number | null;
  average: number | null;
  complete: boolean;
  status: SubjectStatus | null;
}

/** Recebe a média de cada trimestre (os que existirem) e devolve o resumo anual. */
export function summarizeSubject(termAverages: Partial<Record<1 | 2 | 3, number>>): SubjectSummary {
  const terms = [termAverages[1], termAverages[2], termAverages[3]];
  const present = terms.filter((v): v is number => v !== undefined);
  const average = present.length
    ? round1(present.reduce((sum, v) => sum + v, 0) / present.length)
    : null;
  const complete = present.length === 3;
  const status: SubjectStatus | null =
    average === null ? null : !complete ? "in_progress" : average >= PASS_MARK ? "approved" : "failed";

  return {
    t1: termAverages[1] === undefined ? null : round1(termAverages[1]),
    t2: termAverages[2] === undefined ? null : round1(termAverages[2]),
    t3: termAverages[3] === undefined ? null : round1(termAverages[3]),
    average,
    complete,
    status,
  };
}