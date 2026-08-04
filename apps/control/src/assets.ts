export const dashboardHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Conductor Mission Control</title>
  <link rel="stylesheet" href="/styles.css">
</head>
<body>
  <header>
    <div><span class="eyebrow">CONDUCTOR</span><h1>Mission Control</h1></div>
    <div class="actions"><span id="connection">Locked</span><button id="authenticate">Authenticate</button><button id="refresh">Refresh</button></div>
  </header>
  <main>
    <section class="summary" aria-label="Queue summary">
      <article><strong id="active-count">—</strong><span>Active tasks</span></article>
      <article><strong id="approval-count">—</strong><span>Awaiting approval</span></article>
      <article><strong id="workflow-count">—</strong><span>Workflows</span></article>
      <article><strong id="failure-count">—</strong><span>Failed tasks</span></article>
    </section>
    <section class="split">
      <section class="panel">
        <div class="panel-heading"><div><span class="eyebrow">HUMAN CONTROL</span><h2>Approval queue</h2></div></div>
        <div id="approvals" class="item-list"><p class="empty">No approval data loaded.</p></div>
      </section>
      <section class="panel">
        <div class="panel-heading"><div><span class="eyebrow">RUNTIME</span><h2>Agent health</h2></div></div>
        <div id="agents" class="health-grid"><p class="empty">No agent data loaded.</p></div>
      </section>
    </section>
    <section class="panel">
      <div class="panel-heading"><div><span class="eyebrow">ATTENTION</span><h2>Notifications</h2></div></div>
      <div id="notifications" class="item-list"><p class="empty">No notification data loaded.</p></div>
    </section>
    <section class="split">
      <section class="panel">
        <div class="panel-heading"><div><span class="eyebrow">EVIDENCE</span><h2>Provider scorecards</h2></div></div>
        <div id="scorecards" class="item-list"><p class="empty">No provider evidence loaded.</p></div>
      </section>
      <section class="panel">
        <div class="panel-heading"><div><span class="eyebrow">ADVISORY ONLY</span><h2>Routing recommendations</h2></div></div>
        <div id="recommendations" class="item-list"><p class="empty">No routing evidence loaded.</p></div>
        <div class="panel-heading"><div><span class="eyebrow">INACTIVE</span><h2>Staged policy versions</h2></div></div>
        <div id="routing-policies" class="item-list"><p class="empty">No staged policies loaded.</p></div>
      </section>
    </section>
    <section class="panel">
      <div class="panel-heading"><div><span class="eyebrow">OPERATIONS</span><h2>Recent tasks</h2></div><span id="updated"></span></div>
      <div class="table-wrap"><table><thead><tr><th>Status</th><th>Capability</th><th>Goal</th><th>Updated</th></tr></thead><tbody id="tasks"><tr><td colspan="4" class="empty">Authenticate to load operational state.</td></tr></tbody></table></div>
    </section>
    <section class="panel">
      <div class="panel-heading"><div><span class="eyebrow">ORCHESTRATION</span><h2>Recent workflows</h2></div></div>
      <div id="workflows" class="workflow-grid"><p class="empty">No workflow data loaded.</p></div>
    </section>
    <section class="panel">
      <div class="panel-heading"><div><span class="eyebrow">EVIDENCE</span><h2>Recent artifacts</h2></div></div>
      <div class="table-wrap"><table><thead><tr><th>Artifact</th><th>Owner task</th><th>Type</th><th>Created</th></tr></thead><tbody id="artifacts"><tr><td colspan="4" class="empty">No artifact data loaded.</td></tr></tbody></table></div>
    </section>
  </main>
  <dialog id="auth-dialog">
    <form id="auth-form">
      <span class="eyebrow">AUTHENTICATION</span>
      <h2>Unlock operational data</h2>
      <p class="empty">Enter the value of <code>CONDUCTOR_CONTROL_TOKEN</code>. It remains in this browser tab only.</p>
      <label for="token">Control token</label>
      <input id="token" name="token" type="password" minlength="32" autocomplete="off" required>
      <div class="dialog-actions"><button type="button" id="auth-cancel">Cancel</button><button type="submit">Connect</button></div>
    </form>
  </dialog>
  <dialog id="action-dialog">
    <form id="action-form">
      <span class="eyebrow">EXACT ACTION APPROVAL</span>
      <h2 id="action-summary">Confirm control action</h2>
      <p class="empty">This proposal expires in five minutes. Type the exact phrase below to apply it.</p>
      <code id="action-phrase"></code>
      <label for="action-confirmation">Confirmation phrase</label>
      <input id="action-confirmation" name="action-confirmation" autocomplete="off" required>
      <div class="dialog-actions"><button type="button" id="action-cancel">Cancel</button><button class="danger" type="submit">Apply exact action</button></div>
    </form>
  </dialog>
  <dialog id="details"><button id="detail-close" class="close" aria-label="Close">×</button><div id="detail-content"></div></dialog>
  <script src="/app.js" defer></script>
