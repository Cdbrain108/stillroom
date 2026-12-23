import {
  getFirebaseClient,
  fetchCloudChats,
  saveCloudChat,
  deleteCloudChat,
  persistImageToStorage,
} from "/firebase-client.js";

const $ = (s) => document.querySelector(s);
const input = $("textarea"),
  fileInput = $("#file-input"),
  attachToggle = $("#attach-toggle"),
  attachMenu = $("#attach-menu"),
  uploadBtn = $("#upload"),
  urlWrap = $("#url-wrap"),
  urlInput = $("#url"),
  modelSelect = $("#model"),
  sizeSelect = $("#size"),
  composer = $("#composer");

const ideas = [
  [
    "Product shot",
    "Studio · Lighting",
    "Photograph an amber perfume bottle on an orange plinth in hard afternoon sunlight.",
  ],
  [
    "Cinematic scene",
    "Film still · Wide",
    "A lone red-cloaked explorer in misty green Icelandic mountains, wide cinematic film still.",
  ],
  [
    "3D illustration",
    "Sculptural · Soft 3D",
    "A sculptural chrome flower with five inflated petals against a periwinkle background.",
  ],
];

const DEFAULT_EDIT_MODEL = "google/nano-banana-2.1/edit";

function el(parent, tag, text = "", cls = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  if (cls) node.className = cls;
  parent.append(node);
  return node;
}

function button(parent, text, click, cls = "") {
  const b = el(parent, "button", text, cls);
  b.type = "button";
  b.onclick = click;
  return b;
}

ideas.forEach(([name, subtitle, prompt], i) => {
  const card = button(
    $("#cards"),
    "",
    () => {
      input.value = prompt;
      clearReference();
      urlWrap.hidden = true;
      urlInput.value = "";
      setAttachMenuOpen(false);
      syncAttachState();
      input.focus();
      input.dispatchEvent(new Event("input"));
    },
    "idea-card",
  );
  const frame = el(card, "span", "", "art-frame");
  el(frame, "span", "", "art a" + i);
  const overlay = el(frame, "span", "", "prompt-overlay");
  el(overlay, "span", "Prompt preview", "prompt-kicker");
  el(overlay, "span", `“${prompt}”`, "prompt-text");
  const meta = el(card, "span", "", "idea-meta");
  const copy = el(meta, "span", "", "idea-copy");
  el(copy, "strong", name);
  el(copy, "small", subtitle);
  el(meta, "span", "↗", "idea-arrow");
});

const modeRes = await fetch("/mode");
if (modeRes.status === 401) {
  location.href = "/login";
  throw new Error("Redirecting to sign in.");
}
const { live, engine, authEnabled, cloudEnabled = false, username, models = [] } = await modeRes.json();

const modelMap = new Map(models.map((m) => [m.id, m]));
const createGroup = el(modelSelect, "optgroup");
createGroup.label = "Create (Text → Image)";
const editGroup = el(modelSelect, "optgroup");
editGroup.label = "Edit (Image → Image)";

for (const m of models) {
  const opt = el(m.mode === "edit" ? editGroup : createGroup, "option", m.label);
  opt.value = m.id;
  opt.title = `${m.id} · ${m.note}`;
}

if (authEnabled) {
  $("#logout-form").hidden = false;
  if (username) {
    const logoutSpan = $("#logout span");
    if (logoutSpan) logoutSpan.textContent = `Sign out (${username})`;
  }
}

// Guard prompt typing if session is ever invalidated / signed out.
let sessionLost = false;
function requireSignInNotice() {
  sessionLost = true;
  input.disabled = true;
  $("#send").disabled = true;
  input.placeholder = "Please sign in first to continue…";
  $("#note").textContent = "Please sign in first before sending prompts. Redirecting…";
}

const dryRun = engine === "dry-run";
const agentMode = engine === "agent" || dryRun;
const connected = live || dryRun;
const mediaSrc = url => dryRun && url === "https://preview.invalid/sun.png" ? "/sun.png" : url;
$("#review-choice").hidden = !agentMode;
const userStorageSuffix = username ? "-" + String(username).replace(/[^a-zA-Z0-9._-]/g, "_") : "";
const storage = (agentMode ? "stillroom-"+engine+"-v2" : live ? "stillroom-live-v2" : "stillroom-samples-v2") + userStorageSuffix;
const MAX_CHATS = 50;
let chats = loadChats(),
  current = null,
  editSourceUrl = "",
  pendingFile = null,
  pendingPreviewUrl = "";
const running = new Set();

function ensureChatIds(list) {
  let changed = false;
  for (const c of list) {
    if (!c || typeof c !== "object") continue;
    if (!c.id) {
      c.id = crypto.randomUUID();
      changed = true;
    }
    if (!c.updatedAt) {
      c.updatedAt = Date.now();
      changed = true;
    }
  }
  return changed;
}

function loadChats() {
  try {
    const parsed = JSON.parse(localStorage.getItem(storage) || "[]");
    const list = Array.isArray(parsed) ? parsed : [];
    if (ensureChatIds(list)) {
      try { localStorage.setItem(storage, JSON.stringify(list)); } catch {}
    }
    return list;
  } catch {
    return [];
  }
}

let fbClient = null;
let fbUid = null;

function syncChatToCloud(chat) {
  if (!cloudEnabled || !chat?.id) return;
  if (fbClient && fbUid) {
    saveCloudChat(fbClient, fbUid, { ...chat, updatedAt: Number(chat.updatedAt || Date.now()) }).catch(() => {});
  }
}

