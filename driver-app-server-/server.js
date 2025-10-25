import express from "express";
import cors from "cors";
import fs from "fs";
import path from "path";
import session from "express-session";
import PDFDocument from "pdfkit";
import { fileURLToPath } from "url";
import { v4 as uuidv4 } from "uuid";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 10000;
const ADMIN_USER = process.env.ADMIN_USER || "admin@alsaqqaf";
const ADMIN_PASS = process.env.ADMIN_PASS || "change_me";

app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: true }));

app.use(
  session({
    secret: process.env.SESSION_SECRET || "super-secret-key",
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 1000 * 60 * 60 * 12 },
  })
);

const DATA_FILE = path.join(__dirname, "applications.json");
const PDF_DIR = path.join(__dirname, "pdf");
if (!fs.existsSync(PDF_DIR)) fs.mkdirSync(PDF_DIR);

function readApps() {
  try { return JSON.parse(fs.readFileSync(DATA_FILE, "utf8") || "[]"); }
  catch { return []; }
}
function writeApps(apps) { fs.writeFileSync(DATA_FILE, JSON.stringify(apps, null, 2)); }

function requireAuth(req, res, next) {
  if (req.session?.user === ADMIN_USER) return next();
  return res.status(401).send("Unauthorized");
}

app.use(express.static(__dirname));
app.get("/", (req, res) => res.sendFile(path.join(__dirname, "index.html")));
app.get("/login", (req, res) => res.sendFile(path.join(__dirname, "login.html")));
app.get("/thankyou", (req, res) => res.sendFile(path.join(__dirname, "thankyou.html")));

app.post("/admin/login", (req, res) => {
  const { username, password } = req.body || {};
  if (username === ADMIN_USER && password === ADMIN_PASS) {
    req.session.user = ADMIN_USER;
    return res.redirect("/admin");
  }
  return res.status(401).send("Invalid credentials");
});

app.get("/admin", (req, res) => {
  if (req.session?.user === ADMIN_USER) return res.sendFile(path.join(__dirname, "admin.html"));
  return res.redirect("/login");
});

app.post("/api/applications", (req, res) => {
  const payload = req.body || {};
  const id = uuidv4().slice(0, 8);
  const submittedAt = new Date().toISOString();
  const record = { id, status: "pending", submittedAt, ...payload };
  const apps = readApps();
  apps.push(record);
  writeApps(apps);

  const pdfPath = path.join(PDF_DIR, `${id}.pdf`);
  const doc = new PDFDocument({ size: "LETTER", margin: 50 });
  const stream = fs.createWriteStream(pdfPath);
  doc.pipe(stream);
  doc.fontSize(20).text("ALSAQQAF LOGISTICS LLC", { align: "center" });
  doc.moveDown().fontSize(12).text(`Application ID: ${id}`);
  doc.text(`Submitted At: ${submittedAt}`);
  doc.text(`Name: ${(payload.firstName||"") + " " + (payload.lastName||"")}`);
  doc.text(`Email: ${payload.email || ""}`);
  doc.end();

  stream.on("finish", () => {
    const ctype = (req.headers["content-type"] || "").toLowerCase();
    const accept = (req.headers["accept"] || "").toLowerCase();
    const isForm = ctype.includes("application/x-www-form-urlencoded") || ctype.includes("multipart/form-data");
    const wantsHtml = accept.includes("text/html");
    if (isForm || wantsHtml) return res.redirect(303, "/thankyou");
    res.json({ ok: true, id, pdfUrl: `/pdf/${id}.pdf` });
  });
});

app.get("/api/applications", requireAuth, (req, res) => res.json(readApps()));
app.get("/api/applications/:id", requireAuth, (req, res) => {
  const apps = readApps();
  const item = apps.find(a => a.id === req.params.id);
  if (!item) return res.status(404).send("Not found");
  res.json(item);
});
app.post("/api/applications/:id/status", requireAuth, (req, res) => {
  const { status } = req.body || {};
  if (!["pending","approved","rejected"].includes(status)) return res.status(400).json({ ok:false, error:"Invalid status" });
  const apps = readApps();
  const idx = apps.findIndex(a => a.id === req.params.id);
  if (idx === -1) return res.status(404).send("Not found");
  apps[idx].status = status;
  writeApps(apps);
  res.json({ ok:true, app: apps[idx] });
});
app.get("/api/stats", requireAuth, (req, res) => {
  const apps = readApps();
  const total = apps.length;
  const pending = apps.filter(a => (a.status || "pending") === "pending").length;
  const approved = apps.filter(a => a.status === "approved").length;
  const rejected = apps.filter(a => a.status === "rejected").length;
  const now = new Date();
  const thisMonth = apps.filter(a => {
    const d = new Date(a.submittedAt || 0);
    return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
  }).length;
  res.json({ total, pending, approved, rejected, thisMonth });
});

app.use("/pdf", requireAuth, express.static(PDF_DIR));

app.use((req, res) => res.status(404).send("Not found"));

app.listen(PORT, "0.0.0.0", () => console.log(`Server running on port ${PORT}`));