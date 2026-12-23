const $ = selector => document.querySelector(selector);
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const intro = $("#intro");
const previewScene = new URLSearchParams(location.search).get("show");

function welcome() {
  if (reduced.matches) return;
  intro.showModal();
  const timer = setTimeout(() => intro.close(), 2470);
  intro.onclose = () => clearTimeout(timer);
}
intro.querySelector("button").onclick = () => intro.close();
$("#replay").onclick = welcome;
if (previewScene === "intro") welcome();
try {
  if (!previewScene && !localStorage.getItem("stillroom-welcome-v1") && !location.hash) {
    welcome();
    localStorage.setItem("stillroom-welcome-v1", "1");
  }
} catch { /* Keep the page usable without storage. */ }

// Mobile hamburger menu
const menu = $("#menu");
function toggleNav(open) {
  menu.setAttribute("aria-expanded", String(open));
  menu.textContent = open ? "Close" : "Menu";
}
menu.onclick = () => toggleNav(menu.getAttribute("aria-expanded") !== "true");
document.addEventListener("click", event => {
  if (event.target !== menu) toggleNav(false);
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && menu.getAttribute("aria-expanded") === "true") {
    toggleNav(false);
    menu.focus();
  }
});

// Continuous scroll-linked parallax + animated slide indicator dots (ZERO blank gaps!)
const slides = [...document.querySelectorAll("main > section.slide")];
const dotLinks = [...document.querySelectorAll(".slide-dots a")];
const heroBackdrop = $("#hero .hero-backdrop");
const heroCopy = $("#hero .copy");
const heroRail = $("#hero .rail");
const guideInstructions = $("#guide .instructions");
const guideExample = $("#guide .example");
const guideBubble = $("#guide .bubble");
const clamp = (v, min = -1, max = 1) => Math.max(min, Math.min(max, v));

let ticking = false;
function updateScrollFX() {
  ticking = false;
  $("header").classList.toggle("solid", scrollY > 40);

  // Highlight active slide dot based on viewport center.
  const mid = scrollY + innerHeight * 0.45;
  let activeIdx = 0;
  slides.forEach((s, i) => {
    if (mid >= s.offsetTop) activeIdx = i;
  });
  dotLinks.forEach((d, i) => d.classList.toggle("active", i === activeIdx));

  for (const slide of slides) {
    const offset = clamp(slide.getBoundingClientRect().top / Math.max(1,innerHeight));
    slide.style.setProperty("--drift", reduced.matches ? "0px" : (offset * 38) + "px");
  }
  if (reduced.matches || innerWidth <= 820) {
    if (heroBackdrop) heroBackdrop.style.transform = "";
    heroCopy.style.transform = heroCopy.style.opacity = "";
    heroRail.style.opacity = "";
    guideInstructions.style.transform = "";
    guideExample.style.transform = "";
    guideBubble.style.transform = "";
    return;
  }

  // Normalized offset: 0 when slide fills viewport, -1 scrolled past, +1 approaching below.
  const vh = Math.max(1, innerHeight);
  const heroOff = clamp((slides[0].getBoundingClientRect().top) / vh);
  const heroLeave = Math.abs(Math.min(0, heroOff));
  if (heroBackdrop) {
    heroBackdrop.style.transform = `translateY(${(heroLeave * 90).toFixed(1)}px) scale(${(1 + heroLeave * 0.1).toFixed(3)})`;
  }
  heroCopy.style.transform = `translateY(${(-heroLeave * 72).toFixed(1)}px)`;
  heroCopy.style.opacity = String(Math.max(0.15, 1 - heroLeave * 1.15).toFixed(3));
  heroRail.style.opacity = String(Math.max(0, 1 - heroLeave * 2.2).toFixed(3));

  // Slide 2 (Mug tutorial): rich opposing parallax glide — stays solid ivory with zero empty void!
  const guideOff = clamp(slides[1].getBoundingClientRect().top / vh);
  const guideAbs = Math.abs(guideOff);
  guideInstructions.style.transform = `translateY(${(guideOff * 54).toFixed(1)}px)`;
  guideExample.style.transform =
    `translateY(${(-guideOff * 48).toFixed(1)}px) scale(${(1 - guideAbs * 0.08).toFixed(3)}) rotate(${(guideOff * 2.8).toFixed(2)}deg)`;
  guideBubble.style.transform = `translateX(-50%) translateY(${(guideOff * 26).toFixed(1)}px)`;
}

