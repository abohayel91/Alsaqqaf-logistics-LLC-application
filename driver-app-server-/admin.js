// Tabs
document.querySelectorAll(".tab-btn").forEach(btn=>{
  btn.addEventListener("click",()=>{
    document.querySelectorAll(".tab-btn").forEach(b=>b.classList.remove("active"));
    document.querySelectorAll(".table-wrap").forEach(s=>s.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById("tab-"+btn.dataset.tab).classList.add("active");
  });
});

function toast(msg){
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.classList.add("show");
  setTimeout(()=>t.classList.remove("show"),1600);
}

let allApps = [];
let rejectedApps = [];

async function loadStats(){
  try{
    const res = await fetch("/api/stats",{credentials:"include"});
    if(!res.ok) return;
    const s = await res.json();
    document.getElementById("stat-total").textContent = s.total ?? 0;
    document.getElementById("stat-pending").textContent = s.pending ?? 0;
    document.getElementById("stat-approved").textContent = s.approved ?? 0;
    document.getElementById("stat-thisMonth").textContent = s.thisMonth ?? 0;
    renderCharts(s);
  }catch(e){ console.error(e); }
}

async function loadApps(){
  try{
    const res = await fetch("/api/applications",{credentials:"include"});
    if(!res.ok) return;
    const data = await res.json();
    allApps = data.filter(a => (a.status || "pending") !== "rejected");
    rejectedApps = data.filter(a => a.status === "rejected");
    renderTables();
  }catch(e){ console.error(e); }
}

function renderTables(){
  const tbodyA = document.getElementById("apps-body");
  tbodyA.innerHTML = "";
  allApps.forEach(a=>{
    const tr = document.createElement("tr");
    const name = [a.firstName,a.lastName].filter(Boolean).join(" ") || a.name || "—";
    tr.innerHTML = `
      <td><input type="checkbox" class="row-check" data-id="${a.id}" data-status="${a.status||'pending'}"></td>
      <td>${a.id}</td>
      <td>${name}</td>
      <td>${a.email || ""}</td>
      <td>${a.status || "pending"}</td>
      <td>${a.submittedAt ? new Date(a.submittedAt).toLocaleString() : ""}</td>
      <td>
        <button class="btn" data-act="approve" data-id="${a.id}">Approve</button>
        <button class="btn" data-act="reject" data-id="${a.id}">Reject</button>
        <button class="btn" data-act="pdf" data-id="${a.id}">Download Application</button>
      </td>`;
    tbodyA.appendChild(tr);
  });

  const tbodyR = document.getElementById("rejected-body");
  tbodyR.innerHTML = "";
  rejectedApps.forEach(a=>{
    const tr = document.createElement("tr");
    const name = [a.firstName,a.lastName].filter(Boolean).join(" ") || a.name || "—";
    tr.innerHTML = `
      <td><input type="checkbox" class="row-check" data-id="${a.id}" data-status="rejected"></td>
      <td>${a.id}</td>
      <td>${name}</td>
      <td>${a.email || ""}</td>
      <td>rejected</td>
      <td>${a.submittedAt ? new Date(a.submittedAt).toLocaleString() : ""}</td>
      <td>
        <button class="btn" data-act="restore" data-id="${a.id}">Restore</button>
        <button class="btn" data-act="pdf" data-id="${a.id}">Download Application</button>
      </td>`;
    tbodyR.appendChild(tr);
  });

  document.getElementById("selectAllActive").onclick = (e)=>{
    tbodyA.querySelectorAll('.row-check').forEach(ch=>ch.checked = e.target.checked);
  };
  document.getElementById("selectAllRejected").onclick = (e)=>{
    tbodyR.querySelectorAll('.row-check').forEach(ch=>ch.checked = e.target.checked);
  };
}

document.addEventListener("click", async (e)=>{
  const btn = e.target.closest("button[data-act]");
  if(!btn) return;
  const id = btn.dataset.id;
  const act = btn.dataset.act;

  if(act === "pdf"){
    try{
      const res = await fetch(`/api/applications/${id}/pdf`,{credentials:"include"});
      if(!res.ok) throw new Error("PDF not found");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = `${id}.pdf`; a.click();
      URL.revokeObjectURL(url);
      toast("Downloading PDF…");
    }catch{ toast("PDF not found"); }
    return;
  }

  let newStatus = null;
  if(act === "approve") newStatus = "approved";
  if(act === "reject") newStatus = "rejected";
  if(act === "restore") newStatus = "pending";

  if(newStatus){
    try{
      const res = await fetch(`/api/applications/${id}/status`, {
        method: "POST",
        headers: {"Content-Type":"application/json"},
        credentials: "include",
        body: JSON.stringify({ status: newStatus })
      });
      if(!res.ok) throw new Error("Failed to update");
      await loadApps();
      await loadStats();
      if(newStatus==="approved") toast("✅ Application approved");
      if(newStatus==="rejected") toast("🚫 Application rejected");
      if(newStatus==="pending") toast("↩️ Application restored");
    }catch(e){ toast("Update failed"); }
  }
});

// Client-side zipping for selected/all
async function fetchPdfBlob(id){
  const res = await fetch(`/api/applications/${id}/pdf`, {credentials:"include"});
  if(!res.ok) throw new Error("Missing PDF for "+id);
  return await res.blob();
}
async function downloadZipForIds(ids, filename){
  const zip = new JSZip();
  for(const id of ids){
    try{
      const blob = await fetchPdfBlob(id);
      zip.file(id + ".pdf", blob);
    }catch{}
  }
  const content = await zip.generateAsync({type:"blob"});
  const url = URL.createObjectURL(content);
  const a = document.createElement("a");
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}
document.getElementById("downloadSelected").addEventListener("click", async ()=>{
  const ids = Array.from(document.querySelectorAll('.row-check:checked')).map(x=>x.dataset.id);
  if(ids.length===0){ toast("Select at least one"); return; }
  await downloadZipForIds(ids, "selected_applications.zip");
  toast("Downloading selected…");
});
document.getElementById("downloadAll").addEventListener("click", async ()=>{
  try{
    const res = await fetch("/api/applications", {credentials:"include"});
    if(!res.ok) return;
    const apps = await res.json();
    const ids = apps.map(a=>a.id);
    if(ids.length===0){ toast("No applications"); return; }
    await downloadZipForIds(ids, "all_applications.zip");
    toast("Downloading all…");
  }catch{}
});

// Charts
let barChart, pieChart;
function renderCharts(s){
  const total = s.total ?? 0;
  const approved = s.approved ?? 0;
  const pending = s.pending ?? Math.max(total - approved, 0);
  const rejected = s.rejected ?? 0;

  const bctx = document.getElementById("barChart");
  const pctx = document.getElementById("pieChart");

  if(barChart) barChart.destroy();
  if(pieChart) pieChart.destroy();

  barChart = new Chart(bctx, {
    type:"bar",
    data:{ labels:["Total","Approved","Pending","Rejected"],
      datasets:[{ label:"Applications", data:[total,approved,pending,rejected] }]},
    options:{ responsive:true, maintainAspectRatio:false }
  });

  pieChart = new Chart(pctx, {
    type:"doughnut",
    data:{ labels:["Approved","Pending","Rejected"], datasets:[{ data:[approved,pending,rejected] }]},
    options:{ responsive:true, maintainAspectRatio:false, cutout:"60%" }
  });
}

(async function init(){
  await loadStats();
  await loadApps();
  setInterval(loadStats, 20000);
  setInterval(loadApps, 25000);
})();