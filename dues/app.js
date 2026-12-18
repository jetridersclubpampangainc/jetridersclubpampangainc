(() => {
  "use strict";

  const SUPABASE_URL = "https://hwtkplolyunhuhjdqacb.supabase.co";
  const SUPABASE_KEY = "sb_publishable_h6Z7EK1Axb8cdH9lVxZsgw_-BEPyEXY";
  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const phDate = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const phMonth = () => phDate().slice(0, 7);
  const money = (value) => new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" }).format(Number(value || 0));
  const dateText = (value) => value ? new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", year: "numeric", month: "short", day: "numeric" }).format(new Date(`${String(value).slice(0, 10)}T00:00:00+08:00`)) : "—";
  const esc = (value) => String(value ?? "").replace(/[&<>'"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" }[char]));
  const cap = (value) => String(value || "").replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase());
  const paymentPlanLabel = (value) => value === "annual" ? "Annual ₱2,000/year" : value === "monthly" ? "Monthly ₱200/month (₱2,400/year)" : "No plan selected / No automatic arrears";
  const memberEmail = (code) => `jojopolicarpio365+${code.toLowerCase()}@gmail.com`;
  const memberPassword = (code, pin) => `JRCPI|${code}|${pin}|Secure!`;
  const isStaff = () => ["admin", "treasurer"].includes(state.profile?.role);
  const isAdmin = () => state.profile?.role === "admin";
  const ownCode = () => state.profile?.member_code;
  const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const OFFICIAL_SIGNATURE_ROLES = ["president", "treasurer", "corporate_secretary"];
  const signatoryLabel = (role) => ({ president: "President", treasurer: "Treasurer", corporate_secretary: "Corporate Secretary" }[role] || cap(role));

  const state = { user: null, profile: null, members: [], payments: [], expenses: [], cash: [], channels: [], accounts: [], resetRequests: [], signatures: [], signatureUrls: {}, fundBalances: { cash_on_hand: 0, bank: 0, gcash: 0 } };
  let toastTimer;
  let recoveryMode = false;

  function notify(message, type = "success") {
    const el = $("#toast");
    el.textContent = message;
    el.className = `toast show ${type}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.className = "toast", 3500);
  }

  function normalizeCode(value) {
    const digits = String(value || "").toUpperCase().replace(/[^0-9]/g, "").slice(-3);
    return digits ? `JRCP-${digits.padStart(3, "0")}` : "";
  }

  function statusBadge(status) {
    return `<span class="badge ${status === "inactive" ? "inactive" : ""}">${esc(cap(status))}</span>`;
  }

  function roleBadge(role) {
    return `<span class="badge ${esc(role)}">${esc(cap(role))}</span>`;
  }

  function table(headers, rows, empty = "No records yet.") {
    if (!rows.length) return `<div class="empty">${esc(empty)}</div>`;
    return `<table><thead><tr>${headers.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table>`;
  }

  function signatureRecord(role) {
    return state.signatures.find((item) => item.role === role) || {
      role,
      display_name: ({ president: "EDWIN R. DAVID", treasurer: "ARLENE C. PINEDA", corporate_secretary: "JOJO L. POLICARPIO", admin: "JOJO L. POLICARPIO" }[role] || cap(role)),
      member_code: null,
      storage_path: null,
    };
  }

  function ownSignatureRoles() {
    return state.signatures.filter((item) => OFFICIAL_SIGNATURE_ROLES.includes(item.role) && item.member_code === ownCode());
  }

  function officialSignature(role, label) {
    const record = signatureRecord(role), url = state.signatureUrls[role];
    return `<div class="signature-cell"><div class="signature-space">${url ? `<img class="signature-image" src="${esc(url)}" alt="${esc(cap(role))} signature">` : ""}</div><div class="signature-line"><strong>${esc(record.display_name)}</strong><br><small>${esc(label)}</small></div></div>`;
  }

  function blankSignature(name, label) {
    return `<div class="signature-cell"><div class="signature-space"></div><div class="signature-line"><strong>${esc(name)}</strong><br><small>${esc(label)}</small></div></div>`;
  }

  async function loadSignatureUrls() {
    state.signatureUrls = {};
    await Promise.all(state.signatures.filter((item) => item.storage_path).map(async (item) => {
      const { data, error } = await sb.storage.from("dues-signatures").createSignedUrl(item.storage_path, 14400);
      if (!error && data?.signedUrl) state.signatureUrls[item.role] = `${data.signedUrl}&v=${encodeURIComponent(item.updated_at || "")}`;
    }));
  }

  async function waitForImages(root = document) {
    const pending = [...root.querySelectorAll("img")].filter((img) => !img.complete);
    await Promise.all(pending.map((img) => new Promise((resolve) => {
      const done = () => resolve();
      img.addEventListener("load", done, { once: true });
      img.addEventListener("error", done, { once: true });
      setTimeout(done, 3000);
    })));
  }

  async function saveSignature(event, role) {
    const input = event.target, file = input.files?.[0], signature = signatureRecord(role);
    if (!file || !OFFICIAL_SIGNATURE_ROLES.includes(role) || signature.member_code !== ownCode()) return notify("Only the assigned officer can upload this signature.", "error");
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      input.value = "";
      return notify("Use a PNG, JPG, or WebP signature image.", "error");
    }
    if (file.size > 2 * 1024 * 1024) {
      input.value = "";
      return notify("Signature image must be 2 MB or smaller.", "error");
    }
    input.disabled = true;
    notify("Uploading official signature...");
    const path = `${role}/${ownCode()}/signature`;
    const { error: uploadError } = await sb.storage.from("dues-signatures").upload(path, file, { upsert: true, contentType: file.type, cacheControl: "60" });
    if (uploadError) {
      input.disabled = false;
      input.value = "";
      return notify(uploadError.message, "error");
    }
    const { data, error } = await sb.from("dues_signatures").update({ storage_path: path, updated_by: state.user.id }).eq("role", role).eq("member_code", ownCode()).select().single();
    input.disabled = false;
    input.value = "";
    if (error) return notify(error.message, "error");
    state.signatures = state.signatures.filter((item) => item.role !== role).concat(data);
    await loadSignatureUrls();
    renderAll();
    notify("Signature saved and added to printable documents.");
  }

  function dueAmount(member, year, cutoffMonth = 12) {
    if (!member || member.payment_plan === "optional") return 0;
    const start = String(member.plan_start_date || "2026-01-01").split("-").map(Number);
    const startYear = start[0] || 2026;
    const startMonth = start[1] || 1;
    if (year < startYear) return 0;
    if (member.payment_plan === "annual") return 2000;
    const fromMonth = year === startYear ? startMonth : 1;
    return Math.max(0, cutoffMonth - fromMonth + 1) * 200;
  }

  function duesPaid(memberCode, year) {
    return state.payments.filter((p) => p.member_code === memberCode && Number(p.dues_year) === Number(year) && ["monthly", "annual"].includes(p.payment_type)).reduce((sum, p) => sum + Number(p.amount), 0);
  }

  function memberBalance(member, year, month) {
    return Math.max(0, dueAmount(member, year, month) - duesPaid(member.member_code, year));
  }

  function accountBalances() {
    return {
      cash_on_hand: Number(state.fundBalances?.cash_on_hand || 0),
      bank: Number(state.fundBalances?.bank || 0),
      gcash: Number(state.fundBalances?.gcash || 0),
    };
  }

  async function signInMember(event) {
    event.preventDefault();
    const code = normalizeCode($("#loginMemberCode").value);
    const pin = $("#loginPin").value.trim();
    if (!/^JRCP-[0-9]{3}$/.test(code) || !/^[0-9]{6}$/.test(pin)) return notify("Enter a valid Member ID and 6-digit PIN.", "error");
    setLoginBusy(true);
    const { data, error } = await sb.auth.signInWithPassword({ email: memberEmail(code), password: memberPassword(code, pin) });
    setLoginBusy(false);
    if (error) return notify("Invalid ID/PIN or login is not yet enabled. Contact the admin.", "error");
    await startSession(data.user);
  }

  async function signInStaff(event) {
    event.preventDefault();
    setLoginBusy(true);
    const { data, error } = await sb.auth.signInWithPassword({ email: $("#loginEmail").value.trim(), password: $("#loginPassword").value });
    setLoginBusy(false);
    if (error) return notify(error.message, "error");
    await startSession(data.user);
  }

  function setLoginBusy(busy) {
    $$("#loginScreen button").forEach((button) => button.disabled = busy);
  }

  async function startSession(user) {
    try {
      state.user = user;
      const { data: profile, error } = await sb.from("dues_profiles").select("*").eq("user_id", user.id).maybeSingle();
      if (error || !profile) throw new Error("This account is not authorized for the Dues Portal.");
      state.profile = profile;
      if (sessionStorage.getItem(`dues-login-${user.id}`) !== "1") {
        await sb.rpc("dues_record_login");
        sessionStorage.setItem(`dues-login-${user.id}`, "1");
      }
      $("#loginScreen").classList.add("hidden");
      $("#appShell").classList.remove("hidden");
      $("#sessionName").textContent = profile.display_name;
      $("#roleBadge").textContent = cap(profile.role);
      $("#roleBadge").className = `badge ${profile.role}`;
      $$('[data-staff]').forEach((el) => el.classList.toggle("hidden", !isStaff()));
      $$('[data-admin]').forEach((el) => el.classList.toggle("hidden", !isAdmin()));
      await loadData();
      showView("dashboard");
    } catch (error) {
      await sb.auth.signOut();
      notify(error.message, "error");
    }
  }

  async function loadData() {
    const basic = await Promise.all([
      sb.from("dues_members").select("*").order("member_code"),
      sb.from("dues_payments").select("*").order("paid_at", { ascending: false }).order("created_at", { ascending: false }),
      sb.from("dues_payment_channels").select("*").eq("active", true).order("id"),
      sb.from("dues_signatures").select("*").order("role"),
    ]);
    basic.forEach((result) => { if (result.error) throw result.error; });
    [state.members, state.payments, state.channels, state.signatures] = basic.map((result) => result.data || []);
    await loadSignatureUrls();

    const finance = await Promise.all([
      sb.from("dues_expenses").select("*").order("spent_at", { ascending: false }),
      sb.from("dues_cash_entries").select("*").order("entry_date", { ascending: false }),
      sb.rpc("dues_get_fund_balances"),
    ]);
    finance.forEach((result) => { if (result.error) throw result.error; });
    [state.expenses, state.cash] = finance.slice(0, 2).map((result) => result.data || []);
    state.fundBalances = finance[2].data?.[0] || { cash_on_hand: 0, bank: 0, gcash: 0 };

    if (isStaff()) {
      const { data: accounts, error: accountsError } = await sb.from("dues_accounts").select("*").order("member_code");
      if (accountsError) throw accountsError;
      state.accounts = accounts || [];
      if (isAdmin()) {
        const { data, error } = await sb.from("dues_pin_reset_requests").select("*").order("requested_at", { ascending: false });
        if (error) throw error;
        state.resetRequests = data || [];
      } else {
        state.resetRequests = [];
      }
    } else {
      state.accounts = [];
      state.resetRequests = [];
    }
    populateSelects();
    renderAll();
  }

  function populateSelects() {
    const options = state.members.map((m) => `<option value="${m.member_code}">${m.member_code} — ${esc(m.full_name)}</option>`).join("");
    ["paymentMember", "pinMember", "signatoryPresident", "signatoryTreasurer", "signatoryCorporateSecretary"].forEach((id) => { const el = $(`#${id}`); if (el) el.innerHTML = options; });
    const report = $("#reportMember");
    report.innerHTML = isStaff() ? `<option value="all">All Members / Monthly Summary</option>${options}` : options;
    if (!isStaff()) report.value = ownCode();
  }

  function renderAll() {
    renderDashboard(); renderProfile(); renderMembers(); renderPayments(); renderFunds(); renderExpenses(); renderReport(); renderSecurity();
  }

  function renderDashboard() {
    const now = phDate().split("-").map(Number), year = now[0], month = now[1], ym = phMonth();
    if (isStaff()) {
      const collection = state.payments.filter((p) => String(p.paid_at).startsWith(ym)).reduce((s, p) => s + Number(p.amount), 0);
      const expense = state.expenses.filter((e) => String(e.spent_at).startsWith(ym)).reduce((s, e) => s + Number(e.amount), 0);
      const arrears = state.members.reduce((s, m) => s + memberBalance(m, year, month), 0);
      const balances = accountBalances(), totalFund = Object.values(balances).reduce((a, b) => a + b, 0);
      const logins = state.accounts.reduce((s, a) => s + Number(a.login_count), 0);
      $("#dashboardCards").innerHTML = [
        ["Members", state.members.length, "green", `${state.members.filter((m) => m.member_status === "active").length} active`],
        ["Collection this month", money(collection), "green", ym],
        ["Expenses this month", money(expense), "red", ym],
        ["Total arrears", money(arrears), "gold", `as of ${months[month - 1]} ${year}`],
        ["Total funds", money(totalFund), "gold", "cash + bank + GCash"],
        ["Login counter", logins.toLocaleString(), "", `${state.accounts.filter((a) => a.login_count > 0).length} member accounts used`],
      ].map(([label, value, cls, note]) => `<div class="stat-card ${cls}"><span>${label}</span><strong>${value}</strong><small>${note}</small></div>`).join("");
      $("#dashboardSideTitle").textContent = "Fund Balances";
      $("#dashboardSide").innerHTML = Object.entries(balances).map(([key, value]) => `<div class="info-item"><span>${cap(key)}</span><strong class="money ${value < 0 ? "negative" : "positive"}">${money(value)}</strong></div>`).join("");
    } else {
      const member = state.members[0], due = dueAmount(member, year, month), paid = duesPaid(member?.member_code, year), balance = Math.max(0, due - paid);
      $("#dashboardCards").innerHTML = [
        ["Member ID", member?.member_code || "—", "green", member?.full_name || ""],
        ["Status", cap(member?.member_status), "", paymentPlanLabel(member?.payment_plan)],
        ["Due this year", money(due), "gold", `${months[month - 1]} ${year}`],
        ["Dues paid", money(paid), "green", String(year)],
        ["Balance", money(balance), balance ? "red" : "green", balance ? "Please settle with Treasurer" : "Paid / no balance"],
      ].map(([label, value, cls, note]) => `<div class="stat-card ${cls}"><span>${label}</span><strong>${value}</strong><small>${esc(note)}</small></div>`).join("");
      $("#dashboardSideTitle").textContent = "Payment Channels";
      $("#dashboardSide").innerHTML = channelsHtml();
    }
    const latest = state.payments.slice(0, 6).map((p) => {
      const m = state.members.find((x) => x.member_code === p.member_code);
      return `<tr><td>${dateText(p.paid_at)}</td><td>${esc(m?.full_name || p.member_code)}</td><td>${cap(p.payment_type)}</td><td class="money positive">${money(p.amount)}</td></tr>`;
    });
    $("#latestPayments").innerHTML = table(["Date", "Member", "Type", "Amount"], latest, "No payments recorded yet.");
  }

  function channelsHtml() {
    return state.channels.map((c) => `<div class="channel"><strong>${esc(c.label)}</strong><div>${esc(c.account_name)}</div><div class="money">${esc(c.account_number)}</div></div>`).join("") || `<div class="empty">No active payment channel.</div>`;
  }

  function renderProfile() {
    const member = state.members.find((m) => m.member_code === ownCode()) || state.members[0];
    if (!member) return $("#myProfile").innerHTML = `<div class="panel empty">Profile not found.</div>`;
    const year = Number(phDate().slice(0, 4)), month = Number(phDate().slice(5, 7));
    const history = state.payments.filter((p) => p.member_code === member.member_code).map((p) => `<tr><td>${dateText(p.paid_at)}</td><td>${cap(p.payment_type)}</td><td>${p.coverage_month ? months[p.coverage_month - 1] : "—"}</td><td>${cap(p.payment_method)}</td><td>${esc(p.reference_no || "—")}</td><td class="money positive">${money(p.amount)}</td><td><button class="btn primary small" onclick="portal.printPaymentReceipt('${p.id}')">Print</button></td></tr>`);

    const info = [
      ["Member ID", member.member_code], ["Date Joined", dateText(member.date_joined)], ["Position", member.position], ["Status", cap(member.member_status)],
      ["Payment Plan", paymentPlanLabel(member.payment_plan)],
      ["Current Balance", money(memberBalance(member, year, month))], ["Contact", member.contact_number || "—"], ["Email", member.email || "—"],
      ["Address", member.address || "—"], ["Birthday", dateText(member.birth_date)], ["Blood Type", member.blood_type || "—"], ["Motorcycle", member.motorcycle || "—"],
      ["Displacement", member.displacement_cc ? `${member.displacement_cc} cc` : "—"], ["Plate Number", member.plate_number || "—"], ["Emergency Contact", member.emergency_contact_name || "—"], ["Emergency Number", member.emergency_contact_number || "—"]
    ];
    const signaturePanels = ownSignatureRoles().map((signature) => {
      const signatureUrl = state.signatureUrls[signature.role];
      return `<article class="panel no-print"><h3>${esc(signatoryLabel(signature.role))} Signature</h3><p class="muted">Your signature will appear only on the official reports assigned to this office.</p><div class="signature-manager"><div class="signature-preview">${signatureUrl ? `<img src="${esc(signatureUrl)}" alt="Saved ${esc(signatoryLabel(signature.role))} signature">` : `<span>No signature uploaded</span>`}</div><div><strong>${esc(signature.display_name)}</strong><p class="muted">${esc(signatoryLabel(signature.role))} • PNG, JPG, or WebP • Maximum 2 MB</p><label class="btn primary signature-upload">${signatureUrl ? "Replace Signature" : "Insert Signature"}<input type="file" accept="image/png,image/jpeg,image/webp" onchange="portal.saveSignature(event, '${esc(signature.role)}')"></label></div></div></article>`;
    }).join("");
    $("#myProfile").innerHTML = `<article class="panel"><div class="profile-head"><img class="profile-photo" src="../${esc(member.photo_path || "logo.jpg")}" onerror="this.src='../logo.jpg'" alt=""><div><h3>${esc(member.full_name)}</h3><div>${statusBadge(member.member_status)} ${roleBadge(state.profile.role)}</div></div></div><div class="info-grid">${info.map(([k, v]) => `<div class="info-item"><span>${k}</span><strong>${esc(v)}</strong></div>`).join("")}</div></article>${signaturePanels}<article class="panel"><h3>Payment History</h3><div class="table-wrap">${table(["Date", "Type", "Coverage", "Method", "Receipt No.", "Amount", "Receipt"], history, "No payment history yet.")}</div></article><article class="panel"><h3>Official Payment Channels</h3>${channelsHtml()}</article>`;
  }

  function renderMembers() {
    if (!isStaff()) return;
    const q = $("#memberSearch").value.trim().toLowerCase(), filter = $("#memberStatusFilter").value;
    const showLogin = isAdmin();
    const rows = state.members.filter((m) => (!q || `${m.member_code} ${m.full_name}`.toLowerCase().includes(q)) && (!filter || m.member_status === filter)).map((m) => {
      const balance = memberBalance(m, Number(phDate().slice(0, 4)), Number(phDate().slice(5, 7)));
      const account = state.accounts.find((a) => a.member_code === m.member_code);
      const request = state.resetRequests.find((r) => r.member_code === m.member_code && r.status === "pending");
      const loginStatus = request
        ? `<span class="badge inactive">Reset Requested</span><br><small>${dateText(request.requested_at)}</small>`
        : account?.login_enabled
          ? `<span class="badge">PIN Active</span>`
          : `<span class="badge inactive">PIN Not Set</span>`;
      const loginCells = showLogin ? `<td><strong>${m.member_code}</strong></td><td>${loginStatus}</td>` : "";
      const pinAction = showLogin ? `<button class="btn ghost small" onclick="portal.preparePin('${m.member_code}')">${account?.login_enabled ? "Reset PIN" : "Set PIN"}</button>` : "";
      return `<tr><td><strong>${m.member_code}</strong></td><td>${esc(m.full_name)}</td><td>${esc(m.position)}</td><td>${statusBadge(m.member_status)}</td><td>${esc(paymentPlanLabel(m.payment_plan))}</td><td class="money ${balance ? "negative" : "positive"}">${money(balance)}</td>${loginCells}<td><div class="cell-actions"><button class="btn ghost small" onclick="portal.editMember('${m.member_code}')">Edit</button><button class="btn ghost small" onclick="portal.memberReport('${m.member_code}')">SOA</button>${pinAction}</div></td></tr>`;
    });
    const headers = ["ID", "Name", "Position", "Status", "Plan", "Balance"];
    if (showLogin) headers.push("Username", "PIN / Login");
    headers.push("Action");
    $("#membersTable").innerHTML = table(headers, rows);
  }

  function renderPayments() {
    if (!isStaff()) return;
    const q = $("#paymentSearch").value.trim().toLowerCase(), ym = $("#paymentFilterMonth").value;
    const rows = state.payments
      .filter((p) => (!ym || String(p.paid_at).startsWith(ym)) && (!q || `${p.member_code} ${p.reference_no || ""} ${p.notes || ""} ${state.members.find((m) => m.member_code === p.member_code)?.full_name || ""}`.toLowerCase().includes(q)))
      .map((p, index) => `<tr><td><strong>${index + 1}</strong></td><td>${dateText(p.paid_at)}</td><td>${p.member_code}<br><small>${esc(state.members.find((m) => m.member_code === p.member_code)?.full_name || "")}</small></td><td>${cap(p.payment_type)}${p.coverage_month ? `<br><small>${months[p.coverage_month - 1]} ${p.dues_year}</small>` : ""}</td><td>${cap(p.payment_method)}</td><td>${esc(p.reference_no || "—")}</td><td class="money positive">${money(p.amount)}</td><td><div class="cell-actions"><button class="btn primary small" onclick="portal.printPaymentReceipt('${p.id}')">Print Receipt</button><button class="btn ghost small" onclick="portal.editPayment('${p.id}')">Edit</button><button class="btn danger small" onclick="portal.deletePayment('${p.id}')">Delete</button></div></td></tr>`);
    $("#paymentsTable").innerHTML = table(["No.", "Date", "Member", "Coverage", "Method", "Receipt No.", "Amount", "Action"], rows);
  }

  function renderFunds() {
    const balances = accountBalances();
    $("#fundCards").innerHTML = Object.entries(balances).map(([key, value]) => `<div class="stat-card ${value < 0 ? "red" : "green"}"><span>${cap(key)}</span><strong>${money(value)}</strong><small>live ledger balance</small></div>`).join("") + `<div class="stat-card gold"><span>Total Funds</span><strong>${money(Object.values(balances).reduce((a, b) => a + b, 0))}</strong><small>all accounts</small></div>`;
    const editable = isStaff();
    const rows = state.cash.map((e) => `<tr><td>${dateText(e.entry_date)}</td><td>${cap(e.account)}</td><td>${cap(e.entry_type)}</td><td>${esc(e.description)}</td><td>${esc(e.reference_no || "—")}</td><td class="money ${["opening", "deposit", "adjustment_in", "transfer_in"].includes(e.entry_type) ? "positive" : "negative"}">${money(e.amount)}</td>${editable ? `<td><div class="cell-actions"><button class="btn ghost small" onclick="portal.editCash('${e.id}')">Edit</button><button class="btn danger small" onclick="portal.deleteCash('${e.id}')">Delete</button></div></td>` : ""}</tr>`);
    const headers = ["Date", "Account", "Type", "Description", "Reference", "Amount"];
    if (editable) headers.push("Action");
    $("#cashTable").innerHTML = table(headers, rows, "No manual cash or bank entries yet.");
  }

  function selectedExpensePeriod() {
    const mode = $("#expensePeriod").value;
    const month = $("#expenseFilterMonth").value || phMonth();
    const year = String($("#expenseFilterYear").value || month.slice(0, 4) || phDate().slice(0, 4));
    const entries = state.expenses.filter((e) => mode === "year"
      ? String(e.spent_at).startsWith(`${year}-`)
      : String(e.spent_at).startsWith(month));
    const monthNumber = Number(month.slice(5, 7));
    const label = mode === "year" ? `Whole Year ${year}` : `${months[monthNumber - 1] || month} ${month.slice(0, 4)}`;
    return { mode, month, year, entries, label };
  }

  function renderExpenses() {
    const { mode, entries, label } = selectedExpensePeriod();
    $("#expenseMonthWrap").classList.toggle("hidden", mode === "year");
    $("#expenseYearWrap").classList.toggle("hidden", mode !== "year");
    const editable = isStaff();
    const rows = entries.map((e, index) => {
      const staffActions = editable ? `<button class="btn ghost small" onclick="portal.editExpense('${e.id}')">Edit</button><button class="btn danger small" onclick="portal.deleteExpense('${e.id}')">Delete</button>` : "";
      return `<tr><td><strong>${index + 1}</strong></td><td>${dateText(e.spent_at)}</td><td>${esc(e.category)}</td><td>${esc(e.description)}${e.notes ? `<br><small>${esc(e.notes)}</small>` : ""}</td><td>${cap(e.source_account)}</td><td>${esc(e.reference_no || "—")}</td><td class="money negative">${money(e.amount)}</td><td><div class="cell-actions"><button class="btn primary small" onclick="portal.printExpenseVoucher('${e.id}')">Print Voucher</button>${staffActions}</div></td></tr>`;
    });
    const total = entries.reduce((sum, e) => sum + Number(e.amount), 0);
    $("#expenseSummary").innerHTML = `<div><span>Report Period</span><strong>${esc(label)}</strong></div><div><span>Expense Entries</span><strong>${entries.length.toLocaleString()}</strong></div><div><span>Total Expenses</span><strong class="negative">${money(total)}</strong></div>`;
    $("#expensesTable").innerHTML = table(["No.", "Date", "Category", "Description", "Source", "Voucher No.", "Amount", "Action"], rows, "No expenses recorded for this period.");
  }

  function renderExpensePrintReport() {
    const { entries, label } = selectedExpensePeriod();
    const total = entries.reduce((sum, e) => sum + Number(e.amount), 0);
    const sourceTotal = (source) => entries.filter((e) => e.source_account === source).reduce((sum, e) => sum + Number(e.amount), 0);
    const rows = entries.map((e, index) => `<tr><td>${index + 1}</td><td>${dateText(e.spent_at)}</td><td>${esc(e.category)}</td><td>${esc(e.description)}${e.notes ? `<br><small>${esc(e.notes)}</small>` : ""}</td><td>${cap(e.source_account)}</td><td>${esc(e.reference_no || "—")}</td><td class="money">${money(e.amount)}</td></tr>`);
    $("#expensePrintReport").innerHTML = `<div class="report-header"><p>JETRIDERS CLUB PAMPANGA INC.</p><h2>Expense Report</h2><p>${esc(label)}</p></div><div class="report-summary"><div><span>Total Expenses</span><strong>${money(total)}</strong></div><div><span>Transactions</span><strong>${entries.length.toLocaleString()}</strong></div><div><span>Cash on Hand</span><strong>${money(sourceTotal("cash_on_hand"))}</strong></div><div><span>Cash in Bank</span><strong>${money(sourceTotal("bank"))}</strong></div><div><span>GCash</span><strong>${money(sourceTotal("gcash"))}</strong></div></div><h3>Expense Details</h3><div class="table-wrap">${table(["No.", "Date", "Category", "Description", "Source", "Reference", "Amount"], rows, "No expenses recorded for this period.")}</div><div class="signature-grid three">${officialSignature("treasurer", "Prepared by / Treasurer")}${officialSignature("corporate_secretary", "Certified by / Corporate Secretary")}${officialSignature("president", "Approved by / President")}</div>`;
  }

  async function printExpenses() {
    renderExpensePrintReport();
    document.body.classList.remove("print-transaction");
    document.body.classList.add("print-expenses");
    await waitForImages($("#expensePrintReport"));
    window.addEventListener("afterprint", () => document.body.classList.remove("print-expenses"), { once: true });
    window.print();
  }

  async function printTransaction(html) {
    document.body.classList.remove("print-expenses");
    $("#transactionPrint").innerHTML = html;
    document.body.classList.add("print-transaction");
    await waitForImages($("#transactionPrint"));
    window.addEventListener("afterprint", () => document.body.classList.remove("print-transaction"), { once: true });
    window.print();
  }

  function printPaymentReceipt(id) {
    const payment = state.payments.find((p) => p.id === id);
    if (!payment) return notify("Payment record not found.", "error");
    if (!isStaff() && payment.member_code !== ownCode()) return notify("You can only print your own receipt.", "error");
    const member = state.members.find((m) => m.member_code === payment.member_code);
    const coverage = payment.coverage_month ? `${months[payment.coverage_month - 1]} ${payment.dues_year}` : payment.payment_type === "annual" ? `Whole Year ${payment.dues_year}` : "Not specified";
    const title = payment.payment_type === "membership_fee" ? "Membership Fee Receipt" : payment.payment_type === "donation" ? "Donation Receipt" : "Monthly Dues Receipt";
    printTransaction(`<div class="report-header"><p>JETRIDERS CLUB PAMPANGA INC.</p><h2>${title}</h2><p>Receipt No. <strong>${esc(payment.reference_no || "Pending")}</strong></p></div><div class="receipt-amount"><span>Amount Received</span><strong>${money(payment.amount)}</strong></div><div class="info-grid receipt-details"><div class="info-item"><span>Payment Date</span><strong>${dateText(payment.paid_at)}</strong></div><div class="info-item"><span>Member ID</span><strong>${esc(payment.member_code)}</strong></div><div class="info-item"><span>Received From</span><strong>${esc(member?.full_name || payment.member_code)}</strong></div><div class="info-item"><span>Payment Type</span><strong>${esc(cap(payment.payment_type))}</strong></div><div class="info-item"><span>Coverage</span><strong>${esc(coverage)}</strong></div><div class="info-item"><span>Payment Method</span><strong>${esc(cap(payment.payment_method))}</strong></div><div class="info-item"><span>Destination</span><strong>${esc(cap(payment.destination_account))}</strong></div><div class="info-item"><span>Reference / Receipt</span><strong>${esc(payment.reference_no || "—")}</strong></div></div>${payment.notes ? `<div class="receipt-notes"><strong>Notes:</strong> ${esc(payment.notes)}</div>` : ""}<p class="system-note">This is a system-generated receipt from the JETRIDERS Dues Portal.</p><div class="signature-grid">${officialSignature("treasurer", "Treasurer / Received by")}${blankSignature(member?.full_name || "Member", "Member")}</div>`);
  }

  function printExpenseVoucher(id) {
    const expense = state.expenses.find((e) => e.id === id);
    if (!expense) return notify("Expense record not found.", "error");
    printTransaction(`<div class="report-header"><p>JETRIDERS CLUB PAMPANGA INC.</p><h2>Expense Voucher</h2><p>Voucher No. <strong>${esc(expense.reference_no || "Pending")}</strong></p></div><div class="receipt-amount expense"><span>Amount Disbursed</span><strong>${money(expense.amount)}</strong></div><div class="info-grid receipt-details"><div class="info-item"><span>Expense Date</span><strong>${dateText(expense.spent_at)}</strong></div><div class="info-item"><span>Category</span><strong>${esc(expense.category)}</strong></div><div class="info-item"><span>Description</span><strong>${esc(expense.description)}</strong></div><div class="info-item"><span>Source Account</span><strong>${esc(cap(expense.source_account))}</strong></div><div class="info-item"><span>Reference / Voucher</span><strong>${esc(expense.reference_no || "—")}</strong></div></div>${expense.notes ? `<div class="receipt-notes"><strong>Notes:</strong> ${esc(expense.notes)}</div>` : ""}<p class="system-note">This is a system-generated expense voucher from the JETRIDERS Dues Portal.</p><div class="signature-grid three">${officialSignature("treasurer", "Prepared by / Treasurer")}${officialSignature("corporate_secretary", "Certified / Recorded by")}${officialSignature("president", "Approved by / President")}</div>`);
  }

  function renderReport() {
    const ym = $("#reportMonth").value || phMonth(), [year, month] = ym.split("-").map(Number);
    const selected = isStaff() ? $("#reportMember").value : ownCode();
    if (selected && selected !== "all") return renderMemberReport(selected, year, month);
    const collection = state.payments.filter((p) => String(p.paid_at).startsWith(ym)).reduce((s, p) => s + Number(p.amount), 0);
    const expenses = state.expenses.filter((e) => String(e.spent_at).startsWith(ym)).reduce((s, e) => s + Number(e.amount), 0);
    const arrears = state.members.map((m) => ({ m, balance: memberBalance(m, year, month) })).filter((x) => x.balance > 0);
    const balances = accountBalances();
    const rows = arrears.map(({ m, balance }) => `<tr><td>${m.member_code}</td><td>${esc(m.full_name)}</td><td>${statusBadge(m.member_status)}</td><td>${esc(paymentPlanLabel(m.payment_plan))}</td><td class="money">${money(duesPaid(m.member_code, year))}</td><td class="money negative">${money(balance)}</td></tr>`);
    const statuses = ["active", "inactive", "provisionary", "honorary"].map((s) => `${cap(s)}: ${state.members.filter((m) => m.member_status === s).length}`).join(" • ");
    $("#printReport").innerHTML = `<div class="report-header"><p>JETRIDERS CLUB PAMPANGA INC.</p><h2>Monthly Dues & Financial Report</h2><p>${months[month - 1]} ${year}</p></div><div class="report-summary"><div><span>Total Collection</span><strong>${money(collection)}</strong></div><div><span>Total Expenses</span><strong>${money(expenses)}</strong></div><div><span>Net This Month</span><strong>${money(collection - expenses)}</strong></div><div><span>Total Arrears</span><strong>${money(arrears.reduce((s, x) => s + x.balance, 0))}</strong></div><div><span>Cash on Hand</span><strong>${money(balances.cash_on_hand)}</strong></div><div><span>Cash in Bank</span><strong>${money(balances.bank)}</strong></div><div><span>GCash</span><strong>${money(balances.gcash)}</strong></div></div><p><strong>Member status:</strong> ${statuses}</p><h3>Members with Arrears</h3><div class="table-wrap">${table(["ID", "Member", "Status", "Plan", "Paid", "Arrears"], rows, "No arrears for this period.")}</div><div class="signature-grid three">${officialSignature("treasurer", "Prepared by / Treasurer")}${officialSignature("corporate_secretary", "Certified by / Corporate Secretary")}${officialSignature("president", "Approved by / President")}</div>`;
  }

  function renderMemberReport(code, year, month) {
    const member = state.members.find((m) => m.member_code === code);
    if (!member) return;
    const payments = state.payments.filter((p) => p.member_code === code && Number(p.dues_year) === year);
    const rows = payments.map((p) => `<tr><td>${dateText(p.paid_at)}</td><td>${cap(p.payment_type)}</td><td>${p.coverage_month ? months[p.coverage_month - 1] : "—"}</td><td>${cap(p.payment_method)}</td><td>${esc(p.reference_no || "—")}</td><td class="money">${money(p.amount)}</td></tr>`);
    const due = dueAmount(member, year, month), paid = duesPaid(code, year), balance = Math.max(0, due - paid);
    $("#printReport").innerHTML = `<div class="report-header"><p>JETRIDERS CLUB PAMPANGA INC.</p><h2>Member Statement of Account</h2><p>As of ${months[month - 1]} ${year}</p></div><div class="profile-head"><img class="profile-photo" src="../${esc(member.photo_path || "logo.jpg")}" onerror="this.src='../logo.jpg'" alt=""><div><h3>${esc(member.full_name)}</h3><p>${member.member_code} • ${esc(member.position)}</p>${statusBadge(member.member_status)}</div></div><div class="report-summary"><div><span>Payment Plan</span><strong>${esc(paymentPlanLabel(member.payment_plan))}</strong></div><div><span>Amount Due</span><strong>${money(due)}</strong></div><div><span>Dues Paid</span><strong>${money(paid)}</strong></div><div><span>Balance</span><strong>${money(balance)}</strong></div></div><h3>Payment History — ${year}</h3><div class="table-wrap">${table(["Date", "Type", "Coverage", "Method", "Reference", "Amount"], rows, "No payments recorded for this year.")}</div><div class="signature-grid">${officialSignature("treasurer", "Treasurer")}${blankSignature(member.full_name, "Member")}</div>`;
  }

  function renderSecurity() {
    if (!isAdmin()) return;
    const signatoryRows = OFFICIAL_SIGNATURE_ROLES.map((role) => {
      const signature = signatureRecord(role);
      const member = state.members.find((item) => item.member_code === signature.member_code);
      return `<tr><td><strong>${esc(signatoryLabel(role))}</strong></td><td>${esc(signature.member_code || "—")}</td><td>${esc(member?.full_name || signature.display_name || "—")}</td><td>${signature.storage_path ? statusBadge("active") : `<span class="badge inactive">No Signature</span>`}</td></tr>`;
    });
    $("#signatoriesTable").innerHTML = table(["Office", "Member ID", "Name", "Signature"], signatoryRows);
    $("#signatoryPresident").value = signatureRecord("president").member_code || "";
    $("#signatoryTreasurer").value = signatureRecord("treasurer").member_code || "";
    $("#signatoryCorporateSecretary").value = signatureRecord("corporate_secretary").member_code || "";
    const rows = state.accounts.map((a) => {
      const m = state.members.find((x) => x.member_code === a.member_code);
      const accessRole = a.member_code === "JRCP-022" ? "Admin" : a.member_code === "JRCP-002" ? "Treasurer" : "Member (read-only)";
      const offices = OFFICIAL_SIGNATURE_ROLES.filter((office) => signatureRecord(office).member_code === a.member_code).map(signatoryLabel);
      const role = offices.length ? `${accessRole} / ${offices.join(" / ")}` : accessRole;
      return `<tr><td>${a.member_code}</td><td>${esc(m?.full_name || "")}</td><td>${esc(role)}</td><td>${a.login_enabled ? statusBadge("active") : statusBadge("inactive")}</td><td>${Number(a.login_count).toLocaleString()}</td><td>${a.last_login_at ? dateText(a.last_login_at) : "Never"}</td><td><div class="cell-actions"><button class="btn ghost small" onclick="portal.preparePin('${a.member_code}')">Set PIN</button>${a.member_code !== "JRCP-022" && a.login_enabled ? `<button class="btn danger small" onclick="portal.disableLogin('${a.member_code}')">Disable</button>` : ""}</div></td></tr>`;
    });
    $("#accountsTable").innerHTML = table(["ID", "Name", "Role", "Login", "Count", "Last Login", "Action"], rows);
    const requestRows = state.resetRequests.map((r) => `<tr><td>${r.member_code}</td><td>${dateText(r.requested_at)}</td><td>${statusBadge(r.status === "pending" ? "inactive" : "active")}</td><td>${r.status === "pending" ? `<button class="btn ghost small" onclick="portal.preparePin('${r.member_code}')">Reset PIN</button>` : "Resolved"}</td></tr>`);
    $("#resetRequestsTable").innerHTML = table(["Member ID", "Requested", "Status", "Action"], requestRows, "No PIN reset requests.");
  }

  async function saveSignatories(event) {
    event.preventDefault();
    const button = $("#signatoryForm button");
    button.disabled = true;
    const { data, error } = await sb.rpc("dues_set_signatories", {
      p_president: $("#signatoryPresident").value,
      p_treasurer: $("#signatoryTreasurer").value,
      p_corporate_secretary: $("#signatoryCorporateSecretary").value,
    });
    button.disabled = false;
    if (error) return notify(error.message, "error");
    state.signatures = state.signatures.filter((item) => !OFFICIAL_SIGNATURE_ROLES.includes(item.role)).concat(data || []);
    await loadSignatureUrls();
    renderAll();
    notify("Official signatories updated. New officers can now insert their own signatures.");
  }

  function showView(name) {
    $$(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${name}`));
    $$("#mainNav button").forEach((b) => b.classList.toggle("active", b.dataset.view === name));
    if (name === "reports") renderReport();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function saveMember(event) {
    event.preventDefault();
    const original = $("#memberOriginalCode").value, code = normalizeCode($("#memberCode").value);
    if (!/^JRCP-[0-9]{3}$/.test(code)) return notify("Invalid Member ID.", "error");
    const payload = { member_code: code, full_name: $("#memberName").value.trim().toUpperCase(), date_joined: $("#memberJoined").value || null, member_status: $("#memberStatus").value, position: $("#memberPosition").value.trim() || "Member", payment_plan: $("#memberPlan").value, plan_start_date: $("#memberPlanStart").value || "2026-01-01", contact_number: $("#memberContact").value.trim() || null, email: $("#memberEmail").value.trim() || null, birth_date: $("#memberBirth").value || null, blood_type: $("#memberBlood").value.trim() || null, motorcycle: $("#memberMotorcycle").value.trim() || null, displacement_cc: Number($("#memberCc").value) || null, plate_number: $("#memberPlate").value.trim() || null, address: $("#memberAddress").value.trim() || null, emergency_contact_name: $("#memberEmergencyName").value.trim() || null, emergency_contact_number: $("#memberEmergencyNumber").value.trim() || null, notes: $("#memberNotes").value.trim() || null };
    const result = original ? await sb.from("dues_members").update(payload).eq("member_code", original) : await sb.from("dues_members").insert(payload);
    if (result.error) return notify(result.error.message, "error");
    clearMemberForm(); await loadData(); notify("Member profile saved.");
  }

  function editMember(code) {
    const m = state.members.find((x) => x.member_code === code); if (!m) return;
    const fields = { memberOriginalCode: m.member_code, memberCode: m.member_code, memberName: m.full_name, memberJoined: m.date_joined, memberStatus: m.member_status, memberPosition: m.position, memberPlan: m.payment_plan, memberPlanStart: m.plan_start_date, memberContact: m.contact_number, memberEmail: m.email, memberBirth: m.birth_date, memberBlood: m.blood_type, memberMotorcycle: m.motorcycle, memberCc: m.displacement_cc, memberPlate: m.plate_number, memberAddress: m.address, memberEmergencyName: m.emergency_contact_name, memberEmergencyNumber: m.emergency_contact_number, memberNotes: m.notes };
    Object.entries(fields).forEach(([id, value]) => $(`#${id}`).value = value || "");
    showView("members"); $("#memberForm").scrollIntoView({ behavior: "smooth" });
  }

  function clearMemberForm() { $("#memberForm").reset(); $("#memberOriginalCode").value = ""; $("#memberPosition").value = "Member"; $("#memberPlan").value = "optional"; $("#memberPlanStart").value = "2026-01-01"; }

  async function savePayment(event) {
    event.preventDefault();
    const id = $("#paymentId").value;
    const payload = { member_code: $("#paymentMember").value, paid_at: $("#paymentDate").value, amount: Number($("#paymentAmount").value), payment_type: $("#paymentType").value, dues_year: Number($("#paymentYear").value), coverage_month: Number($("#paymentMonth").value) || null, payment_method: $("#paymentMethod").value, destination_account: $("#paymentDestination").value, reference_no: $("#paymentReference").value.trim() || null, notes: $("#paymentNotes").value.trim() || null };
    const query = id ? sb.from("dues_payments").update(payload).eq("id", id) : sb.from("dues_payments").insert(payload);
    const result = await query.select().single();
    if (result.error) return notify(result.error.message, "error");
    const receipt = result.data?.reference_no || payload.reference_no || "Generated";
    clearPaymentForm();
    await loadData();
    notify(`Payment saved. Receipt: ${receipt}`);
  }

  function editPayment(id) { const p = state.payments.find((x) => x.id === id); if (!p) return; const fields = { paymentId: p.id, paymentMember: p.member_code, paymentDate: p.paid_at, paymentAmount: p.amount, paymentType: p.payment_type, paymentYear: p.dues_year, paymentMonth: p.coverage_month, paymentMethod: p.payment_method, paymentDestination: p.destination_account, paymentReference: p.reference_no, paymentNotes: p.notes }; Object.entries(fields).forEach(([key, value]) => $(`#${key}`).value = value || ""); showView("payments"); $("#paymentForm").scrollIntoView({ behavior: "smooth" }); }
  function clearPaymentForm() { $("#paymentForm").reset(); $("#paymentId").value = ""; $("#paymentDate").value = phDate(); $("#paymentYear").value = phDate().slice(0, 4); }
  async function deletePayment(id) { if (!confirm("Delete this payment record? The action will be logged.")) return; const { error } = await sb.from("dues_payments").delete().eq("id", id); if (error) return notify(error.message, "error"); await loadData(); notify("Payment deleted."); }

  async function saveExpense(event) {
    event.preventDefault();
    const id = $("#expenseId").value;
    const payload = { spent_at: $("#expenseDate").value, category: $("#expenseCategory").value.trim(), description: $("#expenseDescription").value.trim(), amount: Number($("#expenseAmount").value), source_account: $("#expenseSource").value, reference_no: $("#expenseReference").value.trim() || null, notes: $("#expenseNotes").value.trim() || null };
    const query = id ? sb.from("dues_expenses").update(payload).eq("id", id) : sb.from("dues_expenses").insert(payload);
    const result = await query.select().single();
    if (result.error) return notify(result.error.message, "error");
    const reference = result.data?.reference_no || payload.reference_no || "Generated";
    clearExpenseForm();
    await loadData();
    notify(`Expense saved. Voucher: ${reference}`);
  }

  function editExpense(id) { const e = state.expenses.find((x) => x.id === id); if (!e) return; const fields = { expenseId: e.id, expenseDate: e.spent_at, expenseCategory: e.category, expenseDescription: e.description, expenseAmount: e.amount, expenseSource: e.source_account, expenseReference: e.reference_no, expenseNotes: e.notes }; Object.entries(fields).forEach(([key, value]) => $(`#${key}`).value = value || ""); showView("expenses"); $("#expenseForm").scrollIntoView({ behavior: "smooth" }); }
  function clearExpenseForm() { $("#expenseForm").reset(); $("#expenseId").value = ""; $("#expenseDate").value = phDate(); }
  async function deleteExpense(id) { if (!confirm("Delete this expense? The action will be logged.")) return; const { error } = await sb.from("dues_expenses").delete().eq("id", id); if (error) return notify(error.message, "error"); await loadData(); notify("Expense deleted."); }

  async function saveCash(event) { event.preventDefault(); const id = $("#cashId").value, payload = { entry_date: $("#cashDate").value, account: $("#cashAccount").value, entry_type: $("#cashType").value, amount: Number($("#cashAmount").value), description: $("#cashDescription").value.trim(), reference_no: $("#cashReference").value.trim() || null, notes: $("#cashNotes").value.trim() || null }; const result = id ? await sb.from("dues_cash_entries").update(payload).eq("id", id) : await sb.from("dues_cash_entries").insert(payload); if (result.error) return notify(result.error.message, "error"); clearCashForm(); await loadData(); notify("Cash / bank entry saved."); }
  function editCash(id) { const e = state.cash.find((x) => x.id === id); if (!e) return; const fields = { cashId: e.id, cashDate: e.entry_date, cashAccount: e.account, cashType: e.entry_type, cashAmount: e.amount, cashDescription: e.description, cashReference: e.reference_no, cashNotes: e.notes }; Object.entries(fields).forEach(([key, value]) => $(`#${key}`).value = value || ""); showView("cash"); $("#cashForm").scrollIntoView({ behavior: "smooth" }); }
  function clearCashForm() { $("#cashForm").reset(); $("#cashId").value = ""; $("#cashDate").value = phDate(); }
  async function deleteCash(id) { if (!confirm("Delete this cash / bank entry? The action will be logged.")) return; const { error } = await sb.from("dues_cash_entries").delete().eq("id", id); if (error) return notify(error.message, "error"); await loadData(); notify("Cash / bank entry deleted."); }

  async function setPin(event) { event.preventDefault(); const member_code = $("#pinMember").value, pin = $("#pinValue").value.trim(); if (!/^[0-9]{6}$/.test(pin)) return notify("PIN must be exactly 6 digits.", "error"); const button = $("#pinForm button"); button.disabled = true; const { data, error } = await sb.functions.invoke("dues-admin-pin", { body: { action: "set_pin", member_code, pin } }); button.disabled = false; if (error || data?.error) return notify(data?.error || error.message, "error"); $("#pinValue").value = ""; await loadData(); notify(`${member_code} login enabled. Role: ${cap(data.role)}.`); }
  function preparePin(code) { $("#pinMember").value = code; $("#pinValue").value = ""; showView("security"); $("#pinValue").focus(); }
  async function disableLogin(code) { if (!confirm(`Disable login for ${code}?`)) return; const { data, error } = await sb.functions.invoke("dues-admin-pin", { body: { action: "disable", member_code: code } }); if (error || data?.error) return notify(data?.error || error.message, "error"); await loadData(); notify(`${code} login disabled.`); }

  async function requestReset() { const code = normalizeCode($("#loginMemberCode").value); if (!/^JRCP-[0-9]{3}$/.test(code)) return notify("Enter your Member ID first.", "error"); const { error } = await sb.rpc("dues_request_pin_reset", { p_member_code: code }); if (error) return notify("Unable to send request. Contact the admin.", "error"); notify("PIN reset request sent. Please contact the admin or Treasurer."); }

  async function requestAdminReset() { const email = $("#loginEmail").value.trim(); if (!email) return notify("Enter the admin email first.", "error"); const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: `${location.origin}${location.pathname}` }); if (error) return notify(error.message, "error"); notify("Password reset link sent to the admin email."); }
  function showRecovery() { recoveryMode = true; $("#loginScreen").classList.remove("hidden"); $("#appShell").classList.add("hidden"); $("#memberLoginForm").classList.add("hidden"); $("#staffLoginForm").classList.add("hidden"); $("#recoveryForm").classList.remove("hidden"); $$(".login-tab").forEach((b) => b.classList.remove("active")); }
  async function saveRecoveryPassword(event) { event.preventDefault(); const password = $("#recoveryPassword").value, confirmPassword = $("#recoveryConfirm").value; if (password.length < 10) return notify("Use at least 10 characters.", "error"); if (password !== confirmPassword) return notify("Passwords do not match.", "error"); const { error } = await sb.auth.updateUser({ password }); if (error) return notify(error.message, "error"); await sb.auth.signOut(); history.replaceState({}, document.title, location.pathname); recoveryMode = false; $("#recoveryForm").classList.add("hidden"); $("#staffLoginForm").classList.remove("hidden"); $(".login-tab[data-login-tab='staff']").classList.add("active"); notify("Admin password updated. Please log in."); }

  function memberReport(code) { $("#reportMember").value = code; showView("reports"); renderReport(); }
  function exportCsv() { const selected = isStaff() ? $("#reportMember").value : ownCode(); const ym = $("#reportMonth").value || phMonth(), [year, month] = ym.split("-").map(Number); let rows; if (selected && selected !== "all") { rows = [["Date", "Member ID", "Type", "Coverage Month", "Method", "Reference", "Amount"], ...state.payments.filter((p) => p.member_code === selected && Number(p.dues_year) === year).map((p) => [p.paid_at, p.member_code, p.payment_type, p.coverage_month || "", p.payment_method, p.reference_no || "", p.amount])]; } else { rows = [["Member ID", "Name", "Status", "Payment Plan", "Paid", "Arrears"], ...state.members.map((m) => [m.member_code, m.full_name, m.member_status, m.payment_plan, duesPaid(m.member_code, year), memberBalance(m, year, month)]).filter((r) => Number(r[5]) > 0)]; } const csv = rows.map((r) => r.map((v) => `"${String(v ?? "").replaceAll('"', '""')}"`).join(",")).join("\n"); const blob = new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }); const url = URL.createObjectURL(blob), a = document.createElement("a"); a.href = url; a.download = `jetriders-report-${ym}.csv`; a.click(); URL.revokeObjectURL(url); }

  function wireEvents() {
    $$(".login-tab").forEach((button) => button.addEventListener("click", () => { recoveryMode = false; $("#recoveryForm").classList.add("hidden"); $$(".login-tab").forEach((b) => b.classList.toggle("active", b === button)); $("#memberLoginForm").classList.toggle("hidden", button.dataset.loginTab !== "member"); $("#staffLoginForm").classList.toggle("hidden", button.dataset.loginTab !== "staff"); }));
    $("#memberLoginForm").addEventListener("submit", signInMember); $("#staffLoginForm").addEventListener("submit", signInStaff); $("#forgotPinBtn").addEventListener("click", requestReset);
    $("#forgotAdminBtn").addEventListener("click", requestAdminReset); $("#recoveryForm").addEventListener("submit", saveRecoveryPassword);
    $("#loginMemberCode").addEventListener("blur", (e) => e.target.value = normalizeCode(e.target.value));
    $("#logoutBtn").addEventListener("click", async () => { await sb.auth.signOut(); location.reload(); });
    $$("#mainNav button").forEach((button) => button.addEventListener("click", () => showView(button.dataset.view)));
    $$('[data-refresh]').forEach((button) => button.addEventListener("click", async () => { await loadData(); notify("Data refreshed."); }));
    $("#memberForm").addEventListener("submit", saveMember); $("#clearMemberForm").addEventListener("click", clearMemberForm); $("#memberSearch").addEventListener("input", renderMembers); $("#memberStatusFilter").addEventListener("change", renderMembers);
    $("#paymentForm").addEventListener("submit", savePayment); $("#clearPaymentForm").addEventListener("click", clearPaymentForm); $("#paymentSearch").addEventListener("input", renderPayments); $("#paymentFilterMonth").addEventListener("change", renderPayments);
    $("#expenseForm").addEventListener("submit", saveExpense); $("#clearExpenseForm").addEventListener("click", clearExpenseForm); $("#expensePeriod").addEventListener("change", renderExpenses); $("#expenseFilterMonth").addEventListener("change", renderExpenses); $("#expenseFilterYear").addEventListener("change", renderExpenses); $("#printExpensesBtn").addEventListener("click", printExpenses);
    $("#cashForm").addEventListener("submit", saveCash); $("#clearCashForm").addEventListener("click", clearCashForm);
    $("#reportMonth").addEventListener("change", renderReport); $("#reportMember").addEventListener("change", renderReport); $("#printReportBtn").addEventListener("click", async () => { document.body.classList.remove("print-expenses", "print-transaction"); renderReport(); await waitForImages($("#printReport")); window.print(); }); $("#exportCsvBtn").addEventListener("click", exportCsv);
    $("#printMySoaBtn").addEventListener("click", async () => { $("#reportMember").value = ownCode(); showView("reports"); renderReport(); await waitForImages($("#printReport")); window.print(); });
    $("#pinForm").addEventListener("submit", setPin);
    $("#signatoryForm").addEventListener("submit", saveSignatories);
  }

  window.portal = { editMember, editPayment, deletePayment, printPaymentReceipt, editExpense, deleteExpense, printExpenseVoucher, editCash, deleteCash, preparePin, disableLogin, memberReport, saveSignature };

  async function init() {
    for (let i = 1; i <= 12; i++) $("#paymentMonth").insertAdjacentHTML("beforeend", `<option value="${i}">${months[i - 1]}</option>`);
    $("#paymentDate").value = $("#expenseDate").value = $("#cashDate").value = phDate();
    $("#paymentYear").value = phDate().slice(0, 4);
    $("#paymentFilterMonth").value = $("#expenseFilterMonth").value = $("#reportMonth").value = phMonth(); $("#expenseFilterYear").value = phDate().slice(0, 4);
    wireEvents();
    sb.auth.onAuthStateChange((event) => { if (event === "PASSWORD_RECOVERY") showRecovery(); });
    const urlType = new URLSearchParams(location.hash.slice(1)).get("type") || new URLSearchParams(location.search).get("type");
    if (urlType === "recovery") showRecovery();
    const { data: { session } } = await sb.auth.getSession();
    if (session?.user && !recoveryMode) await startSession(session.user);
  }

  init().catch((error) => notify(error.message, "error"));
})();
