export const PILLARS = ['awareness', 'regulation', 'interpersonal', 'stress_intelligence', 'expression'];

const PILLAR_LABELS = {
  awareness: 'Awareness',
  regulation: 'Regulation',
  interpersonal: 'Interpersonal Intelligence',
  stress_intelligence: 'Stress Intelligence',
  expression: 'Expression',
};

// A couple of starter growth actions per pillar — shown when that pillar is a weakness.
// Feel free to swap/expand this content; it's the only "static content" the scoring engine leans on.
const RECOMMENDATIONS = {
  awareness: [
    { title: 'Name the emotion, not just the mood', description: 'Once a day, pause and write down the specific emotion you feel (not just "good/bad") and what triggered it.' },
    { title: 'Track your triggers for a week', description: 'Keep a running note of moments a strong reaction caught you off guard — look for patterns at the end of the week.' },
  ],
  regulation: [
    { title: 'Build a 10-second pause', description: 'Before responding to something that upsets you, count to 10 or take three breaths first.' },
    { title: 'Pick one calming strategy', description: 'Choose one go-to technique (a walk, breathing, stepping away) and use it the next time you feel emotionally charged.' },
  ],
  interpersonal: [
    { title: 'Listen for the feeling, not just the words', description: 'In your next difficult conversation, try to name the emotion behind what the other person is saying before you respond.' },
    { title: 'One check-in a day', description: 'Ask one person today how they\'re actually doing, and really listen to the answer.' },
  ],
  stress_intelligence: [
    { title: 'Build a stress reset ritual', description: 'Pick one small action (music, a walk, journaling) you turn to specifically when stressed — and use it this week.' },
    { title: 'Separate the event from the day', description: 'When one thing goes wrong, practice naming it as "one bad moment" instead of letting it define the whole day.' },
  ],
  expression: [
    { title: 'Practice one direct sentence', description: 'Next time you\'re frustrated, try saying "I felt ___ when ___" instead of staying silent or shutting down.' },
    { title: 'Ask for what you need', description: 'Tell one person close to you what you actually need from them emotionally this week.' },
  ],
};

/**
 * @param {Array} questions - assessment_questions rows (id, category, response_type, reverse_scored)
 * @param {Array} responses - assessment_responses rows (question_id, value, selected_options)
 */
export function computeEqResult(questions, responses) {
  const questionById = Object.fromEntries(questions.map((q) => [q.id, q]));
  const responseByQuestionId = Object.fromEntries(responses.map((r) => [r.question_id, r]));

  const pillarScores = {};
  for (const pillar of PILLARS) {
    const pillarQuestions = questions.filter((q) => q.category === pillar && q.response_type === 'likert');
    const normalizedValues = pillarQuestions
      .map((q) => {
        const response = responseByQuestionId[q.id];
        if (!response || response.value == null) return null;
        const raw = q.reverse_scored ? 6 - response.value : response.value; // flip 1-5 -> 5-1
        return ((raw - 1) / 4) * 100; // normalize 1-5 to 0-100
      })
      .filter((v) => v !== null);

    pillarScores[pillar] = normalizedValues.length
      ? Math.round(normalizedValues.reduce((a, b) => a + b, 0) / normalizedValues.length)
      : null;
  }

  const validScores = Object.values(pillarScores).filter((v) => v !== null);
  const overallScore = validScores.length
    ? Math.round(validScores.reduce((a, b) => a + b, 0) / validScores.length)
    : 0;

  const ranked = PILLARS.filter((p) => pillarScores[p] !== null).sort((a, b) => pillarScores[b] - pillarScores[a]);

  let strengths = ranked.filter((p) => pillarScores[p] >= 75);
  let weaknesses = [...ranked].reverse().filter((p) => pillarScores[p] <= 50);

  // Guarantee non-empty output even if nobody crosses the threshold
  if (strengths.length === 0 && ranked.length) strengths = [ranked[0]];
  if (weaknesses.length === 0 && ranked.length) weaknesses = [ranked[ranked.length - 1]];

  strengths = strengths.slice(0, 2).map((p) => PILLAR_LABELS[p]);
  const weaknessPillars = weaknesses.slice(0, 2);
  weaknesses = weaknessPillars.map((p) => PILLAR_LABELS[p]);

  // Triggers come from the multi-select question, not the Likert scores
  const triggerQuestion = questions.find((q) => q.response_type === 'multi_select');
  const triggerResponse = triggerQuestion ? responseByQuestionId[triggerQuestion.id] : null;
  const triggers = triggerResponse?.selected_options || [];

  // Recommendations: 2 actions per weak pillar
  const recommendations = weaknessPillars.flatMap((pillar) =>
    (RECOMMENDATIONS[pillar] || []).map((r) => ({ ...r, category: pillar }))
  );

  return {
    overallScore,
    pillarScores, // { awareness, regulation, interpersonal, stress_intelligence, expression }
    strengths,
    weaknesses,
    triggers,
    recommendations,
  };
}
