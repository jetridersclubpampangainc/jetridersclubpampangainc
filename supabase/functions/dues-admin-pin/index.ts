import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: corsHeaders });

const normalizeCode = (value: unknown) => String(value ?? "").trim().toUpperCase();
const memberEmail = (code: string) => `${code.toLowerCase()}@members.jetriders.club`;
const memberPassword = (code: string, pin: string) => `JRCPI|${code}|${pin}|Secure!`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL") ?? "";
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);

    const token = authHeader.slice(7);
    const callerClient = createClient(url, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false },
    });
    const { data: callerData, error: callerError } = await callerClient.auth.getUser(token);
    if (callerError || !callerData.user) return json({ error: "Unauthorized" }, 401);

    const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
    const { data: callerProfile, error: profileError } = await admin
      .from("dues_profiles")
      .select("role")
      .eq("user_id", callerData.user.id)
      .maybeSingle();
    if (profileError || callerProfile?.role !== "admin") return json({ error: "Admin access required" }, 403);

    const body = await req.json();
    const action = String(body.action ?? "set_pin");
    const code = normalizeCode(body.member_code);
    if (!/^JRCP-[0-9]{3}$/.test(code)) return json({ error: "Invalid member ID" }, 400);

    const { data: member, error: memberError } = await admin
      .from("dues_members")
      .select("member_code,full_name")
      .eq("member_code", code)
      .maybeSingle();
    if (memberError || !member) return json({ error: "Member not found" }, 404);

    const { data: account } = await admin
      .from("dues_accounts")
      .select("user_id")
      .eq("member_code", code)
      .maybeSingle();

    if (action === "disable") {
      if (code === "JRCP-022") return json({ error: "The primary administrator cannot be disabled here" }, 400);
      await admin.from("dues_accounts").update({ login_enabled: false }).eq("member_code", code);
      return json({ ok: true, member_code: code, login_enabled: false });
    }

    if (action !== "set_pin") return json({ error: "Unknown action" }, 400);
    const pin = String(body.pin ?? "").trim();
    if (!/^[0-9]{6}$/.test(pin)) return json({ error: "PIN must be exactly 6 digits" }, 400);
    if (/^(\d)\1{5}$/.test(pin) || ["123456", "654321", "000000"].includes(pin)) {
      return json({ error: "Please choose a less predictable PIN" }, 400);
    }

    const email = memberEmail(code);
    const password = memberPassword(code, pin);
    let userId = account?.user_id as string | null;

    if (userId) {
      const { error } = await admin.auth.admin.updateUserById(userId, {
        password,
        email_confirm: true,
      });
      if (error) throw error;
    } else {
      const { data: listed, error: listError } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
      if (listError) throw listError;
      const existing = listed.users.find((user) => user.email?.toLowerCase() === email.toLowerCase());
      if (existing) {
        userId = existing.id;
        const { error } = await admin.auth.admin.updateUserById(userId, { password, email_confirm: true });
        if (error) throw error;
      } else {
        const { data: created, error } = await admin.auth.admin.createUser({
          email,
          password,
          email_confirm: true,
        });
        if (error || !created.user) throw error ?? new Error("Unable to create member login");
        userId = created.user.id;
      }
    }

    const role = code === "JRCP-002" ? "treasurer" : "member";
    const { error: profileUpsertError } = await admin.from("dues_profiles").upsert({
      user_id: userId,
      member_code: code,
      role,
      display_name: member.full_name,
    }, { onConflict: "user_id" });
    if (profileUpsertError) throw profileUpsertError;

    const { error: accountError } = await admin.from("dues_accounts").upsert({
      member_code: code,
      user_id: userId,
      login_enabled: true,
      must_change_pin: false,
      pin_changed_at: new Date().toISOString(),
    }, { onConflict: "member_code" });
    if (accountError) throw accountError;

    await admin.from("dues_pin_reset_requests")
      .update({ status: "resolved", resolved_at: new Date().toISOString(), resolved_by: callerData.user.id })
      .eq("member_code", code)
      .eq("status", "pending");

    return json({ ok: true, member_code: code, role, login_enabled: true });
  } catch (error) {
    console.error(error);
    return json({ error: error instanceof Error ? error.message : "Unexpected error" }, 400);
  }
});