function requestScrollFX() {
  if (!ticking) {
    ticking = true;
    requestAnimationFrame(updateScrollFX);
  }
}
addEventListener("scroll", requestScrollFX, { passive: true });
addEventListener("resize", requestScrollFX);
reduced.onchange = requestScrollFX;
updateScrollFX();

// Re-triggerable slide-in reveals for headings, model rows, and gallery wave!
const revealItems = [...document.querySelectorAll("[data-reveal]")];
const modelsSection = $("#models");
if (reduced.matches || !("IntersectionObserver" in window)) {
  revealItems.forEach(el => el.classList.add("in"));
  modelsSection.classList.add("in-view");
} else {
  const obs = new IntersectionObserver(entries => {
    for (const entry of entries) {
      entry.target.classList.toggle("in", entry.isIntersecting);
    }
  }, { threshold: 0.14 });
  revealItems.forEach((el, i) => {
    el.style.transitionDelay = (i % 3) * 70 + "ms";
    obs.observe(el);
  });

}

// Slide 2: Interactive Mug Walkthrough
const mug = "An ivory ceramic mug on a coral backdrop, hard sunlight from the left.";
const stepDuration = 2000;
const steps = [
  ["Describe a scene in Studio. Leave the model on Auto and tap the send arrow.", "Creation prompt", mug, "See the edit"],
  ["Tap Edit this or use + to add a photo. Describe what should change and what to keep.", "Edit prompt · Drag to compare", "Keep the mug and the lighting. Change only the background to sage green.", "See the result"],
  ["Tap Download to save the original. Choose Edit this to make another version in the same chat.", "Edited image", "The background is now sage green. The mug and lighting stay the same.", "Try this prompt"]
];
const tabs = [...document.querySelectorAll("#steps button[aria-pressed]")];
const stepsBar = $("#steps");
const slider = $(".compare input");
slider.oninput = () => $(".compare").style.setProperty("--split", slider.value + "%");
const draftLink = prompt => "/studio#draft=" + encodeURIComponent(prompt);
let currentStep = 0;
let autoTimer = null;
let guideVisible = false;
let userInteracted = reduced.matches;

function stopAutoSteps() {
  clearTimeout(autoTimer);
  autoTimer = null;
  stepsBar.classList.remove("auto-playing");
}

function scheduleNextStep() {
  stopAutoSteps();
  if (!guideVisible || userInteracted || document.hidden) return;
  // Restart progress bar CSS animation cleanly.
  stepsBar.style.setProperty("--step-time",stepDuration+"ms");
  void stepsBar.offsetWidth;
  stepsBar.classList.add("auto-playing");
  autoTimer = setTimeout(() => {
    step((currentStep + 1) % steps.length, false);
  }, stepDuration);
}

function step(i, fromUser = false) {
  currentStep = i;
  const [text, label, sample, action] = steps[i];
  tabs.forEach((tab, j) => tab.setAttribute("aria-pressed", String(i === j)));
  $("#explain").textContent = text;
  if (!reduced.matches) {
    for (const node of [$("#explain"),$("#sample")]) {
      node.animate([{opacity:0,translate:"0 7px"},{opacity:1,translate:"0 0"}],{duration:360,easing:"ease-out"});
    }
  }
  $(".bubble small").textContent = label;
  $("#sample").textContent = sample;
  slider.disabled = i !== 1;
  slider.value = [100, 48, 0][i];
  slider.oninput();
  const next = $("#next");
  next.firstChild.textContent = action + " ";
  next.href = i === 2 ? draftLink(mug) : "#guide";
  next.onclick = i === 2 ? null : event => { event.preventDefault(); step(i + 1, true); };
  if (fromUser) {
    userInteracted = true;
    stopAutoSteps();
  } else {
    scheduleNextStep();
  }
}

tabs.forEach((tab, i) => tab.onclick = () => step(i, true));
slider.addEventListener("pointerdown", () => {
  userInteracted = true;
  stopAutoSteps();
});
document.addEventListener("visibilitychange",scheduleNextStep);
step(0, false);

// Every visit starts on Create, including a return from Models.
if ("IntersectionObserver" in window) {
  const guideObs = new IntersectionObserver(([entry]) => {
    const coverage = entry.intersectionRect.height / Math.min(innerHeight,entry.boundingClientRect.height);
    if (!guideVisible && coverage >= .48) {
      guideVisible = true;
      userInteracted = reduced.matches;
      step(0);
    } else if (guideVisible && coverage < .25) {
      guideVisible = false;
      stopAutoSteps();
      step(0);
    }
  }, {threshold:Array.from({length:21},(_,i)=>i/20)});
  guideObs.observe($("#guide"));
}

