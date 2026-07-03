import { Router } from 'express';
import { supabaseAdmin } from '../config/supabase.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

// GET /api/dashboard — summary payload for the dashboard screen
router.get('/', requireAuth, async (req, res, next) => {
  try {
    const userId = req.user.id;
    const today = new Date().toISOString().slice(0, 10);

    const [profileRes, eqResultRes, todayMoodRes, habitsRes, tasksRes] = await Promise.all([
      supabaseAdmin.from('profiles').select('*').eq('id', userId).single(),
      supabaseAdmin
        .from('eq_results')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabaseAdmin
        .from('mood_logs')
        .select('*')
        .eq('user_id', userId)
        .eq('logged_for', today)
        .maybeSingle(),
      supabaseAdmin.from('habits').select('*').eq('user_id', userId),
      supabaseAdmin
        .from('growth_tasks')
        .select('*')
        .eq('user_id', userId)
        .neq('status', 'done')
        .order('due_date', { ascending: true })
        .limit(5),
    ]);

    if (profileRes.error) throw profileRes.error;

    res.json({
      profile: profileRes.data,
      latestEqResult: eqResultRes.data || null,
      todayMood: todayMoodRes.data || null,
      habits: habitsRes.data || [],
      upcomingTasks: tasksRes.data || [],
      needsAssessment: !eqResultRes.data,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
