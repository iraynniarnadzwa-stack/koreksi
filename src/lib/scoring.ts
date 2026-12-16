import type { GradedAnswer } from '../types/exam';

export function recalculateSubmissionTotals(
  answers: GradedAnswer[],
  passingScore: number
) {
  let mcScore = 0;
  let mcMaxScore = 0;
  let matchingScore = 0;
  let matchingMaxScore = 0;
  let essayScore = 0;
  let essayMaxScore = 0;
  let manualOverrideCount = 0;

  for (const ans of answers) {
    const safeScore = Math.max(0, Math.min(ans.maxScore, Number(ans.score) || 0));
    if (ans.type === 'multiple_choice') {
      mcScore += safeScore;
      mcMaxScore += ans.maxScore;
    } else if (ans.type === 'matching') {
      matchingScore += safeScore;
      matchingMaxScore += ans.maxScore;
    } else {
      essayScore += safeScore;
      essayMaxScore += ans.maxScore;
    }
    if (ans.isManuallyEdited) {
      manualOverrideCount += 1;
    }
  }

  const totalScore = Number((mcScore + matchingScore + essayScore).toFixed(2));
  const maxTotalScore = Number(
    (mcMaxScore + matchingMaxScore + essayMaxScore).toFixed(2)
  );
  const percentage =
    maxTotalScore > 0
      ? Number(((totalScore / maxTotalScore) * 100).toFixed(1))
      : 0;
  const passed = percentage >= passingScore;

  return {
    mcScore: Number(mcScore.toFixed(2)),
    mcMaxScore: Number(mcMaxScore.toFixed(2)),
    matchingScore: Number(matchingScore.toFixed(2)),
    matchingMaxScore: Number(matchingMaxScore.toFixed(2)),
    essayScore: Number(essayScore.toFixed(2)),
    essayMaxScore: Number(essayMaxScore.toFixed(2)),
    totalScore,
    maxTotalScore,
    percentage,
    passed,
    manualOverrideCount,
  };
}
