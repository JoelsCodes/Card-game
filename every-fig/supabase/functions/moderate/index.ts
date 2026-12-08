// Supabase Edge Function: automatic moderation of shared posts.
//
// Checks every post waiting for a check (posts.check_status = 'pending'): the words it shows and
// its one photo, with OpenAI's moderation model, then records the verdict with
// moderation_apply(). Only a passed snapshot ever reaches the feed. If the check cannot run (no
// key, the service is down), posts simply stay pending: nothing unchecked is shown.
//
// Deploy:  supabase functions deploy moderate
//          supabase secrets set OPENAI_API_KEY=...
// Called by the app after something shared changes (any signed-in user may call it; it only
// ever checks what is pending), and on a schedule as a backstop (see README: Sharing).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { decide, moderationInput, whatToCheck, type Snapshot } from './policy.ts';

const BATCH = 25;

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('POST only', { status: 405 });
  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const openaiKey = Deno.env.get('OPENAI_API_KEY');
  if (!url || !serviceKey || !openaiKey) return Response.json({ error: 'not configured' }, { status: 500 });
  const db = createClient(url, serviceKey, { auth: { persistSession: false } });

  const { data: posts, error } = await db
    .from('posts')
    .select('id, content, pending_content')
    .eq('check_status', 'pending')
    .order('updated_at')
    .limit(BATCH);
  if (error) return Response.json({ error: error.message }, { status: 500 });

  const done: { id: string; ok: boolean }[] = [];
  for (const p of posts ?? []) {
    const pending = p.pending_content as Snapshot | null;
    if (!pending) continue;
    const check = whatToCheck(pending, p.content as Snapshot | null);
    let ok = true;
    if (check.text || check.photoPath) {
      let imageUrl: string | null = null;
      if (check.photoPath) {
        const { data: signed, error: se } = await db.storage.from('entry-photos').createSignedUrl(check.photoPath, 300);
        if (se || !signed) continue; // try again next time
        imageUrl = signed.signedUrl;
      }
      const res = await fetch('https://api.openai.com/v1/moderations', {
        method: 'POST',
        headers: { Authorization: `Bearer ${openaiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(moderationInput(check, imageUrl)),
      });
      if (!res.ok) continue; // stays pending: never shown unchecked
      const body = await res.json();
      const verdict = decide(body.results ?? []);
      ok = verdict.ok;
      if (!ok) console.log(`post ${p.id} held back: ${verdict.reasons.join(', ')}`);
    }
    const { error: ae } = await db.rpc('moderation_apply', { p_post: p.id, p_checked: pending, p_ok: ok });
    if (!ae) done.push({ id: p.id, ok });
  }
  return Response.json({ checked: done.length, passed: done.filter((d) => d.ok).length });
});