function mergeChats(localList, remoteList) {
  const byId = new Map();
  for (const c of localList) if (c?.id) byId.set(c.id, c);
  for (const r of remoteList) {
    if (!r?.id) continue;
    const prev = byId.get(r.id);
    if (!prev || Number(r.updatedAt || 0) >= Number(prev.updatedAt || 0)) {
      byId.set(r.id, r);
    }
  }
  return [...byId.values()]
    .sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0))
    .slice(0, MAX_CHATS);
}

async function loadCloudChats() {
  if (!cloudEnabled || !fbClient || !fbUid) return;
  try {
    const remoteChats = await fetchCloudChats(fbClient, fbUid);
    if (!Array.isArray(remoteChats)) return;
    const merged = mergeChats(chats, remoteChats);
    const prevActiveId = current?.id;
    chats = merged;
    if (prevActiveId) current = chats.find((c) => c.id === prevActiveId) || current;
    try { localStorage.setItem(storage, JSON.stringify(chats)); } catch {}
    render();
  } catch {}
}

async function persistTurnImages(chat, turn) {
  if (!cloudEnabled || !fbClient || !fbUid || !chat?.id || !Array.isArray(turn?.result?.media) || !turn.result.media.length) return;
  let updated = false;
  for (const item of turn.result.media) {
    if (!item?.url || !item.url.startsWith("https://")) continue;
    if (item.url.includes("firebasestorage.googleapis.com") || item.url.includes("storage.googleapis.com")) continue;
    try {
      const persistedUrl = await persistImageToStorage(fbClient, fbUid, chat.id, item.url);
      if (persistedUrl && persistedUrl !== item.url) {
        item.url = persistedUrl;
        updated = true;
      }
    } catch {}
  }
  if (updated) {
    chat.updatedAt = Date.now();
    save(chat);
  }
}

function save(target = current) {
  if (target) {
    if (!target.id) target.id = crypto.randomUUID();
    target.updatedAt = Date.now();
  }
  try {
    localStorage.setItem(storage, JSON.stringify(chats.slice(0, MAX_CHATS)));
  } catch {
    $("#note").textContent = "Browser storage is full. Keep this tab open.";
  }
  if (target?.id) syncChatToCloud(target);
}

if (cloudEnabled) {
  getFirebaseClient().then((fb) => {
    if (!fb) return;
    fbClient = fb;
    fb.authMod.onAuthStateChanged(fb.auth, (user) => {
      fbUid = user?.uid || null;
      if (fbUid) loadCloudChats();
    });
  }).catch(() => {});
  const logoutForm = $("#logout-form");
  if (logoutForm) {
    logoutForm.addEventListener("submit", async () => {
      if (fbClient?.auth) {
        try { await fbClient.authMod.signOut(fbClient.auth); } catch {}
      }
    });
  }
}

$("#mode").textContent = dryRun ? "Dry run · no credits" : agentMode ? "Live · Agent" : live ? "Live · fal" : "Offline samples";
$("#mode").classList.toggle("live", live);
$("#note").textContent = dryRun
  ? "Simulation · Preset results only. Try “Make it better” for a question."
  : live ? "Enter to send · Live requests use fal credits."
  : "Preview with preset images · No uploads or credits used.";
$("#explain").textContent = dryRun
  ? "Simulated questions and approvals. Uploads stay local and results always use a preset image."
  : agentMode ? "The agent can ask about important details. The selected model receives the final brief. Select review to check the brief before generation."
  : live ? "Direct mode sends the brief to one of the six configured image models."
  : "This workspace uses three local examples. Generation and editing require a server connection to fal.";

$("#mode").onclick = $("#help").onclick = () => $("#studio-help").showModal();
$("#dismiss").onclick = () => $("#studio-help").close();
$("#studio-help").addEventListener("click", (e) => {
  if (e.target === $("#studio-help")) $("#studio-help").close();
});
const mobileLayout = matchMedia("(max-width:760px)");
const historyBackdrop = button(document.body,"",()=>toggleHistory(false));
historyBackdrop.id = "history-backdrop";
historyBackdrop.setAttribute("aria-label","Dismiss chat history");
historyBackdrop.tabIndex = -1;
function toggleHistory(open) {
  document.body.classList.toggle("open", open);
  $("main").inert = open;
  $("#menu").setAttribute("aria-expanded",String(open));
  if (open) $("#close").focus();
  else $("#menu").focus({preventScroll:true});
}
$("#menu").onclick = () => {
  if (mobileLayout.matches) toggleHistory(true);
  else document.body.classList.toggle("collapsed");
};
$("#close").onclick = () => toggleHistory(false);
mobileLayout.addEventListener("change",()=>{
  document.body.classList.remove("collapsed");
  if (document.body.classList.contains("open")) toggleHistory(false);
});
document.addEventListener("keydown",e=>{
  if (e.key==="Escape" && document.body.classList.contains("open") && !$("dialog[open]")) toggleHistory(false);
});
function fitKeyboard() {
  const viewport = window.visualViewport;
  if (!viewport || !mobileLayout.matches || viewport.scale!==1) {
    document.body.style.removeProperty("--studio-height");
    return;
  }
  document.body.style.setProperty("--studio-height",viewport.height+"px");
  if (composer.contains(document.activeElement)) {
    requestAnimationFrame(()=>composer.scrollIntoView({block:"nearest"}));
  }
}
window.visualViewport?.addEventListener("resize",fitKeyboard);
fitKeyboard();
$("#new").onclick = () => {
  $("#search").value = "";
  openChat();
};

// Auto-grow textarea softly as user types.
input.addEventListener("input", () => {
  input.style.height = "auto";
  input.style.height = Math.min(input.scrollHeight, 220) + "px";
});

function ensureEditModelSelected() {
  const selected = modelMap.get(modelSelect.value);
  if (selected && selected.mode === "create") {
    modelSelect.value = DEFAULT_EDIT_MODEL;
  }
}

