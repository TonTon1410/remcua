window.db = window.supabase.createClient(
  "https://ngbamnsfntnmjjltqhef.supabase.co",
  "sb_publishable_GpV21ICySa5-RVtLlAENSw_6UpSlsfj",
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true
    }
  }
);
