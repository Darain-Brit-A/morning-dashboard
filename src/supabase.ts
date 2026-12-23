import { createClient } from '@supabase/supabase-js';
import type { Database } from './database.types.ts';

// The publishable key is meant to be public: row level security is what protects the data.
const url = import.meta.env.VITE_SUPABASE_URL || 'https://kxlwalhhadohghefdaol.supabase.co';
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_W4rTFp9oOpS6Og0Ku1hqnA_tbn2-oYD';

export const supabase = createClient<Database>(url, key, { auth: { flowType: 'pkce', storageKey: 'morning-dashboard-auth' } });
