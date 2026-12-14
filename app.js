const $ = selector => document.querySelector(selector);
const esc = value => String(value).replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[c]);
const date = iso => new Date(iso + "T12:00:00").toLocaleDateString("en-US", {
  month: "short", day: "numeric", year: "numeric"
});
const chip = (color, label) => `<span class="chip ${color}">${esc(label)}</span>`;
const cases = {
  normal: ["green", "On track", "Normal · within delivery window"],
  delayed: ["blue", "Delayed, escalated", "Delayed · 3 days overdue"],
  ambiguous: ["amber", "Ambiguous", "Ambiguous · conflicting tracking"],
  "action-failure": ["red", "Tool failure", "Failure · escalation API down"],
  failure: ["amber", "Tracking down", "Failure · tracking API down"],
  refund: ["green", "Refund request", "Lost · eligible for refund"],
  disputed: ["amber", "Disputed", "Delivered · receipt unverified"]
};
const replies = new Map();
const input = $("textarea");
let selected;
let demo;

function buildList() {
  demo.runs.forEach((r, i) => {
    const [color, status, description] = cases[r.case];
    const button = document.createElement("button");
    button.dataset.id = r.order_id;
    button.innerHTML = `<div class="row"><span class="id">${esc(r.order_id)}</span>${chip(color, status)}</div>
      ${esc(r.name)}<small>${esc(description)}</small>`;
    button.onclick = () => select(r);
    $(i < 4 ? "#cases" : "#extra").append(button);
    replies.set(r.order_id, {messages: [], draft: ""});
  });
}

function conversation(r) {
  const initials = r.name.split(" ").map(word => word[0]).join("");
  const policy = r.passages[0];
  const action = r.decision === "refund" ? "Refund request" : "Escalation";
  const tracking = r.status ? r.status.replaceAll("_", " ") : "Unverified";
  const [timing, timingClass] = r.days > 0 ? [`${r.days} day${r.days === 1 ? "" : "s"} overdue`, "late"]
    : ["Within delivery window", "good"];
  let banner = "";
  if (r.reference) {
    banner = `<div class="banner green">✓ ${action} confirmed <code>${esc(r.reference)}</code></div>`;
  } else if (r.events[1]) {
    banner = `<div class="banner red">× ${action} not confirmed</div>`;
  }
  return `<article><div class="avatar">${esc(initials)}</div>
    <div class="bubble"><div class="meta"><b>${esc(r.name)}</b></div><p>${esc(r.message)}</p></div></article>
    <article class="bot"><div class="avatar">SC</div><div class="bubble">
      <div class="meta"><b>Support Copilot</b>${chip("", "AI agent demo")}</div>
      <p>Hi ${esc(r.name.split(" ")[0])}, ${r.days > 0 ? "I’m sorry about the delay. " : ""}I checked order ${esc(r.order_id)} and here’s what I found:</p>
      <dl class="facts">
        <dt>Promised delivery</dt><dd>${date(r.promised)}</dd>
        <dt>Delay</dt><dd class="${timingClass}">${timing}</dd>
        <dt>Tracking</dt><dd>${esc(tracking[0].toUpperCase() + tracking.slice(1))}</dd>
        <dt>Policy</dt><dd><span class="source">${policy ? esc(policy.source_id + " " + policy.version) : "Unverified"}</span></dd>
      </dl>${banner}<p>${esc(r.response)}</p>
    </div></article>`;
}

function step(name, body, color = "green", duration = "") {
  const icon = {green: "✓", amber: "!", red: "×"}[color];
  return `<details open class="step ${color === "green" ? "" : color}"><summary>
    <span class="icon ${color}">${icon}</span>${name}<span>${duration}</span></summary>${body}</details>`;
}