// Slide 3: 6 Approved Models
const models = [
  ["FLUX Schnell", "fal-ai/flux/schnell", "Sketch a few directions quickly with the default model."],
  ["FLUX Dev", "fal-ai/flux/dev", "Try a more detailed brief with textures, light and camera angles."],
  ["Nano Banana 2.1", "google/nano-banana-2.1", "Describe where each subject belongs in a scene."],
  ["GPT Image 2", "openai/gpt-image-2", "Try a poster with a short headline in quotes."],
  ["Nano Banana 2.1 Edit", "google/nano-banana-2.1/edit", "Start with an image and describe what should change."],
  ["GPT Image 2 Edit", "openai/gpt-image-2/edit", "Specify which details to preserve while replacing an object."]
];
const modelDetails = [];
for (const [idx, [name, id, note]] of models.entries()) {
  const item = document.createElement("details");
  item.style.transitionDelay = (idx % 4) * 70 + "ms";
  const summary = document.createElement("summary");
  const mark = document.createElement("span");
  mark.className = "model-mark mark-" + [0,1,2,3,2,3][idx];
  mark.setAttribute("aria-hidden","true");
  summary.append(mark, name);
  const desc = document.createElement("p");
  desc.textContent = note;
  const code = document.createElement("code");
  code.textContent = id;
  item.append(summary, desc, code);
  $(id.endsWith("/edit") ? "#models article:last-child" : "#models article:first-child").append(item);
  modelDetails.push(item);
}

// Auto-spotlight each of the 6 models one by one while Slide 3 (#models) is on screen!
let modelIdx = 0;
let modelTimer = null;
let modelsVisible = false;
let userPickedModel = false;

function stopModelSpotlight() {
  clearTimeout(modelTimer);
  modelTimer = null;
  modelsSection.classList.remove("auto-spotlight");
}

function showModel(i) {
  modelIdx = i;
  modelDetails.forEach((d, j) => { d.open = i === j; });
}

function scheduleNextModel() {
  stopModelSpotlight();
  if (!modelsVisible || userPickedModel || reduced.matches) return;
  void modelsSection.offsetWidth;
  modelsSection.classList.add("auto-spotlight");
  modelTimer = setTimeout(() => {
    showModel((modelIdx + 1) % modelDetails.length);
    scheduleNextModel();
  }, 3200);
}

modelDetails.forEach((d, i) => {
  d.querySelector("summary").addEventListener("click", () => {
    userPickedModel = true;
    stopModelSpotlight();
    // Keep accordion tidy when user interacts manually.
    modelDetails.forEach((other, j) => { if (j !== i) other.open = false; });
  });
});