</body>
</html>`;

export const dashboardCss = `
:root{color-scheme:dark;--bg:#0a0f14;--panel:#111a22;--line:#253441;--text:#ecf4f8;--muted:#8ea4b2;--cyan:#59d9e8;--amber:#f0b35a;--red:#f17373;--green:#65d6a6;font-family:Inter,ui-sans-serif,system-ui,sans-serif}
*{box-sizing:border-box}body{margin:0;background:radial-gradient(circle at 80% 0,#123041 0,transparent 34rem),var(--bg);color:var(--text);min-height:100vh}header{display:flex;justify-content:space-between;align-items:center;padding:2rem clamp(1rem,5vw,5rem);border-bottom:1px solid var(--line)}h1,h2{margin:.25rem 0;font-weight:620;letter-spacing:-.03em}h1{font-size:clamp(2rem,5vw,4rem)}h2{font-size:1.35rem}.eyebrow{font:700 .68rem ui-monospace,monospace;letter-spacing:.22em;color:var(--cyan)}.actions{display:flex;align-items:center;gap:.75rem;color:var(--muted)}button{border:1px solid var(--line);background:#17242e;color:var(--text);padding:.65rem .9rem;border-radius:.4rem;cursor:pointer}button:hover{border-color:var(--cyan)}button.danger{border-color:#713f43;color:#ffb3b3}.control-action{margin-top:.8rem}main{width:min(1400px,92vw);margin:2rem auto 5rem}.summary,.split{display:grid;grid-template-columns:repeat(4,1fr);gap:1rem;margin-bottom:1rem}.split{grid-template-columns:repeat(2,1fr)}.summary article,.panel{background:color-mix(in srgb,var(--panel) 92%,transparent);border:1px solid var(--line);border-radius:.6rem}.summary article{padding:1.25rem;display:flex;flex-direction:column}.summary strong{font:600 2rem ui-monospace,monospace;color:var(--cyan)}.summary span,.empty,#updated{color:var(--muted)}.panel{margin-top:1rem;overflow:hidden}.split .panel{margin-top:0}.panel-heading{display:flex;justify-content:space-between;align-items:end;padding:1.25rem 1.4rem;border-bottom:1px solid var(--line)}.item-list,.health-grid{padding:1rem}.item,.health{padding:.8rem;border:1px solid var(--line);border-radius:.35rem;margin:.5rem 0}.item strong,.health strong{display:block}.notification.info,.recommendation.no_change{border-left:3px solid var(--cyan)}.notification.warning,.recommendation.insufficient_evidence{border-left:3px solid var(--amber)}.notification.critical{border-left:3px solid var(--red)}.recommendation.candidate{border-left:3px solid var(--green)}.health-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:.5rem}.health{margin:0}.health.healthy{border-left:3px solid var(--green)}.health.degraded{border-left:3px solid var(--red)}table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:.9rem 1.4rem;border-bottom:1px solid #1c2a35}th{color:var(--muted);font-size:.72rem;text-transform:uppercase;letter-spacing:.1em}tbody tr[data-id]{cursor:pointer}tbody tr[data-id]:hover{background:#17232d}.status{font:700 .7rem ui-monospace,monospace;text-transform:uppercase}.status.succeeded,.status.healthy{color:var(--green)}.status.failed,.status.cancelled,.status.degraded{color:var(--red)}.status.running,.status.ready{color:var(--cyan)}.status.paused,.status.awaiting_approval{color:var(--amber)}.workflow-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:1rem;padding:1.25rem}.workflow{border:1px solid var(--line);padding:1rem;border-radius:.4rem}.workflow h3{margin:.3rem 0}.steps{display:flex;gap:.3rem;margin-top:1rem}.step{height:.35rem;flex:1;background:#33424d;border-radius:1rem}.step.succeeded{background:var(--green)}.step.running,.step.ready{background:var(--cyan)}.step.failed{background:var(--red)}dialog{width:min(720px,92vw);max-height:85vh;overflow:auto;background:var(--panel);color:var(--text);border:1px solid var(--line);border-radius:.6rem;padding:1.5rem}dialog::backdrop{background:#000a}.close{float:right;font-size:1.3rem}label{display:block;margin:1.25rem 0 .4rem;color:var(--muted)}input{width:100%;padding:.75rem;background:#081016;color:var(--text);border:1px solid var(--line);border-radius:.35rem}.dialog-actions{display:flex;justify-content:flex-end;gap:.6rem;margin-top:1rem}.detail-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:.75rem}.metric{padding:.8rem;background:#0b1319;border:1px solid var(--line)}pre{white-space:pre-wrap;color:#bcd0da}@media(max-width:700px){header{align-items:flex-start;gap:1rem;flex-direction:column}.summary,.split{grid-template-columns:repeat(2,1fr)}.split{grid-template-columns:1fr}th:nth-child(2),td:nth-child(2),th:nth-child(4),td:nth-child(4){display:none}}
`;

export const dashboardJs = `
const state={token:sessionStorage.getItem("conductor-token")||"",proposal:null};
const el=(id)=>document.getElementById(id);
const escapeHtml=(value)=>String(value??"").replace(/[&<>"']/g,(char)=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
async function api(path){const response=await fetch(path,{headers:{Authorization:"Bearer "+state.token}});if(response.status===401)throw new Error("Authentication required.");if(!response.ok)throw new Error((await response.json()).error||"Request failed.");return response.json()}
function authenticate(){el("auth-dialog").showModal();el("token").focus()}
async function refresh(){try{const [tasks,workflows,approvals,artifacts,agents,notifications,scorecards,recommendations,policies]=await Promise.all([api("/api/tasks?limit=50"),api("/api/workflows?limit=20"),api("/api/approvals?limit=20"),api("/api/artifacts?limit=20"),api("/api/agents?limit=20"),api("/api/notifications?limit=20"),api("/api/provider-scorecards?limit=20"),api("/api/routing-recommendations?limit=20"),api("/api/routing-policies?limit=20")]);render(tasks,workflows,approvals,artifacts,agents,notifications,scorecards,recommendations,policies);el("connection").textContent="Connected";el("updated").textContent="Updated "+new Date().toLocaleTimeString()}catch(error){el("connection").textContent=error.message;if(!state.token)authenticate()}}
function render(tasks,workflows,approvals,artifacts,agents,notifications,scorecards,recommendations,policies){const active=["pending","planning","awaiting_approval","running","cancellation_requested"];el("active-count").textContent=tasks.filter(t=>active.includes(t.status)).length;el("approval-count").textContent=approvals.length;el("failure-count").textContent=tasks.filter(t=>t.status==="failed").length;el("workflow-count").textContent=workflows.length;el("approvals").innerHTML=approvals.length?approvals.map(t=>\`<article class="item"><span class="status awaiting_approval">awaiting approval</span><strong>\${escapeHtml(t.goal)}</strong><small>\${escapeHtml(t.risk+" · "+t.capability)}</small></article>\`).join(""):'<p class="empty">No tasks await approval.</p>';el("agents").innerHTML=agents.length?agents.map(a=>\`<article class="health \${escapeHtml(a.status)}"><span class="status \${escapeHtml(a.status)}">\${escapeHtml(a.status)}</span><strong>\${escapeHtml(a.agentId)}</strong><small>\${escapeHtml((a.providerId||"unknown")+" · "+a.succeeded+"/"+a.executions+" succeeded")}</small></article>\`).join(""):'<p class="empty">No agent executions recorded.</p>';el("notifications").innerHTML=notifications.length?notifications.map(n=>\`<article class="item notification \${escapeHtml(n.severity)}"><span class="status">\${escapeHtml(n.kind.replaceAll("_"," "))}</span><strong>\${escapeHtml(n.subject)}</strong><small>\${escapeHtml(n.message+" · "+new Date(n.occurredAt).toLocaleString())}</small></article>\`).join(""):'<p class="empty">No attention events recorded.</p>';el("scorecards").innerHTML=scorecards.length?scorecards.map(s=>\`<article class="item"><span class="status">\${escapeHtml(s.capability+" · 30-day window")}</span><strong>\${escapeHtml(s.providerId)}</strong><small>\${escapeHtml((s.successRate*100).toFixed(1)+"% success · "+s.executions+" runs · "+s.averageLatencyMs+" ms avg · "+(s.averageQualityScore===undefined?"no quality evidence":(s.averageQualityScore*100).toFixed(1)+"% quality from "+s.qualitySamples+" reviews"))}</small></article>\`).join(""):'<p class="empty">No recent provider execution evidence recorded.</p>';el("recommendations").innerHTML=recommendations.length?recommendations.map(r=>\`<article class="item recommendation \${escapeHtml(r.status)}"><span class="status">\${escapeHtml(r.status.replaceAll("_"," "))}</span><strong>\${escapeHtml(r.capability+(r.recommendedProviderId?" · "+r.recommendedProviderId:""))}</strong><small>\${escapeHtml(r.reason)}</small>\${r.status==="candidate"&&r.recommendedAgentId?\`<button class="control-action" data-action="routing_policy_stage" data-target="\${escapeHtml(r.capability+"/"+r.recommendedProviderId+"/"+r.recommendedAgentId)}">Stage policy version</button>\`:""}</article>\`).join(""):'<p class="empty">No routing evidence recorded.</p>';el("routing-policies").innerHTML=policies.length?policies.map(p=>\`<article class="item recommendation \${escapeHtml(p.status==="active"?"candidate":"no_change")}"><span class="status">\${escapeHtml("version "+p.version+" · "+p.status)}</span><strong>\${escapeHtml(p.capability+" → "+p.agentId)}</strong><small>\${escapeHtml(p.providerId+" · "+new Date(p.createdAt).toLocaleString())}</small>\${p.status==="staged"?\`<button class="control-action" data-action="routing_policy_activate" data-target="\${p.version}">Activate on restart</button>\`:""}\${p.status==="active"?\`<button class="control-action danger" data-action="routing_policy_rollback" data-target="\${p.version}">Roll back on restart</button>\`:""}</article>\`).join(""):'<p class="empty">No routing policy versions.</p>';el("tasks").innerHTML=tasks.length?tasks.map(t=>\`<tr data-id="\${escapeHtml(t.id)}"><td><span class="status \${escapeHtml(t.status)}">\${escapeHtml(t.status)}</span></td><td>\${escapeHtml(t.capability)}</td><td>\${escapeHtml(t.goal)}</td><td>\${escapeHtml(new Date(t.updatedAt).toLocaleString())}</td></tr>\`).join(""):'<tr><td colspan="4" class="empty">No tasks recorded.</td></tr>';document.querySelectorAll("tr[data-id]").forEach(row=>row.addEventListener("click",()=>showTask(row.dataset.id)));el("workflows").innerHTML=workflows.length?workflows.map(w=>\`<article class="workflow"><span class="status \${escapeHtml(w.status)}">\${escapeHtml(w.status)}</span><h3>\${escapeHtml(w.name)}</h3><small>\${escapeHtml(w.id)}</small><div class="steps">\${w.steps.map(s=>\`<span title="\${escapeHtml(s.key+": "+s.status)}" class="step \${escapeHtml(s.status)}"></span>\`).join("")}</div>\${["pending","running","paused"].includes(w.status)?\`<button class="control-action" data-action="\${w.status==="paused"?"workflow_resume":"workflow_pause"}" data-target="\${escapeHtml(w.id)}">\${w.status==="paused"?"Resume":"Pause"}</button>\`:""}</article>\`).join(""):'<p class="empty">No workflows recorded.</p>';el("artifacts").innerHTML=artifacts.length?artifacts.map(a=>\`<tr><td>\${escapeHtml(a.id)}</td><td>\${escapeHtml(a.ownerTaskId||"—")}</td><td>\${escapeHtml(a.mediaType)}</td><td>\${escapeHtml(new Date(a.createdAt).toLocaleString())}</td></tr>\`).join(""):'<tr><td colspan="4" class="empty">No registered artifacts.</td></tr>';document.querySelectorAll(".control-action").forEach(button=>button.addEventListener("click",()=>proposeAction(button.dataset.action,button.dataset.target)))}
async function showTask(id){try{const d=await api("/api/tasks/"+encodeURIComponent(id));const m=d.metrics||{};const cancellable=!["succeeded","failed","cancelled","cancellation_requested"].includes(d.task.status);const retryable=["failed","cancelled"].includes(d.task.status)&&d.task.metadata?.retrySafe===true;const replayable=d.task.status==="succeeded"&&d.execution;el("detail-content").innerHTML=\`<span class="eyebrow">TASK DETAIL</span><h2>\${escapeHtml(d.task.goal)}</h2><p><span class="status \${escapeHtml(d.task.status)}">\${escapeHtml(d.task.status)}</span> · \${escapeHtml(d.task.capability)} · \${escapeHtml(d.task.id)}</p><div class="detail-grid"><div class="metric">Agent<br><strong>\${escapeHtml(d.execution?.agentId||"—")}</strong></div><div class="metric">Latency<br><strong>\${escapeHtml(m.latencyMs??"—")} ms</strong></div><div class="metric">Tokens<br><strong>\${escapeHtml(m.usage?.totalTokens??"—")}</strong></div><div class="metric">Cost<br><strong>\${escapeHtml(m.estimatedCostUsd??m.costStatus??"—")}</strong></div><div class="metric">Trace spans<br><strong>\${d.spans.length}</strong></div><div class="metric">Budget scopes<br><strong>\${d.budgetCharges.length}</strong></div></div><h3>Audit</h3><pre>\${escapeHtml(d.audit.map(e=>e.occurredAt+"  "+e.type).join("\\n")||"No events.")}</pre><div class="dialog-actions">\${cancellable?\`<button id="cancel-task" class="danger">Cancel task</button>\`:""}\${retryable?\`<button id="retry-task">Queue safe retry</button>\`:""}\${replayable?\`<button id="replay-task">Replay stored result</button>\`:""}</div>\`;el("details").showModal();if(cancellable)el("cancel-task").addEventListener("click",()=>{el("details").close();proposeAction("task_cancel",d.task.id)});if(retryable)el("retry-task").addEventListener("click",()=>{el("details").close();proposeAction("task_retry",d.task.id)});if(replayable)el("replay-task").addEventListener("click",()=>{el("details").close();proposeAction("task_replay",d.task.id)})}catch(error){el("connection").textContent=error.message}}
async function proposeAction(type,targetId){try{const proposal=await fetch("/api/actions",{method:"POST",headers:{Authorization:"Bearer "+state.token,"Content-Type":"application/json"},body:JSON.stringify({type,targetId})}).then(async response=>{if(!response.ok)throw new Error((await response.json()).error);return response.json()});state.proposal=proposal;el("action-summary").textContent=proposal.action.summary;el("action-phrase").textContent=proposal.confirmationPhrase;el("action-confirmation").value="";el("action-dialog").showModal();el("action-confirmation").focus()}catch(error){el("connection").textContent=error.message}}
el("authenticate").addEventListener("click",authenticate);el("refresh").addEventListener("click",refresh);el("auth-cancel").addEventListener("click",()=>el("auth-dialog").close());el("auth-form").addEventListener("submit",(event)=>{event.preventDefault();state.token=el("token").value;sessionStorage.setItem("conductor-token",state.token);el("token").value="";el("auth-dialog").close();refresh()});el("action-cancel").addEventListener("click",()=>el("action-dialog").close());el("action-form").addEventListener("submit",async event=>{event.preventDefault();try{const response=await fetch("/api/actions/"+encodeURIComponent(state.proposal.action.id)+"/confirm",{method:"POST",headers:{Authorization:"Bearer "+state.token,"Content-Type":"application/json"},body:JSON.stringify({confirmationPhrase:el("action-confirmation").value})});if(!response.ok)throw new Error((await response.json()).error);el("action-dialog").close();state.proposal=null;await refresh()}catch(error){el("connection").textContent=error.message}});el("detail-close").addEventListener("click",()=>el("details").close());if(state.token)refresh();
`;