function trace(r) {
  const [track, action] = r.events;
  const failed = action && !r.reference;
  const uncertain = !r.status || r.status === "delivered";
  const policy = r.passages.map(p => `<details class="policy">
    <summary><code class="green">${esc(p.source_id)} ${esc(p.version)} · current</code>used</summary>
    <p>${esc(p.text)}</p></details>`).join("");
  const tracking = `<pre class="dark"><span class="fn">${esc(track.tool)}("${esc(r.order_id)}")</span>\n\n${esc(JSON.stringify(track.result || {error: track.error}, null, 2))}
\n${r.status ? `<span class="valid">✓ Schema valid, required fields present</span>` :
    `<span class="warn">⚠ ${track.error ? "Tracking unavailable" : "Contradictory delivery fields"}</span>`}</pre>`;
  const status = failed ? chip("red", "Failed") : uncertain ? chip("amber", "Needs review") : chip("green", "Completed");
  const fields = {
    order_status: r.status || "unknown",
    policy_version: r.passages.map(p => p.source_id + " " + p.version).join(", "),
    days_overdue: Math.max(r.days, 0),
    next_action: r.decision,
    tracking_valid: Boolean(r.status),
    action_confirmed: action ? Boolean(r.reference) : "not required"
  };
  const nodes = [
    step("inspect_order", `<p>Promised ${date(r.promised)}. Today ${date(demo.today)}.</p>`),
    step("retrieve_policy", policy || "<p>Policy unverified</p>", policy ? "green" : "red"),
    step("check_tracking", tracking, uncertain ? "amber" : "green", track.ms + " ms"),
    step("decide", `<code class="rule blue">Rule engine (code, not LLM)</code>
      <code class="expression">${esc(r.reason)} → ${esc(r.decision)}</code>`),
  ];
  if (action) {
    nodes.push(step(r.decision, `<p>${esc(action.tool)} · ${r.reference ? esc(r.reference) + " accepted" : "No confirmation received"}</p>
      <details><summary>Request and result</summary><pre>${esc(JSON.stringify(action, null, 2))}</pre></details>`,
      failed ? "red" : "green", action.ms + " ms"));
  }
  nodes.push(step("respond", `<p>${esc(failed ? "Reported the unconfirmed request without claiming success."
    : uncertain ? "Requested investigation; receipt remains unverified."
    : "Reply cites the current policy" + (r.reference ? " and " + r.reference : "") + ".")}</p>`,
    failed || uncertain ? "amber" : "green"));
  return `<div class="row"><h2>Agent run</h2>${status}</div>
    <div class="sub">${esc(r.order_id)} · ${r.ms} ms · ${nodes.length} nodes</div>${nodes.join("")}
    <div class="state"><div class="row"><b>State</b><span class="faint">Python workflow</span></div>
    <dl>${Object.entries(fields).map(([key, value]) => `<div><dt>${key}</dt>
      <dd class="${value === true ? "good" : value === false ? "late" : ""}">${esc(value)}</dd></div>`).join("")}</dl></div>`;
}

function appendReply(text) {
  $("#thread").insertAdjacentHTML("beforeend", `<article class="agent"><div class="avatar">You</div>
    <div class="bubble"><div class="meta"><b>You</b><small>Local reply</small></div><p>${esc(text)}</p></div></article>`);
}

function select(run) {
  if (selected) replies.get(selected.order_id).draft = input.value;
  selected = run;
  document.querySelectorAll("nav button").forEach(b => b.setAttribute("aria-pressed", b.dataset.id === run.order_id));
  const [color, label] = cases[run.case];
  $("#subject").innerHTML = `<div><span class="id">${esc(run.order_id)}</span><span class="name">${esc(run.name)}</span></div>${chip(color, label)}`;
  $("#thread").innerHTML = conversation(run);
  $("#trace").innerHTML = trace(run);
  $("#trace").scrollTop = $("#thread").scrollTop = 0;
  const history = replies.get(run.order_id);
  history.messages.forEach(appendReply);
  input.placeholder = `Reply to ${run.name}…`;
  input.value = history.draft;
  input.disabled = $("form button").disabled = false;
}

$("form").onsubmit = event => {
  event.preventDefault();
  const text = input.value.trim();
  if (!text || !selected) return;
  replies.get(selected.order_id).messages.push(text);
  appendReply(text);
  input.value = "";
  $("#thread").lastElementChild.scrollIntoView({block: "nearest"});
  input.focus();
};
input.onkeydown = event => {
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    $("form").requestSubmit();
  }
};

async function start() {
  const response = await fetch("./runs.json", {cache: "no-store"});
  if (!response.ok) throw new Error("Demo data unavailable");
  demo = await response.json();
  $("#mode").textContent = demo.replay ? "Recorded demo · Synthetic data" : "Local run · Synthetic data";
  buildList();
  select(demo.runs.find(run => run.case === "delayed"));
}
start().catch(() => {
  $("#mode").textContent = "Demo unavailable";
  $("#thread").textContent = "Unable to load the demo. Reload the page to try again.";
});