function ensureCreateModelSelected() {
  const selected = modelMap.get(modelSelect.value);
  if (selected && selected.mode === "edit") {
    modelSelect.value = "auto";
  }
}

let filePickerOpen = false;
function setAttachMenuOpen(open) {
  attachMenu.hidden = !open;
  attachToggle.setAttribute("aria-expanded", String(open));
  attachToggle.classList.toggle("open", open);
  syncComposer();
}

attachToggle.onclick = (e) => {
  e.stopPropagation();
  setAttachMenuOpen(attachMenu.hidden);
  if (!attachMenu.hidden) {
    uploadBtn.focus();
  }
};

document.addEventListener("click", (e) => {
  if (!attachMenu.hidden && !e.target.closest(".attach-menu-wrap")) {
    setAttachMenuOpen(false);
  }
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !attachMenu.hidden) {
    setAttachMenuOpen(false);
    attachToggle.focus();
  }
});

uploadBtn.onclick = () => {
  filePickerOpen = true;
  setAttachMenuOpen(false);
  fileInput.click();
};

window.addEventListener("focus", () => {
  if (filePickerOpen) {
    setTimeout(() => {
      filePickerOpen = false;
      syncComposer();
    }, 300);
  }
});

fileInput.onchange = () => {
  filePickerOpen = false;
  const file = fileInput.files?.[0];
  fileInput.value = "";
  if (!file) {
    syncComposer();
    return;
  }
  const type = file.type || ({
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    webp: "image/webp",
  }[file.name.split(".").pop()?.toLowerCase()] || "");
  if (!["image/png", "image/jpeg", "image/webp"].includes(type)) {
    $("#note").textContent = "Choose a PNG, JPEG, or WebP image file.";
    syncComposer();
    return;
  }
  if (file.size > 5 * 1024 * 1024) {
    $("#note").textContent = "Image must be 5 MB or smaller.";
    syncComposer();
    return;
  }
  attachLocalFile(file);
};

$("#attach").onclick = () => {
  setAttachMenuOpen(false);
  urlWrap.hidden = false;
  attachToggle.classList.add("has-ref");
  clearReference();
  ensureEditModelSelected();
  urlInput.focus();
  updatePlaceholder();
};

$("#url-clear").onclick = () => {
  urlWrap.hidden = true;
  urlInput.value = "";
  ensureCreateModelSelected();
  syncAttachState();
  updatePlaceholder();
  input.focus();
};

urlInput.addEventListener("input", () => {
  syncAttachState();
  updatePlaceholder();
  if (urlInput.value.trim()) {
    ensureEditModelSelected();
  }
});

// Follow-up composer stays small until the user starts a new brief.
const followUps = [
  "Describe another image…",
  "Try Edit this on a result…",
  "Try a new idea in golden light…",
  "Upload a photo to edit…",
  "Try a studio product shot…",
  "Try a cinematic portrait…",
];
const reducedTyping = matchMedia("(prefers-reduced-motion: reduce)");
let suggestionTimer;
const expandComposer = button(composer,"↗",()=>input.focus(),"expand-composer");
expandComposer.setAttribute("aria-label","Expand prompt editor");
expandComposer.tabIndex = -1;
expandComposer.addEventListener("pointerdown",e=>{
  e.preventDefault();
  input.focus();
});

function typeSuggestions() {
  clearTimeout(suggestionTimer);
  if (!composer.classList.contains("compact")) return;
  let index = 0;
  let length = 0;
  if (document.hidden || reducedTyping.matches) {
    input.placeholder = followUps[0];
    return;
  }
  function type() {
    if (!composer.classList.contains("compact") || input.value) return;
    const phrase = followUps[index];
    input.placeholder = phrase.slice(0,++length);
    const finished = length >= phrase.length;
    if (finished) {
      index = (index+1) % followUps.length;
      length = 0;
    }
    suggestionTimer = setTimeout(type, finished ? 2450 : 48);
  }
  type();
}

function syncComposer() {
  const last = current?.turns.at(-1);
  const compact = Boolean(last && !last.job && !last.failure && !last.result?.pending &&
    !input.value && !pendingFile && !editSourceUrl && urlWrap.hidden &&
    attachMenu.hidden && !filePickerOpen &&
    !composer.contains(document.activeElement));
  if (compact === composer.classList.contains("compact")) return;
  const main = $("main");
  const nearBottom = main.scrollHeight - main.scrollTop - main.clientHeight < 45;
  composer.classList.toggle("compact",compact);
  expandComposer.hidden = !compact;
  if (compact) typeSuggestions();
  else {
    clearTimeout(suggestionTimer);
    updatePlaceholder();
  }
  if (nearBottom) {
    main.scrollTop = main.scrollHeight;
    composer.ontransitionend = event => {
      if (event.target !== composer || event.propertyName !== "height") return;
      composer.ontransitionend = null;
      if (main.scrollHeight - main.clientHeight - main.scrollTop < 175)
        main.scrollTop = main.scrollHeight;
    };
  } else composer.ontransitionend = null;
}
expandComposer.hidden = true;
composer.addEventListener("focusin",()=>queueMicrotask(syncComposer));
composer.addEventListener("focusout",()=>queueMicrotask(syncComposer));
composer.addEventListener("click",e=>{
  if (e.target===composer || e.target===expandComposer) input.focus();
});
input.addEventListener("input",syncComposer);
reducedTyping.addEventListener("change",typeSuggestions);
document.addEventListener("visibilitychange",typeSuggestions);