// Move the real heading from the middle of the viewport into its final place.
const modelTitle = $("#models h2");
const modelMotion = [];
function finishModelIntro() {
  for (const animation of modelMotion.splice(0)) animation.cancel();
  modelsSection.classList.remove("presenting");
}
function presentModels() {
  finishModelIntro();
  modelsSection.classList.add("in-view");
  if (!userPickedModel) showModel(modelIdx);
  if (reduced.matches || !modelTitle.animate) return;
  const section = modelsSection.getBoundingClientRect();
  const title = modelTitle.getBoundingClientRect();
  const x = section.left + section.width / 2 - title.left - title.width / 2;
  const y = section.top + Math.min(section.height, innerHeight) * .52 - title.top - title.height / 2;
  const zoom = Math.min(1.85, innerWidth * .86 / title.width);
  const centered = "translate("+x+"px,"+y+"px) scale("+zoom+")";
  modelsSection.classList.add("presenting");
  const move = modelTitle.animate([
    { transform:centered, clipPath:"inset(0 51%)", opacity:0 },
    { transform:centered, clipPath:"inset(0 -10%)", opacity:1, offset:.3 },
    { transform:centered, clipPath:"inset(0 -10%)", opacity:1, offset:.61, easing:"cubic-bezier(.68,0,.18,1)" },
    { transform:"none", clipPath:"inset(0 -10%)", opacity:1 }
  ],{duration:1620,fill:"backwards"});
  modelMotion.push(move);
  const reveal = (node, delay, dx) => modelMotion.push(node.animate([
    {opacity:0, transform:"translate("+dx+"px,16px)",clipPath:"inset(0 0 100% 0)"},
    {opacity:1, transform:"none",clipPath:"inset(0)"}
  ],{duration:530,delay,fill:"backwards",easing:"cubic-bezier(.16,1,.3,1)"}));
  modelsSection.querySelectorAll("small,.chapter-inner > p,h3").forEach((el,i)=>reveal(el,1290+55*i,0));
  modelDetails.forEach((el,i)=>reveal(el,1510+(i%4)*90+(i>=4?45:0),i<4?-22:22));
  modelTimer = setTimeout(() => {
    finishModelIntro();
    scheduleNextModel();
  },2350);
}
for (const event of ["pointerdown","focusin"]) modelsSection.addEventListener(event,finishModelIntro);
if ("IntersectionObserver" in window) {
  const msObs = new IntersectionObserver(([entry]) => {
    const visible = entry.intersectionRect.height >= Math.min(innerHeight,entry.boundingClientRect.height)*.48;
    if (visible && !modelsVisible) {
      modelsVisible = true;
      presentModels();
    } else if (!entry.isIntersecting) {
      modelsVisible = false;
      finishModelIntro();
      stopModelSpotlight();
      modelsSection.classList.remove("in-view");
    }
  }, {threshold:[0,.1,.2,.3,.4,.5,.6,.8]});
  msObs.observe(modelsSection);
}

// Slide 4: Sample Gallery with Prompt Hover Previews
const examples = [
  ["mist", "Alpine mist", "A red-cloaked explorer above a valley in Iceland. Golden light cuts through mist over the moss-covered peaks."],
  ["arch", "High noon", "A monumental terracotta arch in an empty desert, sharp shadows and a cloudless sky."],
  ["car", "Coastal drive", "An ivory vintage coupe on a winding cliff road above the turquoise Italian coast, photographed from above."],
  ["flower", "After rain", "A macro photograph of an orange poppy covered in dewdrops against deep green foliage."],
  ["sun", "Solstice", "A figure in flowing red silk on a reflective salt lake beneath an enormous amber sun. Teal mountains at dusk."],
  ["", "Coral study", mug],
  ["amber", "Amber", "An amber perfume bottle on a sunlit orange plinth, warm gradients and a hard diagonal shadow."],
  ["chrome", "Liquid chrome", "A sculptural five-petal flower made of mirror-polished silver against a midnight blue and lavender gradient."]
];
const dialog = $("#detail");
dialog.querySelector(".close").onclick = () => dialog.close();
dialog.addEventListener("click", (e) => {
  if (e.target === dialog) dialog.close();
});
function showSample([art, title, prompt]) {
  $("#detail .tile").className = "tile " + art;
  const edit = art === "mist";
  $("#detail .description small").textContent = edit ? "Photo edit example" : "Sample prompt";
  if (edit) prompt = "Place me on a misty cliff in Iceland. Keep my red cloak and add golden light on the mountains.";
  $("#detail h3").title = edit ? "Use + in Studio to attach your own photo." : "";
  $("#detail a").firstChild.textContent = edit ? "Try with your photo " : "Use prompt ";
  $("#detail h3").textContent = title;
  $("#detail p").textContent = prompt;
  $("#detail a").href = draftLink(prompt);
  $("#copy").textContent = "Copy prompt";
  $("#copy").onclick = async () => {
    try {
      await navigator.clipboard.writeText(prompt);
      $("#copy").textContent = "Copied";
    } catch {
      const range = document.createRange();
      range.selectNodeContents($("#detail p"));
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      $("#copy").textContent = "Use device copy";
    }
  };
  dialog.showModal();
}
// Keep the photo edit accessible from the first slide.
const order = [0, 1, 5, 2, 3, 7, 4, 6];
const heroSlides = [...document.querySelectorAll(".hero-slide")];
const heroBars = [...document.querySelectorAll(".hero-bars button")];
const heroCaption = $("#solstice");
const showcase = [...examples,
  ["sky", "Sky tide", "A majestic humpback whale drifting through rose-gold clouds at dawn, with indigo storm shadows and distant birds."],
  ["falls", "Glacier falls", "A hiker in a yellow coat watches a turquoise waterfall tumble between Icelandic basalt cliffs. Mist hangs in the valley."]
];
const heroMap = [4, 2, 1, 0, 8, 6, 7, 9]; // maps hero slide index -> examples[] index
const headlines = [
  ["Imagine it.", "Reimagine it."],
  ["Take the coast.", "Chase the light."],
  ["Shape space.", "Carve light."],
  ["Into the mist.", "Find a story."],
  ["Lift the ocean.", "Fill the sky."],
  ["Pour sunlight.", "Bottle amber."],
  ["Bend metal.", "Grow a flower."],
  ["Follow the roar.", "Find stillness."]
];
// Keep copy with its artwork, independent of playback order.
const sceneCopy = {
  sun: ["Create an image from a prompt.", "Upload a photo to edit it in chat."],
  car: ["Start with a coastal road.", "Add a vintage car in golden light."],
  amber: ["Upload a product shot.", "Keep the bottle. Warm up the light."],
  arch: ["Describe a desert arch.", "Choose the angle and the shadows."],
  mist: ["Start with your own photo.", "Trade a plain wall for a misty cliff."],
  falls: ["Give the scene a sense of scale.", "Add a lone hiker beside the falls."],
  sky: ["Create a world beyond the lens.", "Let a whale swim through clouds."],
  chrome: ["Reimagine a familiar shape.", "Turn soft petals into silver."]
};

