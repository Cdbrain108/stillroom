const $ = (s) => document.querySelector(s);
const input = $("textarea"),
  url = $("#url"),
  format = $("select"),
  composer = $("#composer");
const ideas = [
  [
    "Product shot",
    "Photograph an amber perfume bottle on an orange plinth in hard afternoon sunlight.",
  ],
  [
    "Cinematic scene",
    "A lone red-cloaked explorer in misty green Icelandic mountains, wide cinematic film still.",
  ],
  [
    "3D illustration",
    "A sculptural chrome flower with five inflated petals against a periwinkle background.",
  ],
];
function el(parent, tag, text = "", cls = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = cls;
  parent.append(node);
  return node;
}
function button(parent, text, click) {
  const b = el(parent, "button", text);
  b.type = "button";
  b.onclick = click;
  return b;
}
ideas.forEach(([name, prompt], i) => {
  const card = button($("#cards"), name, () => {
    input.value = prompt;
    format.value = "image";
    input.focus();
  });
  card.prepend(el(card, "span", "", "art a" + i));
});
const { live } = await (await fetch("/mode")).json();
const storage = live ? "stillroom-live-v1" : "stillroom-samples-v1";
let chats = JSON.parse(localStorage.getItem(storage) || "[]"),
  current,
  artifact;
const running = new Set();
const uuid = () => crypto.randomUUID();
function save() {
  try {
    localStorage.setItem(storage, JSON.stringify(chats));
  } catch {
    $("#note").textContent = "Browser storage is full. Keep this tab open.";
  }
}
$("#mode").textContent = live ? "Live · fal" : "Sample mode";
$("#mode").classList.toggle("live", live);
$("#note").textContent = live
  ? "Live generation uses fal credits."
  : "Sample mode shows preset images only. Add FAL_KEY for live generation.";
$("#explain").textContent = live
  ? "Your local server is connected to fal using a server-side key."
  : "Without a key, the app previews one of three sample images based on keywords. It cannot generate or edit media. See README for setup.";
$("#mode").onclick = $("#help").onclick = () => $("dialog").showModal();
$("#dismiss").onclick = () => $("dialog").close();
$("#menu").onclick = () =>
  document.body.classList.toggle(
    matchMedia("(max-width:760px)").matches ? "open" : "collapsed",
  );
