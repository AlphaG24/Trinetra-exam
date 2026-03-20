import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_KEY;

if (!supabaseUrl) {
  throw new Error("NEXT_PUBLIC_SUPABASE_URL is required.");
}
if (!supabaseAnonKey) {
  throw new Error("NEXT_PUBLIC_SUPABASE_ANON_KEY is required.");
}

const clientOptions = {
  auth: {
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: true
  },
  global: {
    headers: {
      "x-application-name": "Trinetra Exam Engine"
    }
  }
};

export const supabase = createClient(supabaseUrl, supabaseAnonKey, clientOptions);

export const supabaseAdmin = (() => {
  if (!supabaseServiceKey) {
    if (typeof window !== "undefined") {
      return null as never;
    }
    throw new Error("SUPABASE_SERVICE_KEY is required for admin operations.");
  }
  return createClient(supabaseUrl, supabaseServiceKey, {
    auth: {
      autoRefreshToken: true,
      persistSession: false,
      detectSessionInUrl: false
    },
    global: {
      headers: {
        "x-application-name": "Trinetra Exam Engine (service)"
      }
    }
  });
})();