function updatePlaceholder() {
  if (composer.classList.contains("compact")) return;
  const last = current?.turns.at(-1);
  if (editSourceUrl || pendingFile || (!urlWrap.hidden && urlInput.value.trim())) {
    input.placeholder = "Describe the edit (e.g., change background to pale green)…";
  } else if (last?.result?.pending && !last.job) {
    input.placeholder = "Respond above to continue…";
  } else if (last?.job) {
    input.placeholder = "Waiting for the current image…";
  } else {
    input.placeholder = current
      ? "Describe another image or click Edit this above…"
      : "Describe the image you want to create…";
  }
}

function revokePreview() {
  if (pendingPreviewUrl) {
    URL.revokeObjectURL(pendingPreviewUrl);
    pendingPreviewUrl = "";
  }
}

function syncAttachState() {
  const hasAny = Boolean(editSourceUrl || pendingFile || (!urlWrap.hidden && urlInput.value.trim()));
  attachToggle.classList.toggle("has-ref", hasAny);
  createGroup.hidden = hasAny;
  editGroup.hidden = !hasAny;
  createGroup.disabled = hasAny;
  editGroup.disabled = !hasAny;
}

function clearReference() {
  revokePreview();
  pendingFile = null;
  editSourceUrl = "";
  const ref = $("#ref");
  ref.replaceChildren();
  ref.hidden = true;
  syncAttachState();
}

function renderRefChip(thumbSrc, labelText) {
  const ref = $("#ref");
  ref.replaceChildren();
  ref.hidden = false;
  const chip = el(ref, "div", "", "ref-chip");
  const thumb = el(chip, "img");
  thumb.src = mediaSrc(thumbSrc);
  thumb.alt = labelText;
  el(chip, "span", labelText);
  button(
    chip,
    "×",
    () => {
      clearReference();
      ensureCreateModelSelected();
      updatePlaceholder();
    },
    "ref-clear",
  );
  ensureEditModelSelected();
  syncAttachState();
  input.focus();
  updatePlaceholder();
}

function attachLocalFile(file) {
  clearReference();
  urlWrap.hidden = true;
  urlInput.value = "";
  pendingFile = file;
  pendingPreviewUrl = URL.createObjectURL(file);
  renderRefChip(pendingPreviewUrl, file.name);
}

function reference(sourceUrl = "") {
  clearReference();
  if (sourceUrl) {
    editSourceUrl = sourceUrl;
    urlWrap.hidden = true;
    urlInput.value = "";
    renderRefChip(sourceUrl, "Editing selected image");
  } else {
    updatePlaceholder();
  }
}

function openChat(chat = null) {
  current = chat;
  if (document.body.classList.contains("open")) toggleHistory(false);
  setAttachMenuOpen(false);
  composer.reset();
  input.style.height = "auto";
  reference();
  urlWrap.hidden = true;
  syncAttachState();
  render();
  $("main").scrollTop = chat ? $("main").scrollHeight : 0;
  if (!chat && !mobileLayout.matches) input.focus();
  else syncComposer();
}

function deleteChat(target) {
  chats = chats.filter((c) => c !== target);
  if (current === target) current = null;
  save(null);
  if (cloudEnabled && fbClient && fbUid && target?.id) {
    deleteCloudChat(fbClient, fbUid, target.id).catch(() => {});
  }
  render();
}

function tick(timer) {
  const seconds = Math.max(0, Math.floor((Date.now() - Number(timer.dataset.start)) / 1000));
  const pad = number => String(number).padStart(2, "0");
  timer.textContent = pad(Math.floor(seconds / 60)) + ":" + pad(seconds % 60);
}

function refreshWaiting(panel, turn) {
  const row = panel.querySelector(".status-row");
  const result = turn.result;
  const status = connected ? result?.progress || "Submitting…" : "Preparing a sample";
  if (row.querySelector("p").textContent !== status) row.querySelector("p").textContent = status;
  const sub = panel.querySelector(".dev-sub");
  if (sub && result?.modelLabel && sub.textContent !== result.modelLabel) {
    sub.textContent = result.modelLabel;
  }
  if (connected && result?.id && result?.model && !row.querySelector("button")) {
    const owner = current;
    button(row, "Cancel", () => cancelTurn(owner, turn), "ghost-btn");
  }
}

const formats = { wide:"16:9", square: "1:1", landscape: "4:3", portrait: "3:4" };

function frameSize(turn) {
  return Object.hasOwn(formats, turn.size) ? turn.size : "auto";
}

// Draw two flowing layers once. Only their transforms animate while polling.
function lightWaves(canvas) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 500 400");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.classList.add("light-waves");
  for (const side of ["cool", "warm"]) {
    const group = document.createElementNS(ns, "g");
    group.classList.add(side);
    for (let i = 0; i < 28; i++) {
      const path = document.createElementNS(ns, "path");
      path.setAttribute("d", `M-170 ${180 + i*7} C70 ${540 - i*4} 230 ${185 + i*9} 360 ${305 + i*3} S620 ${230 - i*6} 710 ${270 + i}`);
      path.setAttribute("opacity", String(0.08 + 0.46 * Math.sin(i * Math.PI / 28)));
      group.append(path);
    }
    svg.append(group);
  }
  canvas.append(svg);
}

