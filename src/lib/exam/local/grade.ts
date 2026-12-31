import type { Shell, World } from "../../sim/model.ts";
import { questions, type Check } from "../questions.ts";
import { PASS_MARK, earned, roundScore, totalEarned } from "../score.ts";

export type TaskReport = {
  id: string;
  n: number;
  title: string;
  weight: number;
  earned: number;
  checks: Check[];
};

export type GradeReport = {
  score: number;
  passMark: number;
  passed: boolean;
  tasks: TaskReport[];
};

export function shellFromWorld(world: World): Shell {
  return { world, aliases: { k: "kubectl" }, heredoc: null };
}

export function gradeWorld(world: World): GradeReport {
  const shell = shellFromWorld(world);
  const tasks = questions.map((question) => {
    const checks = question.grade(shell);
    return {
      id: question.id,
      n: question.n,
      title: question.title,
      weight: question.weight,
      earned: earned(question, checks),
      checks,
    };
  });
  const score = roundScore(totalEarned(tasks.map((task) => task.checks)));
  return { score, passMark: PASS_MARK, passed: score >= PASS_MARK, tasks };
}

export function formatReport(report: GradeReport): string {
  const lines = [
    "KubeKeepr · local clusters",
    "Evidence files: local/workspace/opt/course  (simulator path /opt/course)",
    `Score ${report.score}/100 · ${report.passed ? "pass mark reached" : `below the ${report.passMark} pass mark`}`,
    "",
  ];
  for (const task of report.tasks) {
    lines.push(`${String(task.n).padStart(2, " ")}  ${task.title}  ${task.earned}/${task.weight}`);
    for (const check of task.checks) {
      lines.push(`    ${check.ok ? "Pass" : "Miss"} · ${check.label}`);
    }
  }
  return lines.join("\n");
}
