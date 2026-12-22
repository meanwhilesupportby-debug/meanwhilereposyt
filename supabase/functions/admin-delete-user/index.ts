import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return Response.json({ error: "method_not_allowed" }, { status: 405, headers: cors });
  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) return Response.json({ error: "unauthorized" }, { status: 401, headers: cors });
  const url = Deno.env.get("SUPABASE_URL")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const callerClient = createClient(url, anonKey, { global: { headers: { Authorization: authHeader } } });
  const { data: { user }, error: authError } = await callerClient.auth.getUser();
  if (authError || !user) return Response.json({ error: "unauthorized" }, { status: 401, headers: cors });
  let body: { username?: string };
  try { body = await req.json(); } catch { return Response.json({ error: "invalid_json" }, { status: 400, headers: cors }); }
  const username = (body.username ?? "").trim().replace(/^@/, "").toLowerCase();
  if (!/^[a-z0-9_]{3,24}$/.test(username)) return Response.json({ error: "invalid_username" }, { status: 400, headers: cors });
  const service = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: profile, error: profileError } = await service.from("profiles").select("id,username").eq("username", username).maybeSingle();
  if (profileError || !profile) return Response.json({ error: "username_not_found" }, { status: 404, headers: cors });
  const { data: allowed, error: permissionError } = await callerClient.rpc("admin_can_delete", { target_user_id: profile.id });
  if (permissionError || allowed !== true) return Response.json({ error: "not_authorized_or_protected_user" }, { status: 403, headers: cors });
  const { error: deleteError } = await service.auth.admin.deleteUser(profile.id);
  if (deleteError) return Response.json({ error: "delete_failed" }, { status: 500, headers: cors });
  return Response.json({ success: true, username }, { headers: cors });
});