function drawWaiting(box, turn) {
  const panel = el(box, "div", "", "waiting");
  panel.dataset.size = frameSize(turn);
  const canvas = el(panel, "div", "", "dev-canvas");
  canvas.setAttribute("aria-hidden", "true");
  el(canvas, "div", "", "dev-aurora");
  lightWaves(canvas);
  el(canvas, "span", formats[panel.dataset.size] || "Auto", "frame-format");
  el(canvas, "div", "", "dev-shimmer");
  const center = el(canvas, "div", "", "dev-center");
  const ring = el(center, "div", "", "aperture-ring");
  const logo = el(ring, "img", "", "aperture-mark");
  logo.alt = "";
  logo.src = "/mark.svg";
  const caption = el(center, "div", turn.url ? "Editing your image" : "Developing your frame", "dev-caption");
  for (let i = 0; i < 3; i++) el(caption, "i", ".");
  const label = modelMap.get(turn.result?.model || turn.model)?.label || "Auto model";
  el(center, "div", label, "dev-sub");

  const row = el(panel, "div", "", "status-row");
  el(row, "span", "", "pulse-dot");
  el(row, "p");
  const timer = el(row, "time");
  timer.dataset.start = turn.startedAt;
  timer.title = "Elapsed time";
  timer.setAttribute("aria-live", "off");
  tick(timer);
  refreshWaiting(panel, turn);
}

let timerId;
function drawQuestion(box,t) {
  const {id,pending:p} = t.result;
  const owner = current;
  const review = p.kind === "approval";
  const popup = el(box,"dialog","","clarify");
  popup.classList.toggle("prompt-review",review);
  popup.setAttribute("aria-labelledby","clarify-title");
  const head = el(popup,"div","","dialog-head");
  const titleBlock = el(head,"div");
  const badge = el(titleBlock,"div","","agent-badge");
  const mark = el(badge,"img");
  mark.src = "/mark.svg";
  mark.alt = "";
  el(badge,"span",review ? "Stillroom · Prompt review" : "Stillroom · Creative brief");
  const heading = review ? (t.url ? "Apply this edit?" : "Generate with this prompt?") : p.prompt || "One quick question";
  el(titleBlock,"h2",heading).id = "clarify-title";
  button(head,"×",()=>popup.close(),"icon-btn").setAttribute("aria-label",review ? "Review later" : "Answer later");
  const reopen = button(box,review ? "Review prompt" : "Answer question",()=>popup.showModal(),"pill-btn primary");
  reopen.setAttribute("aria-haspopup","dialog");
  popup.addEventListener("close",()=>{
    if (reopen.isConnected) reopen.focus();
  });
  queueMicrotask(()=>{
    if (popup.isConnected && !popup.open && current === owner && !t.job) popup.showModal();
  });
  const form = el(popup,"form","","agent-question");
  const body = el(form,"div","","agent-scroll");
  if (review) {
    const model = modelMap.get(t.result.model)?.label || "Selected model";
    const ratio = formats[t.size] ? " · " + formats[t.size] : "";
    el(titleBlock,"p",model + ratio + (live ? " · Uses fal credits" : " · Preview only"),"review-details");
    body.tabIndex = 0;
    if (t.result.notice) el(body,"p",t.result.notice,"error");
    el(body,"div",t.result.text,"review-copy");
  }
  const actions = el(form,"div","","actions");
  function submit(answer) {
    if (t.job || current !== owner) return;
    popup?.close();
    t.startedAt = Date.now();
    t.job = {action:"answer",id,inputId:p.id,target:p.target,key:crypto.randomUUID(),answer};
    drive(current,t);
  }
  if (p.kind === "approval") {
    const copy = body.querySelector(".review-copy");
    let manual = false;
    const modes = el(body,"div","","prompt-modes");
    const describe = button(modes,"Describe changes",()=>switchMode(false));
    const direct = button(modes,"Edit text directly",()=>switchMode(true));
    const context = el(body,"details","","prompt-context");
    el(context,"summary","View current prompt");
    el(context,"p",t.result.text);
    const editor = el(body,"textarea","","review-editor");
    const count = el(body,"small","","review-count");
    const editActions = el(form,"div","","actions edit-actions");
    const saveEdit = button(editActions,"Update prompt",()=>{
      const text = editor.value.trim();
      if (!text || text.length>editor.maxLength) return;
      if (manual && text===t.result.text) return setEditing(false);
      submit({kind:manual ? "revise" : "refine",text});
    },"pill-btn primary");
    button(editActions,"Cancel edit",()=>setEditing(false),"pill-btn");
    editor.oninput = ()=>{
      count.textContent = (manual ? "" : live ? "Uses Agent credits · " : "Simulated revision · ") +
        editor.value.length + " / " + editor.maxLength;
      saveEdit.disabled = !editor.value.trim() || editor.value.length>editor.maxLength;
    };
    let drafts;
    function switchMode(next) {
      drafts[Number(manual)] = editor.value;
      manual = next;
      describe.setAttribute("aria-pressed",String(!manual));
      direct.setAttribute("aria-pressed",String(manual));
      context.hidden = manual;
      context.open = false;
      editor.classList.toggle("change-only",!manual);
      editor.setAttribute("aria-label",manual ? "Edit image prompt" : "What should change?");
      editor.placeholder = manual ? "" : "For example, switch to warm evening light and keep the rest as it is.";
      editor.maxLength = manual ? 3000 : 2000;
      editor.value = drafts[Number(manual)];
      saveEdit.textContent = manual ? "Save changes" : "Update prompt";
      editor.oninput();
      editor.focus();
      body.scrollTop = 0;
    }
    function setEditing(on) {
      copy.hidden = actions.hidden = on;
      modes.hidden = context.hidden = editor.hidden = count.hidden = editActions.hidden = !on;
      titleBlock.querySelector("h2").textContent = on ? "What should change?" : heading;
      if (on) {
        manual = false;
        editor.value = "";
        drafts = ["",t.result.text];
        switchMode(false);
      } else if (popup.open) body.focus();
      body.scrollTop = 0;
    }
    setEditing(false);
    for (const decision of p.accepted_answers) {
      const yes = decision === "approve";
      if (!yes) button(actions,"Edit prompt",()=>setEditing(true),"pill-btn");
      button(actions,yes ? "Approve and generate" : "Reject",
        () => submit({kind:"approval",decision}),yes ? "pill-btn primary" : "pill-btn");
    }
    form.onsubmit = e => e.preventDefault();
  } else {
    const readAnswers = p.questions.map((q,i) => {
      const group = el(body,"fieldset");
      el(group,"legend",q.text);
      const choices = q.options.map(opt => {
        const label = el(group,"label");
        label.style.setProperty("--order", Math.min(group.querySelectorAll("label").length,4));
        const choice = el(label,"input");
        choice.type = q.multiple ? "checkbox" : "radio";
        choice.name = "choice"+i;
        choice.value = opt.id;
        const title = el(label,"span",opt.label);
        if (opt.description) el(title,"small",opt.description,"option-detail");
        return choice;
      });
      const custom = q.allow_text && el(group,"input");
      if (custom) {
        custom.type = "text";
        custom.maxLength = 2000;
        custom.placeholder = "Write your own answer…";
        custom.setAttribute("aria-label",q.text);
      }
      return () => ({question_id:q.id, selected_option_ids:choices.filter(c=>c.checked).map(c=>c.value),
        text:custom ? custom.value.trim() : ""});
    });
    const hint = el(form,"span","","error");
    hint.setAttribute("role","alert");
    el(actions,"button","Continue","pill-btn primary").type = "submit";
    form.onsubmit = e => {
      e.preventDefault();
      const answers = readAnswers.map(read => read());
      if (answers.some(a => !a.text && !a.selected_option_ids.length)) {
        hint.textContent = "Please answer each question to continue.";
        return;
      }
      submit({kind:"answers",answers});
    };
    button(actions,"Answer later",()=>popup.close(),"pill-btn");
    button(actions,"Cancel request",async()=>{
      for (const control of form.elements) control.disabled = true;
      await cancelTurn(owner,t);
      popup.close();
    },"ghost-btn");
    form.append(actions);
  }
}