const labels = heroBars.map(button => button.getAttribute("aria-label"));
heroBars.forEach((button,index)=>button.setAttribute("aria-label",labels[order[index]]));
let heroIdx = 0;
let heroTimer = null;
let paused = reduced.matches;
const pauseHero = $("#pauseHero");
function syncPlayback() {
  const stopped = paused || document.hidden || !!document.querySelector("dialog[open]") || !heroVisible;
  pauseHero.textContent = paused ? "▷" : "Ⅱ";
  pauseHero.setAttribute("aria-label", paused ? "Play slideshow" : "Pause slideshow");
  $(".hero-bars").classList.toggle("stopped", stopped);
  scheduleHeroSlide();
}
let heroVisible = true;
pauseHero.onclick = () => { paused = !paused; syncPlayback(); };
document.addEventListener("visibilitychange", syncPlayback);
new IntersectionObserver(([entry]) => {
  heroVisible = entry.isIntersecting;
  syncPlayback();
}).observe($("#hero"));
const modalObserver = new MutationObserver(syncPlayback);
document.querySelectorAll("dialog").forEach(d => modalObserver.observe(d,{attributes:true,attributeFilter:["open"]}));

function setHeroSlide(i, resetTimer = false) {
  const previous = order[heroIdx];
  heroIdx = i;
  const scene = order[i];
  const title = $("#hero h1");
  const line = document.createElement("i");
  line.textContent = headlines[scene][1];
  const moving = previous !== scene && !reduced.matches && !intro.open;
  title.querySelector(".departing")?.remove();
  const outgoing = title.querySelector(".current-line");
  const incoming = document.createElement("span");
  incoming.className = "current-line";
  incoming.append(headlines[scene][0], document.createElement("br"), line);
  title.replaceChildren(incoming);
  if (moving && outgoing) {
    outgoing.className = "departing";
    outgoing.setAttribute("aria-hidden","true");
    title.append(outgoing);
    const fade = outgoing.animate([{opacity:1},{opacity:0,transform:"translateY(-9px)"}],{duration:390,fill:"forwards"});
    fade.onfinish = () => outgoing.remove();
    incoming.animate([{opacity:0,transform:"translateY(10px)"},{opacity:1,transform:"none"}],{duration:560,delay:270,fill:"backwards",easing:"ease-out"});
  }
  heroSlides.forEach((s,j) => {
    s.classList.toggle("hold-frame", moving && j === previous);
    s.classList.toggle("is-active", j === scene);
  });
  heroBars.forEach((b, j) => {
    b.setAttribute("aria-pressed", String(i === j));
    b.classList.remove("is-active");
    if (j === i) {
      void b.offsetWidth;
      b.classList.add("is-active");
    }
  });
  const ex = showcase[heroMap[scene]];
  const [first, second] = sceneCopy[ex[0]];
  const caption = document.createElement("span");
  caption.append(first, document.createElement("br"), second);
  $("#scene-copy").replaceChildren(caption);
  if (moving) {
    caption.animate([{opacity:0,translate:"0 4px"},{opacity:1,translate:"0 0"}],
      {duration:370,delay:245,fill:"backwards",easing:"ease-out"});
  }
  $("#mistDemo").hidden = scene !== 3;
  $("#seeEdit").textContent = scene === 3 ? "View edit prompt →" : "See a photo edit →";
  $("#mistDemo").onclick = () => showSample(ex);
  heroCaption.textContent = `${ex[1]}   /   View prompt ＋`;
  heroCaption.onclick = () => showSample(ex);
  if (resetTimer) scheduleHeroSlide();
}

