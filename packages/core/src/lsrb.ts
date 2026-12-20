export type TurnSymbol = "L" | "S" | "R" | "B";

export interface LsrbReductionStep {
  before: string;
  after: string;
  rule: string;
  index: number;
}

export interface LsrbResult {
  raw: string;
  simplified: string;
  deadEndsRemoved: number;
  steps: LsrbReductionStep[];
}

const TURN_ANGLE: Record<TurnSymbol, number> = {
  S: 0,
  L: 1,
  B: 2,
  R: 3,
};

const ANGLE_TO_TURN: Record<number, TurnSymbol> = {
  0: "S",
  1: "L",
  2: "B",
  3: "R",
};

/**
 * Simplifies a recorded L/S/R/B junction decision string by repeatedly folding
 * any `X B Y` dead-end reversal triple using modular turn angle addition.
 * Matches all standard LSRB rules: LBL->S, LBS->R, LBR->B, SBL->R, SBS->B, RBL->B, etc.
 */
export function simplifyLsrb(rawTurns: string | readonly TurnSymbol[]): LsrbResult {
  const raw = typeof rawTurns === "string" ? rawTurns.replace(/[^LSRB]/g, "") : rawTurns.join("");
  const stack: TurnSymbol[] = [];
  const steps: LsrbReductionStep[] = [];
  let deadEndsRemoved = 0;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i] as TurnSymbol;
    stack.push(ch);

    while (stack.length >= 3 && stack[stack.length - 2] === "B") {
      const c = stack.pop()!;
      const b = stack.pop()!;
      const a = stack.pop()!;
      const combined = ANGLE_TO_TURN[(TURN_ANGLE[a] + TURN_ANGLE[b] + TURN_ANGLE[c]) % 4];
      const before = stack.join("") + a + b + c;
      stack.push(combined);
      deadEndsRemoved++;
      steps.push({
        before,
        after: stack.join(""),
        rule: `${a}${b}${c} -> ${combined}`,
        index: Math.max(0, stack.length - 1),
      });
    }
  }

  return {
    raw,
    simplified: stack.join(""),
    deadEndsRemoved,
    steps,
  };
}