function drawTurn(parent, t) {
  const box = el(parent, "article", "", "turn");
  const userBubble = el(box, "div", "", "user");
  el(userBubble, "div", t.prompt);
  if (t.url || t.uploadedName) {
    el(
      userBubble,
      "div",
      t.isEditFromChat
        ? "↳ Editing selected result"
        : t.uploadedName
          ? "Uploaded · " + t.uploadedName
          : "Reference · " + t.url,
      "meta-line",
    );
  }

  const head = el(box, "div", "", "assistant-head");
  el(head, "b", live ? "Stillroom" : "Stillroom · preset preview");
  const tagText = t.result?.modelLabel || modelMap.get(t.model)?.label;
  if (tagText) {
    el(head, "span", tagText, "model-tag");
  }

  const r = t.result;
  if (r?.text) el(box, "div", r.text, "assistant-text");

  if (t.failure) {
    el(box, "div", t.failure, "error");
    const actions = el(box, "div", "", "actions");
    if (r?.pending) {
      button(actions, "Refresh request", () => {
        t.job = {action:"check",id:r.id,model:r.model};
        drive(current,t);
      }, "pill-btn");
    }
    if (t.job?.action === "check" && !r?.pending && r?.id) {
      button(actions, "Check same job", () => drive(current, t), "pill-btn");
    }
    if (agentMode && t.job?.action === "create") {
      button(actions, "Retry same request", () => drive(current,t), "pill-btn");
    }
    if (t.job?.action === "create") {
      button(
        actions,
        "Restore prompt",
        () => {
          current.turns.pop();
          if (!current.turns.length) {
            chats = chats.filter((c) => c !== current);
            current = null;
          }
          save();
          render();
          input.value = t.prompt;
          modelSelect.value = t.model || "auto";
          sizeSelect.value = t.size || "auto";
          if (t.isEditFromChat && t.url) {
            reference(t.url);
          } else if (t.url) {
            urlWrap.hidden = false;
            urlInput.value = t.url;
            syncAttachState();
          }
          $("#note").textContent =
            "Check your fal dashboard before retrying to avoid duplicate charges.";
        },
        "pill-btn",
      );
    }
    return;
  }

  if (t.job) {
    drawWaiting(box, t);
    return;
  }

  if (r?.pending) return drawQuestion(box,t);
  if (r?.error) el(box, "div", r.error, "error");
  if (r?.sample !== undefined) {
    const wrap = el(box, "div", "", "media-card");
    wrap.dataset.size = frameSize(t);
    el(wrap, "div", "", "art sample-art a" + r.sample);
    const bar = el(box, "div", "", "edit-prompt-bar");
    el(bar, "span", "Sample preview ready — live mode enables editing on real images.", "edit-prompt-label");
  }

  for (const media of r?.media || []) {
    const wrap = el(box, "div", "", "media-card");
    wrap.dataset.size = frameSize(t);
    const item = el(wrap, "img");
    item.alt = t.prompt;
    item.loading = "lazy";
    item.onerror = () => {
      if (!box.querySelector(".expired")) {
        el(
          box,
          "p",
          "Preview unavailable. The media link may have expired.",
          "expired",
        );
      }
    };
    item.src = mediaSrc(media.url);

    const bar = el(box, "div", "", "edit-prompt-bar");
    bar.classList.add("result-tools");
    const actions = el(bar, "div", "", "actions");
    const message = el(bar,"span","","download-message");
    message.setAttribute("role","status");
    const download = button(actions,"Download",async()=>{
      download.disabled = true;
      message.textContent = "Preparing original…";
      try {
        const response = dryRun ? await fetch("/sun.png") : await fetch("/api/download",{
          method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({url:media.url})
        });
        if (!response.ok) throw Error();
        const blob = await response.blob();
        const ext = {"image/jpeg":"jpg","image/png":"png","image/webp":"webp"}[blob.type];
        if (!ext || !blob.size) throw Error();
        const file = el(document.body,"a");
        const objectUrl = URL.createObjectURL(blob);
        file.href = objectUrl;
        file.download = "Stillroom-"+new Date().toISOString().replace(/\D/g,"").slice(0,14)+"."+ext;
        file.click();
        file.remove();
        setTimeout(()=>URL.revokeObjectURL(objectUrl),60000);
        message.textContent = "Download started";
        setTimeout(()=>{ if (!download.disabled) message.textContent = ""; },3000);
      } catch {
        message.textContent = "Download unavailable. Try Open original to save the image.";
      } finally {
        download.disabled = false;
      }
    },"pill-btn primary download-btn");
    download.title = "Download the original image";
    button(actions, "Edit this", () => reference(media.url), "pill-btn");
    const link = el(actions, "a", "Open original", "pill-btn");
    link.href = item.src;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    const copyBtn = button(
      actions,
      "Copy URL",
      async () => {
        try {
          await navigator.clipboard.writeText(item.src);
          copyBtn.textContent = "Copied";
          setTimeout(() => {
            copyBtn.textContent = "Copy URL";
          }, 1600);
        } catch {
          copyBtn.textContent = "Unavailable";
        }
      },
      "pill-btn",
    );
  }
}