function scheduleHeroSlide() {
  clearTimeout(heroTimer);
  if (paused || document.hidden || !heroVisible || document.querySelector("dialog[open]") || heroSlides.length < 2) return;
  heroTimer = setTimeout(() => {
    setHeroSlide((heroIdx + 1) % heroSlides.length, true);
  }, 3000);
}

heroBars.forEach((b, i) => {
  b.onclick = () => setHeroSlide(i, true);
});
// Handle horizontal gestures without consuming vertical scrolling or pinch zoom.
const heroSurface = $("#hero");
let touchStart;
heroSurface.addEventListener("touchstart",e=>{
  touchStart = e.touches.length===1 && !e.target.closest("button,a") ? e.touches[0] : null;
},{passive:true});
heroSurface.addEventListener("touchcancel",()=>{touchStart=null;});
heroSurface.addEventListener("touchend",e=>{
  const start = touchStart;
  touchStart=null;
  if (!start || e.touches.length || !matchMedia("(max-width:820px)").matches) return;
  const dx = e.changedTouches[0].clientX-start.clientX;
  const dy = e.changedTouches[0].clientY-start.clientY;
  if (Math.abs(dx)>48 && Math.abs(dx)>Math.abs(dy)*1.6)
    setHeroSlide((heroIdx+(dx<0 ? 1 : -1)+heroSlides.length)%heroSlides.length,true);
},{passive:true});
$("#seeEdit").onclick = () => {
  if (order[heroIdx] === 3) return showSample(showcase[heroMap[3]]);
  paused = true;
  setHeroSlide(order.indexOf(3));
  syncPlayback();
  $("#mistDemo").focus({preventScroll:true});
};
if (previewScene === "mist") {
  paused = true;
  setHeroSlide(order.indexOf(3));
  syncPlayback();
} else {
  setHeroSlide(0, true);
}
examples.forEach((example, idx) => {
  const button = document.createElement("button");
  button.style.transitionDelay = (idx % 3) * 75 + Math.floor(idx / 3) * 95 + "ms";
  const frame = document.createElement("b");
  const tile = document.createElement("span");
  tile.className = "tile " + example[0];
  const peek = document.createElement("span");
  peek.className = "prompt-peek";
  const kicker = document.createElement("em");
  kicker.textContent = "Prompt preview";
  const text = document.createElement("span");
  text.textContent = "“" + example[2] + "”";
  peek.append(kicker, text);
  frame.append(tile, peek);
  button.append(frame, document.createTextNode(example[1]));
  button.onclick = () => showSample(example);
  $(".grid").append(button);
});

// Observe gallery cards for staggered wave entrance!
const galleryCards = [...document.querySelectorAll("#gallery .grid button")];
if (reduced.matches || !("IntersectionObserver" in window)) {
  galleryCards.forEach(el => el.classList.add("in"));
} else {
  const gObs = new IntersectionObserver(entries => {
    for (const entry of entries) {
      entry.target.classList.toggle("in", entry.isIntersecting);
    }
  }, { threshold: 0.05 });
  galleryCards.forEach(el => gObs.observe(el));
}

