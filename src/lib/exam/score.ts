import { DOMAINS, questions, type Check, type DomainId, type Question } from "./questions.ts";

export function earned(question: Question, checks: Check[]): number {
  if (checks.length === 0 || checks.some((check) => !check.ok)) return 0;
  return question.weight;
}

export function roundScore(value: number): number {
  return Math.round(value);
}

export function domainEarned(grades: Check[][], id: DomainId): number {
  return questions.reduce((sum, question, index) => {
    if (question.domain !== id) return sum;
    return sum + earned(question, grades[index] ?? []);
  }, 0);
}

export function totalEarned(grades: Check[][]): number {
  return questions.reduce((sum, question, index) => sum + earned(question, grades[index] ?? []), 0);
}

export const PASS_MARK = 66;

export function domainMeta(id: DomainId) {
  return DOMAINS.find((domain) => domain.id === id)!;
}