function filterChats() {
  const query = $("#search").value.trim().toLowerCase();
  let matches = 0;
  for (const row of document.querySelectorAll(".chat-row")) {
    row.hidden = !row.querySelector(".chat-link").textContent.toLowerCase().includes(query);
    if (!row.hidden) matches++;
  }
  const empty = $("nav .empty-nav");
  empty.hidden = Boolean(matches);
  empty.textContent = query ? "No matching chats" : "Your chats will appear here.";
}
$("#search").oninput = filterChats;

function render() {
  const nav = $("nav");
  nav.replaceChildren();
  el(nav, "p", "", "empty-nav");
  for (const chat of chats) {
    const row = el(nav, "div", "", "chat-row");
    if (chat === current) row.classList.add("is-active");
    const b = button(row, chat.name, () => openChat(chat), "chat-link");
    b.classList.toggle("selected", chat === current);
    const del = button(
      row,
      "×",
      (e) => {
        e.stopPropagation();
        deleteChat(chat);
      },
      "chat-del",
    );
    del.setAttribute("aria-label", `Delete chat ${chat.name}`);
  }
  filterChats();
  $("#title").textContent = current?.name || "Image studio";
  $("#workspace").classList.toggle("chat", Boolean(current));
  $("#intro").hidden = $("#ideas").hidden = Boolean(current);

  const thread = $("#thread");
  const turns = current?.turns || [];
  if (thread.chat !== current) {
    thread.replaceChildren();
    thread.chat = current;
  }
  while (thread.children.length >= turns.length && thread.lastChild) {
    thread.lastChild.remove();
  }
  for (const turn of turns.slice(thread.children.length)) {
    drawTurn(thread, turn);
  }
  const last = current?.turns.at(-1);
  clearInterval(timerId);
  const timer = thread.querySelector(".waiting time");
  if (timer) timerId = setInterval(() => tick(timer), 1000);
  $("#send").disabled = Boolean(last?.job || last?.result?.pending);
  syncComposer();
  updatePlaceholder();
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function cancelTurn(chat, t) {
  if (!t.result?.id || !t.result?.model) return;
  try {
    const res = await fetch("/api", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "cancel",
        id: t.result.id,
        model: t.result.model,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw Error(data.message || "Could not cancel request.");
    t.result = data;
    if (data.done || data.pending) delete t.job;
    else {
      t.job = {action:"check",id:data.id,model:data.model};
      drive(chat,t);
    }
    delete t.failure;
  } catch (err) {
    t.failure = err.message;
  } finally {
    save();
    if (current === chat) render();
  }
}

// Follow the active result through the image load, without focusing the textarea.
function revealLatestResult(chat, turn) {
  const main = $("main");
  const row = $("#thread .turn:last-child");
  if (!row || current !== chat || chat.turns.at(-1) !== turn) return;
  const listeners = new AbortController();
  const stop = () => listeners.abort();
  for (const event of ["wheel","touchstart","pointerdown","keydown"]) {
    main.addEventListener(event,stop,{passive:true,signal:listeners.signal});
  }
  const reveal = () => requestAnimationFrame(()=>{
    if (listeners.signal.aborted || !row.isConnected || current !== chat ||
        chat.turns.at(-1) !== turn) return;
    main.scrollTo({top:main.scrollHeight,behavior:reducedTyping.matches ? "instant" : "smooth"});
  });
  reveal();
  const image = row.querySelector(".media-card img");
  if (image && !image.complete) {
    image.addEventListener("load",reveal,{once:true,signal:listeners.signal});
    image.addEventListener("error",reveal,{once:true,signal:listeners.signal});
  }
  setTimeout(stop,15000);
}

async function drive(chat, t) {
  if (running.has(t)) return;
  running.add(t);
  t.startedAt ??= Date.now();
  delete t.failure;

  function update() {
    save();
    if (current !== chat) return;
    // Update the status without restarting the animation.
    const panel = $("#thread .turn:last-child .waiting");
    if (panel && t.job && !t.failure && chat.turns.at(-1) === t) {
      refreshWaiting(panel, t);
      return;
    }
    const main = $("main");
    const bottom = main.scrollHeight - main.scrollTop - main.clientHeight < 140;
    render();
    if (!t.job && !t.failure && (t.result?.media?.length || t.result?.sample !== undefined)) {
      revealLatestResult(chat,t);
      if (t.result?.media?.length) persistTurnImages(chat, t);
    } else if (bottom) main.scrollTop = main.scrollHeight;
  }

  update();
  try {
    if (!connected) {
      await delay(550);
      const sample = /flower|chrome|3d/i.test(t.prompt)
        ? 2
        : /mountain|film|green|explorer/i.test(t.prompt)
          ? 1
          : 0;
      t.result = {
        sample,
        modelLabel: "Sample preview",
        text: "Sample image only. Set FAL_KEY on the server to generate or edit live images.",
      };
      delete t.job;
    }

    while (t.job) {
      const res = await fetch("/api", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(t.job),
      });
      if (res.status === 401) {
        requireSignInNotice();
        location.href = "/login";
        return;
      }
      const data = await res.json();
      if (!t.job) return; // A cancellation completed while polling.
      if (!res.ok) throw Error(data.message || "Unable to continue.");
      t.result = data;
      if (data.size) t.size = data.size;
      if (data.needsCheck) {
        t.job = {action:"check",id:data.id,model:data.model};
        throw Error(data.error);
      }
      if (data.done || data.pending) {
        delete t.job;
      } else {
        t.job = { action: "check", id: data.id, model: data.model };
        update();
        await delay(1800);
      }
    }
  } catch (err) {
    if (t.job) t.failure = err.message;
  } finally {
    running.delete(t);
    update();
  }
}

composer.onsubmit = async (e) => {
  e.preventDefault();
  const prompt = input.value.trim();
  if (!prompt || $("#send").disabled || sessionLost) return;
  const externalUrl = urlWrap.hidden ? "" : urlInput.value.trim();
  const fileToUpload = pendingFile;
  const uploadedLabel = fileToUpload ? fileToUpload.name : "";
  const isFromChat = Boolean(editSourceUrl);
  let sourceUrl = editSourceUrl || externalUrl;
  const model = modelSelect.value;
  const size = sizeSelect.value;

  if (fileToUpload && connected) {
    $("#send").disabled = true;
    $("#note").textContent = `Uploading ${fileToUpload.name}…`;
    try {
      const uploadType = fileToUpload.type || ({
        png: "image/png",
        jpg: "image/jpeg",
        jpeg: "image/jpeg",
        webp: "image/webp",
      }[fileToUpload.name.split(".").pop()?.toLowerCase()] || "");
      const res = await fetch("/api/upload", {
        method: "POST",
        headers: { "Content-Type": uploadType },
        body: fileToUpload,
      });
      if (res.status === 401) {
        requireSignInNotice();
        location.href = "/login";
        return;
      }
      const data = await res.json();
      if (!res.ok) throw Error(data.message || "Could not upload image.");
      sourceUrl = data.url;
    } catch (err) {
      $("#note").textContent = err.message;
      $("#send").disabled = false;
      return;
    }
    $("#note").textContent =
      dryRun ? "Simulated upload · Preset only" : "Live requests use fal credits.";
  }

  current ??= { id: crypto.randomUUID(), name: prompt.slice(0, 55), turns: [], createdAt: Date.now(), updatedAt: Date.now() };
  $("#search").value = "";
  chats = [current, ...chats.filter((c) => c !== current)];

  const turn = {
    prompt,
    url: sourceUrl,
    uploadedName: uploadedLabel,
    isEditFromChat: isFromChat,
    model,
    size,
    job: {
      action: "create",
      ...(agentMode ? {key:crypto.randomUUID(), review:$("#review").checked,
        conversation:current.turns.at(-1)?.result?.conversation} : {}),
      prompt,
      url: sourceUrl,
      model,
      size,
    },
  };
  current.turns.push(turn);
  if (composer.contains(document.activeElement)) document.activeElement.blur();
  composer.reset();
  input.style.height = "auto";
  urlWrap.hidden = true;
  setAttachMenuOpen(false);
  clearReference();
  drive(current, turn);
  $("main").scrollTop = $("main").scrollHeight;
};

input.onkeydown = (e) => {
  if (e.key === "Escape" && !input.value) input.blur();
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    composer.requestSubmit();
  }
};

