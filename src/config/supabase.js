import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
dotenv.config();

const { SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY } = process.env;

if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) {
  throw new Error('Missing Supabase env vars — check backend/.env against .env.example');
}

// Used for auth operations (signup/login) — respects Supabase Auth rules
export const supabaseAuth = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// Used for all DB reads/writes — bypasses RLS, so every query MUST be
// manually scoped to req.user.id. Never expose this client or key to the frontend.
export const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});
