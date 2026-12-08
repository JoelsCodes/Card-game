// Supabase Edge Function: delete the caller's account and everything in it.
//
// Removes the caller's photos from storage, then the auth user. The profile, limbs, paths,
// entries, posts, reports, blocks and follows go with it (on delete cascade).
// The caller is whoever's access token is in the Authorization header; nobody can delete
// someone else's account through it.
//
// Deploy:  supabase functions deploy delete-account
import { createClient } from 'npm:@supabase/supabase-js@2';

const BUCKET = 'entry-photos';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('POST only', { status: 405 });
  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !anonKey || !serviceKey) return Response.json({ error: 'not configured' }, { status: 500 });

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return Response.json({ error: 'not signed in' }, { status: 401 });
  const asCaller = createClient(url, anonKey, { auth: { persistSession: false } });
  const { data: who, error: whoError } = await asCaller.auth.getUser(token);
  if (whoError || !who.user) return Response.json({ error: 'not signed in' }, { status: 401 });
  const uid = who.user.id;

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  // Photos live under "<uid>/". List and remove them page by page.
  for (;;) {
    const { data: files, error } = await admin.storage.from(BUCKET).list(uid, { limit: 100 });
    if (error) return Response.json({ error: `could not list photos: ${error.message}` }, { status: 500 });
    if (!files?.length) break;
    const { error: rmError } = await admin.storage.from(BUCKET).remove(files.map((f) => `${uid}/${f.name}`));
    if (rmError) return Response.json({ error: `could not delete photos: ${rmError.message}` }, { status: 500 });
  }

  const { error: delError } = await admin.auth.admin.deleteUser(uid);
  if (delError) return Response.json({ error: `could not delete the account: ${delError.message}` }, { status: 500 });
  return Response.json({ deleted: true });
});