$("#close").onclick = () => document.body.classList.remove("open");
$("#new").onclick = () => openChat();
$("#attach").onclick = () => {
  url.hidden = !url.hidden;
  url.value = "";
  if (!url.hidden) {
    reference();
    url.focus();
  }
};
function reference(id) {
  artifact = id;
  const ref = $("#ref");
  ref.replaceChildren();
  ref.hidden = !id;
  if (id) {
    url.hidden = true;
    url.value = "";
    button(ref, "Editing selected result  ×", () => reference());
    input.focus();
  }
}
function openChat(chat) {
  current = chat;
  document.body.classList.remove("open");
  composer.reset();
  reference();
  url.hidden = true;
  render();
  $("main").scrollTop = chat ? $("main").scrollHeight : 0;
  input.focus();
}
function questions(parent, turn, pending) {
  const form = el(parent, "form");
  el(form, "strong", pending.prompt);
  const respond = (answer) => {
    turn.job = {
      action: "answer",
      id: turn.result.id,
      inputId: pending.id,
      answer,
      key: uuid(),
    };
    drive(current, turn);
  };
  if (pending.kind === "approval") {
    for (const decision of pending.accepted_answers)
      button(form, decision === "approve" ? "Approve" : "Reject", () =>
        respond({ kind: "approval", decision }),
      );
    return;
  }
  const read = pending.questions.map((q) => {
    const group = el(form, "fieldset");
    el(group, "legend", q.text);
    for (const opt of q.options) {
      const label = el(group, "label");
      const choice = el(label, "input");
      choice.type = q.multiple ? "checkbox" : "radio";
      choice.name = q.id;
      choice.value = opt.id;
      label.append(
        " " + opt.label + (opt.description ? " — " + opt.description : ""),
      );
    }
    const free = q.allow_text ? el(group, "input") : null;
    if (free) {
      free.placeholder = "Your answer";
      free.maxLength = 2000;
    }
    return () => {
      const text = free?.value.trim();
      return {
        question_id: q.id,
        selected_option_ids: Array.from(
          group.querySelectorAll(":checked"),
          (n) => n.value,
        ),
        ...(text ? { text } : {}),
      };
    };
  });
  const error = el(form, "div", "", "error");
  el(form, "button", "Continue");
  form.onsubmit = (e) => {
    e.preventDefault();
    const answers = read.map((fn) => fn());
    if (answers.some((a) => !a.text && !a.selected_option_ids.length)) {
      error.textContent = "Answer each question to continue.";
      return;
    }
    respond({ kind: "answers", answers });
  };
}
function drawTurn(parent, t) {
  const box = el(parent, "article");
  el(
    box,
    "div",
    t.prompt +
      (t.url ? "\nReference · " + t.url : "") +
      (t.artifact ? "\n↳ Editing a previous result" : ""),
    "user",
  );
  el(box, "b", live ? "Stillroom" : "Stillroom · preset preview");
  const r = t.result;
  if (r?.text) el(box, "div", r.text);
  if (t.failure) {
    el(box, "div", t.failure, "error");
    button(box, "Resume same request", () => drive(current, t));
    if (t.job.action === "answer")
      button(box, "Check latest questions", () => {
        t.job = { action: "check", id: r.id, key: uuid() };
        drive(current, t);
      });
    if (t.job.action === "create")
      button(box, "Restore prompt", () => {
        current.turns.pop();
        if (!current.turns.length) {
          chats = chats.filter((c) => c !== current);
          current = null;
        }
        save();
        render();
        input.value = t.prompt;
        format.value = t.format;
        reference(t.artifact);
        if (t.url) {
          url.hidden = false;
          url.value = t.url;
        }
        $("#note").textContent =
          "A new send may cost credits. Check fal for any existing job first.";
      });
    return;
  }
  if (t.job) {
    el(box, "p", r?.progress || "Starting…");
    return;
  }
  if (r?.pending) questions(box, t, r.pending);
  if (r?.error) el(box, "div", r.error, "error");
  if (r?.sample !== undefined) el(box, "div", "", "art a" + r.sample);
  for (const media of r?.media || []) {
    const item = el(box, media.type === "video" ? "video" : "img");
    if (media.type === "video") item.controls = true;
    else item.alt = t.prompt;
    item.onerror = () => {
      if (!box.querySelector(".expired"))
        el(
          box,
          "p",
          "Preview unavailable. The media link may have expired.",
          "expired",
        );
    };
    item.src = media.url;
    const link = el(box, "a", "Open original");
    link.href = media.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    button(box, "Edit this", () => reference(media.id));
  }
}
function render() {
  $("nav").replaceChildren();
  if (!chats.length) el($("nav"), "p", "Your chats will appear here.");
  for (const chat of chats) {
    const b = button($("nav"), chat.name, () => openChat(chat));
    b.classList.toggle("selected", chat === current);
  }
  $("#title").textContent = current?.name || "Creative agent";
  $("#workspace").classList.toggle("chat", !!current);
  $("#intro").hidden = $("#ideas").hidden = !!current;
  const thread = $("#thread");
  const turns = current?.turns || [];
  // Preserve completed media players while polling a new turn.
  if (thread.chat !== current) {
    thread.replaceChildren();
    thread.chat = current;
  }
  while (thread.children.length >= turns.length && thread.lastChild)
    thread.lastChild.remove();
  for (const turn of turns.slice(thread.children.length))
    drawTurn(thread, turn);
  const last = current?.turns.at(-1);
  $("#send").disabled = !!(last?.job || last?.result?.pending);
  input.placeholder = last?.result?.pending
    ? "Answer the question above…"
    : current
      ? "Describe a change or another idea…"
      : "Describe your idea…";
}
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function drive(chat, t) {
  if (running.has(t)) return;
  running.add(t);
  delete t.failure;
  function update() {
    save();
    if (current !== chat) return;
    const main = $("main");
    const bottom = main.scrollHeight - main.scrollTop - main.clientHeight < 140;
    render();
    if (bottom) main.scrollTop = main.scrollHeight;
  }
  update();
  try {
    if (!live) {
      await delay(650);
      const sample = /flower|chrome|3d/i.test(t.prompt)
        ? 2
        : /mountain|film|green|explorer/i.test(t.prompt)
          ? 1
          : 0;
      t.result = {
        sample,
        text: "Sample image only. Set FAL_KEY to generate or edit your own images and videos.",
      };
      delete t.job;
    }
    while (t.job) {
      const res = await fetch("/api", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(t.job),
      });
      const data = await res.json();
      if (!res.ok) throw Error(data.message || "Unable to continue.");
      if (data.retryInput)
        throw Error(
          "The answer was saved but needs to be sent again. Resume the same request.",
        );
      t.result = data;
      chat.conversation = data.conversation;
      if (data.pending || data.done) delete t.job;
      else {
        t.job = { action: "check", id: data.id, key: uuid() };
        update();
        await delay(2200);
      }
    }
  } catch (err) {
    t.failure = err.message;
  } finally {
    running.delete(t);
    update();
  }
}
composer.onsubmit = (e) => {
  e.preventDefault();
  const prompt = input.value.trim();
  if (!prompt || $("#send").disabled) return;
  current ??= { name: prompt.slice(0, 55), turns: [] };
  chats = [current, ...chats.filter((c) => c !== current)];
  const fields = {
    prompt,
    url: url.value.trim(),
    format: format.value,
    artifact,
  };
  const turn = {
    ...fields,
    job: {
      action: "create",
      ...fields,
      conversation: current.conversation,
      key: uuid(),
    },
  };
  current.turns.push(turn);
  composer.reset();
  url.hidden = true;
  reference();
  drive(current, turn);
  $("main").scrollTop = $("main").scrollHeight;
};
input.onkeydown = (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    composer.requestSubmit();
  }
};
openChat(chats.find((c) => c.turns.at(-1)?.job));
for (const chat of chats) {
  const last = chat.turns.at(-1);
  if (last?.job && !last.failure) drive(chat, last);
}