// Dedicated Sign-in / Account Pop-up Modal (shows email/username in header once signed in).
const signinModal = $("#signin-modal");
if (signinModal) {
  let authEnabled = true;
  let firebaseEnabled = false;
  let isSignupMode = false;
  let activeUser = null;
  let pendingStudioUrl = null;
  let fbModulePromise = null;
  const authButtons = [...document.querySelectorAll("[data-open-signin]")];
  const switchWrap = $("#signin-switch-wrap");
  const googleWrap = $("#signin-google-wrap");
  const googleBtn = $("#google-signin-btn");
  const switchBtn = $("#signin-switch");
  const switchPrompt = $("#signin-switch-prompt");
  const kickerEl = $("#signin-kicker");
  const descEl = $("#signin-desc");
  const userLabel = $("#modal-user-label");
  const userInput = $("#modal-user");
  const passInput = $("#modal-pass");
  const submitBtn = $("#signin-submit");

  function loadFb() {
    if (!fbModulePromise) fbModulePromise = import("/firebase-client.js");
    return fbModulePromise;
  }

  function applyAuthModeUI() {
    if (firebaseEnabled) {
      userLabel.textContent = isSignupMode ? "Email" : "Email or username";
      userInput.type = isSignupMode ? "email" : "text";
      userInput.placeholder = isSignupMode ? "you@example.com" : "you@example.com";
      userInput.autocomplete = isSignupMode ? "email" : "username";
      if (switchWrap) switchWrap.hidden = false;
      if (googleWrap) googleWrap.hidden = false;
      if (isSignupMode) {
        if (kickerEl) kickerEl.textContent = "Create account";
        if (descEl) descEl.textContent = "Create an account to save your chats and images across devices.";
        passInput.autocomplete = "new-password";
        submitBtn.innerHTML = "Create account <span>↗</span>";
        if (switchPrompt) switchPrompt.textContent = "Already have an account?";
        if (switchBtn) switchBtn.textContent = "Sign in";
      } else {
        if (kickerEl) kickerEl.textContent = "Stillroom account";
        if (descEl) descEl.textContent = "Sign in with your email and password to enter the studio.";
        passInput.autocomplete = "current-password";
        submitBtn.innerHTML = "Enter Stillroom <span>↗</span>";
        if (switchPrompt) switchPrompt.textContent = "New to Stillroom?";
        if (switchBtn) switchBtn.textContent = "Create account";
      }
    } else {
      userLabel.textContent = "Username";
      userInput.type = "text";
      userInput.placeholder = "reviewer";
      userInput.autocomplete = "username";
      if (switchWrap) switchWrap.hidden = true;
      if (googleWrap) googleWrap.hidden = true;
      if (kickerEl) kickerEl.textContent = "Reviewer workspace";
      if (descEl) descEl.textContent = "Sign in with your reviewer credentials to enter the studio.";
      submitBtn.innerHTML = "Enter Stillroom <span>↗</span>";
    }
  }

  if (switchBtn) {
    switchBtn.onclick = () => {
      isSignupMode = !isSignupMode;
      $("#signin-error").hidden = true;
      applyAuthModeUI();
      userInput.focus();
    };
  }

  function applyAuthUI() {
    for (const btn of authButtons) {
      if (activeUser) {
        btn.textContent = activeUser;
        btn.classList.add("is-user");
        btn.setAttribute("aria-label", `Signed in as ${activeUser}`);
      } else {
        btn.textContent = "Sign in";
        btn.classList.remove("is-user");
        btn.removeAttribute("aria-label");
      }
    }
    $("#signin-form").hidden = Boolean(activeUser);
    $("#signin-signed-in").hidden = !activeUser;
    if (activeUser) $("#signin-user-name").textContent = activeUser;
    $("#signin-local-note").hidden = authEnabled;
    submitBtn.disabled = !authEnabled;
    applyAuthModeUI();
  }

  async function syncAuthStatus() {
    try {
      const res = await fetch("/auth-status");
      if (res.ok) {
        const data = await res.json();
        authEnabled = Boolean(data.authEnabled);
        firebaseEnabled = Boolean(data.firebaseEnabled);
        activeUser = data.authenticated ? data.username : null;
      }
    } catch { /* Keep default form state if check fails. */ }
    applyAuthUI();
  }
  syncAuthStatus().then(() => {
    const params = new URLSearchParams(location.search);
    if (params.get("signin") === "1" && !activeUser && authEnabled) {
      history.replaceState(null, "", location.pathname);
      openSignin("/studio");
    }
  });

  const signoutForm = $("#signout-form");
  if (signoutForm) {
    signoutForm.addEventListener("submit", async () => {
      if (firebaseEnabled) {
        try {
          const { getFirebaseClient } = await loadFb();
          const fb = await getFirebaseClient();
          if (fb?.auth) await fb.authMod.signOut(fb.auth);
        } catch {}
      }
    });
  }

  signinModal.querySelector(".close").onclick = () => { pendingStudioUrl = null; signinModal.close(); };
  signinModal.addEventListener("click", (e) => {
    if (e.target === signinModal) { pendingStudioUrl = null; signinModal.close(); }
  });
  async function openSignin(nextUrl = null) {
    pendingStudioUrl = nextUrl;
    toggleNav(false);
    await syncAuthStatus();
    if (activeUser && pendingStudioUrl) {
      const target = pendingStudioUrl;
      pendingStudioUrl = null;
      location.href = target;
      return;
    }
    $("#signin-error").hidden = true;
    signinModal.showModal();
    if (authEnabled && !activeUser) userInput.focus();
  }
  authButtons.forEach(btn => { btn.onclick = () => openSignin(null); });
  document.addEventListener("click", (e) => {
    const studioLink = e.target.closest('a[href^="/studio"]');
    if (!studioLink || !authEnabled || activeUser) return;
    e.preventDefault();
    if (dialog.open) dialog.close();
    openSignin(studioLink.getAttribute("href"));
  });

  function friendlyFirebaseError(err) {
    const code = err?.code || "";
    if (code.includes("invalid-credential") || code.includes("wrong-password") || code.includes("user-not-found")) {
      return "Invalid email or password.";
    }
    if (code.includes("email-already-in-use")) return "An account with this email already exists. Try signing in.";
    if (code.includes("weak-password")) return "Password must be at least 6 characters.";
    if (code.includes("invalid-email")) return "Enter a valid email address.";
    if (code.includes("popup-closed-by-user")) return "Sign-in popup was closed. Please try again.";
    if (code.includes("unauthorized-domain")) return "Add this site's domain under Firebase Authentication → Settings → Authorized domains.";
    return err?.message || "Could not sign in right now.";
  }

  if (googleBtn) {
    googleBtn.onclick = async () => {
      if (!firebaseEnabled) return;
      const errEl = $("#signin-error");
      errEl.hidden = true;
      googleBtn.disabled = true;
      submitBtn.disabled = true;
      try {
        const { getFirebaseClient, exchangeFirebaseSession } = await loadFb();
        const fb = await getFirebaseClient();
        if (!fb) throw new Error("Firebase is unavailable right now.");
        const provider = new fb.authMod.GoogleAuthProvider();
        provider.setCustomParameters({ prompt: "select_account" });
        const cred = await fb.authMod.signInWithPopup(fb.auth, provider);
        await exchangeFirebaseSession(cred.user);
        activeUser = cred.user.displayName || cred.user.email || "Google user";
        applyAuthUI();
        const target = pendingStudioUrl;
        pendingStudioUrl = null;
        signinModal.close();
        if (target) location.href = target;
      } catch (err) {
        errEl.textContent = err?.code ? friendlyFirebaseError(err) : err.message;
        errEl.hidden = false;
      } finally {
        googleBtn.disabled = false;
        submitBtn.disabled = !authEnabled;
      }
    };
  }

  $("#signin-form").onsubmit = async (e) => {
    if (!authEnabled) { e.preventDefault(); return; }
    e.preventDefault();
    const errEl = $("#signin-error");
    errEl.hidden = true;
    submitBtn.disabled = true;
    const enteredUser = userInput.value.trim();
    const enteredPass = passInput.value;
    try {
      const looksLikeEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(enteredUser);
      if (firebaseEnabled && (isSignupMode || looksLikeEmail)) {
        const { getFirebaseClient, exchangeFirebaseSession } = await loadFb();
        const fb = await getFirebaseClient();
        if (!fb) throw new Error("Firebase is unavailable right now.");
        const cred = isSignupMode
          ? await fb.authMod.createUserWithEmailAndPassword(fb.auth, enteredUser, enteredPass)
          : await fb.authMod.signInWithEmailAndPassword(fb.auth, enteredUser, enteredPass);
        await exchangeFirebaseSession(cred.user);
        activeUser = cred.user.email || enteredUser;
      } else {
        const res = await fetch("/login", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({
            username: enteredUser,
            password: enteredPass,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || "Invalid username or password.");
        activeUser = enteredUser;
      }
      applyAuthUI();
      const target = pendingStudioUrl;
      pendingStudioUrl = null;
      signinModal.close();
      if (target) location.href = target;
    } catch (err) {
      errEl.textContent = err?.code ? friendlyFirebaseError(err) : err.message;
      errEl.hidden = false;
      submitBtn.disabled = false;
    }
  };
}

for (const [section, stop] of [["#models",()=>{userPickedModel=true;stopModelSpotlight()}],["#guide",()=>{userInteracted=true;stopAutoSteps()}]]) {
  for (const event of ["focusin","pointerdown"]) {
    $(section).addEventListener(event,stop);
  }
}