// Migrate pre-editor reviews and recover joined Agent messages without generating.
if (agentMode) {
  for (const chat of chats) {
    const t = chat.turns.at(-1);
    const r = t?.result;
    if (t && !t.job && !t.failure && r?.pending?.kind==="approval" && !r.pending.refinable && r.text) {
      t.job = {action:"restore",key:crypto.randomUUID(),model:r.model,url:t.url,
        text:"STILLROOM_PROMPT: "+r.text,size:t.size,conversation:r.conversation};
      t.startedAt = Date.now();
    } else if (t && !t.job && !t.failure && r?.error === "No final brief received. No image request sent." &&
        /STILLROOM_PROMPT:\s*\S/i.test(r.text)) {
      t.job = {action:"restore",key:crypto.randomUUID(),model:r.model,url:t.url,
        text:r.text,size:t.size,conversation:r.conversation};
      t.startedAt = Date.now();
    }
  }
}
const draft = new URLSearchParams(location.hash.slice(1)).get("draft");
openChat(draft ? null : chats.find((c) => c.turns.at(-1)?.job || c.turns.at(-1)?.result?.pending) || null);
if (draft) {
  input.value = draft.slice(0, 2000);
  input.dispatchEvent(new Event("input"));
  if (!mobileLayout.matches) input.focus();
  history.replaceState(null, "", location.pathname);
}
syncAttachState();
for (const chat of chats) {
  const last = chat.turns.at(-1);
  if (last?.job && !last.failure && (agentMode || last.job.action === "check")) {
    drive(chat, last);
  }
}
