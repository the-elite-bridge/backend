import { Router } from 'express';
import { supabaseAdmin } from '../config/supabase.js';
import { requireAuth } from '../middleware/auth.js';
import { computeEqResult } from '../utils/scoring.js';

const router = Router();

// GET /api/assessment/questions — the active question set, in order
router.get('/questions', requireAuth, async (req, res, next) => {
  try {
    const { data, error } = await supabaseAdmin
      .from('assessment_questions')
      .select('id, category, question_text, response_type, options, order_index')
      .eq('active', true)
      .order('order_index', { ascending: true });

    if (error) throw error;
    res.json({ questions: data });
  } catch (err) {
    next(err);
  }
});

// POST /api/assessment/start — reuses an in-progress assessment if one exists
router.post('/start', requireAuth, async (req, res, next) => {
  try {
    const userId = req.user.id;

    const { data: existing, error: existingErr } = await supabaseAdmin
      .from('assessments')
      .select('id')
      .eq('user_id', userId)
      .eq('status', 'in_progress')
      .maybeSingle();
    if (existingErr) throw existingErr;

    if (existing) return res.json({ assessmentId: existing.id });

    const { data, error } = await supabaseAdmin
      .from('assessments')
      .insert({ user_id: userId })
      .select('id')
      .single();
    if (error) throw error;

    res.status(201).json({ assessmentId: data.id });
  } catch (err) {
    next(err);
  }
});

// PUT /api/assessment/:id/responses — bulk upsert answers
// body: { responses: [{ questionId, value }] } for likert
//    or { responses: [{ questionId, selectedOptions: [...] }] } for multi-select
router.put('/:id/responses', requireAuth, async (req, res, next) => {
  try {
    const { id } = req.params;
    const { responses } = req.body;
    if (!Array.isArray(responses) || !responses.length) {
      return res.status(400).json({ error: 'responses must be a non-empty array' });
    }

    const { data: assessment, error: findErr } = await supabaseAdmin
      .from('assessments')
      .select('id, user_id, status')
      .eq('id', id)
      .single();
    if (findErr || !assessment) return res.status(404).json({ error: 'Assessment not found' });
    if (assessment.user_id !== req.user.id) return res.status(403).json({ error: 'Forbidden' });
    if (assessment.status === 'completed') return res.status(400).json({ error: 'Assessment already completed' });

    const rows = responses.map((r) => ({
      assessment_id: id,
      question_id: r.questionId,
      value: r.value ?? null,
      selected_options: r.selectedOptions ?? null,
    }));

    const { error } = await supabaseAdmin
      .from('assessment_responses')
      .upsert(rows, { onConflict: 'assessment_id,question_id' });
    if (error) throw error;

    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

// POST /api/assessment/:id/submit — score it, persist eq_results, seed growth tasks + habits
router.post('/:id/submit', requireAuth, async (req, res, next) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;

    const { data: assessment, error: findErr } = await supabaseAdmin
      .from('assessments')
      .select('id, user_id, status')
      .eq('id', id)
      .single();
    if (findErr || !assessment) return res.status(404).json({ error: 'Assessment not found' });
    if (assessment.user_id !== userId) return res.status(403).json({ error: 'Forbidden' });

    const [{ data: questions, error: qErr }, { data: responses, error: rErr }] = await Promise.all([
      supabaseAdmin.from('assessment_questions').select('*').eq('active', true),
      supabaseAdmin.from('assessment_responses').select('*').eq('assessment_id', id),
    ]);
    if (qErr) throw qErr;
    if (rErr) throw rErr;

    const requiredCount = questions.length;
    if (responses.length < requiredCount) {
      return res.status(400).json({
        error: `Assessment incomplete — answered ${responses.length} of ${requiredCount} questions`,
      });
    }

    const result = computeEqResult(questions, responses);

    const { data: eqResult, error: insertErr } = await supabaseAdmin
      .from('eq_results')
      .insert({
        assessment_id: id,
        user_id: userId,
        overall_score: result.overallScore,
        awareness_score: result.pillarScores.awareness,
        regulation_score: result.pillarScores.regulation,
        interpersonal_score: result.pillarScores.interpersonal,
        stress_intelligence_score: result.pillarScores.stress_intelligence,
        expression_score: result.pillarScores.expression,
        strengths: result.strengths,
        weaknesses: result.weaknesses,
        triggers: result.triggers,
        recommendations: result.recommendations,
      })
      .select()
      .single();
    if (insertErr) throw insertErr;

    await supabaseAdmin.from('assessments').update({ status: 'completed', completed_at: new Date() }).eq('id', id);
    await supabaseAdmin.from('profiles').update({ current_eq_score: result.overallScore }).eq('id', userId);

    if (result.recommendations.length) {
      await supabaseAdmin.from('growth_tasks').insert(
        result.recommendations.map((r) => ({
          user_id: userId,
          title: r.title,
          description: r.description,
          category: r.category,
        }))
      );
    }

    const { data: existingHabits } = await supabaseAdmin.from('habits').select('name').eq('user_id', userId);
    const existingNames = new Set((existingHabits || []).map((h) => h.name));
    const habitsToCreate = ['Daily Reflection', 'Daily Mood Check-in']
      .filter((name) => !existingNames.has(name))
      .map((name) => ({ user_id: userId, name }));
    if (habitsToCreate.length) {
      await supabaseAdmin.from('habits').insert(habitsToCreate);
    }

    res.json({ eqResult });
  } catch (err) {
    next(err);
  }
});

// GET /api/assessment/latest-result
router.get('/latest-result', requireAuth, async (req, res, next) => {
  try {
    const { data, error } = await supabaseAdmin
      .from('eq_results')
      .select('*')
      .eq('user_id', req.user.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    res.json({ eqResult: data });
  } catch (err) {
    next(err);
  }
});

export default router;
