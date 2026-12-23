import { BadRequestError, buildModelInput, resolveModel, ALLOWED_MODELS, runAction, validateHttpsUrl } from "./agent.js";

const ratios = { square: "1:1", landscape: "4:3", portrait: "3:4" };
function identifier(value) {
  if (typeof value !== "string" || !/^[a-zA-Z0-9_.:-]{1,200}$/.test(value) || value.startsWith(".")) {
    throw new BadRequestError("Invalid response or conversation identifier.");
  }
  return value;
}

export function agentRequest(body) {
  const url = validateHttpsUrl(body.url || "");
  const model = resolveModel({model:body.model, hasSourceImage:!!url});
  buildModelInput(model, {prompt:body.prompt, sourceUrl:url, size:body.size});
  // Agent only drafts text. Never approve an Agent media operation.
  const settings = {reviewBeforeGenerating:true};
  if (Object.hasOwn(ratios,body.size)) settings.preferences = {aspect_ratio:ratios[body.size]};
  const content = [{
    type:"input_text",
    text:[
      "Could you help me write a prompt for a single still image? I only need the written brief here.",
      url ? "This is an edit of the attached photo. Keep everything outside the requested changes intact." :
        "This is for a new image. If a photo is needed for an edit, let me know instead.",
      "If a key detail would change the result, please ask one short clarification in my language with choices and room for my own answer. Otherwise use reasonable defaults.",
      "When ready, please give me the final prompt on its own, starting with STILLROOM_PROMPT: and preserving any exact lettering and exclusions.",
      "User brief: " + body.prompt.trim(),
    ].join("\n"),
  }];
  if (url) content.push({type:"input_image",image_url:url});
  return {
    ...(body.conversation ? {conversation:identifier(body.conversation)} : {}),
    input:[{role:"user",content}],
    fal:{on_ambiguity:"ask",generation_settings_overrides:settings},
  };
}

function checkedAnswer(pending, answer) {
  if (pending.kind === "approval") {
    if (answer?.kind !== "approval" || !["approve","reject"].includes(answer.decision) ||
        !pending.accepted_answers.includes(answer.decision)) {
      throw new BadRequestError("Choose an available review decision.");
    }
    return {kind:"approval", decision:answer.decision};
  }
  if (answer?.kind !== "answers" || !Array.isArray(answer.answers)) {
    throw new BadRequestError("Please answer the agent's question.");
  }
  return {kind:"answers", answers:pending.questions.map(q => {
    const entry = answer.answers.find(a => a?.question_id === q.id);
    const ids = entry?.selected_option_ids ?? [];
    const text = typeof entry?.text === "string" ? entry.text.trim() : "";
    if (!Array.isArray(ids) || ids.some(id => !q.options.some(x => x.id === id)) ||
        (!q.multiple && ids.length > 1) || (!q.allow_text && text) ||
        text.length > 2000 || (!text && !ids.length)) {
      throw new BadRequestError("Check your answer and select an available option.");
    }
    return {question_id:q.id,selected_option_ids:[...new Set(ids)],...(text ? {text} : {})};
  })};
}

const opts = {timeoutMs:30000};
// The SDK concatenates assistant messages, including earlier clarification text.
function finalBrief(text) {
  const marker = /(?:^|[^a-z0-9_])(?:\*\*)?STILLROOM_PROMPT\s*:(?:\*\*)?\s*/gi;
  const last = [...String(text).matchAll(marker)].at(-1);
  return last ? text.slice(last.index + last[0].length).trim() : "";
}

const ttl = 2 * 60 * 60 * 1000;

// One server-owned turn binds the source, endpoint and review decision.
// Serialize polls, replays and answers to avoid duplicate queue submissions.
export function createAgentRunner(client) {
  const turns = new Map();

  return async function run(body) {
    if (!body || !["create","restore","check","answer","cancel"].includes(body.action))
      throw new BadRequestError("Expected a Studio action.");
    const create = ["create","restore"].includes(body.action);
    const id = identifier(create ? body.key : body.id);
    for (const [key,turn] of turns) {
      if (!turn.busy && Date.now()-turn.touched > ttl) turns.delete(key);
    }
    let turn = turns.get(id);
    if (!turn) {
      if (!create) throw new BadRequestError("Session expired. Check your existing job before starting another.");
      const restored = body.action === "restore" ? finalBrief(body.text) : null;
      if (restored === "") throw new BadRequestError("No saved brief available.");
      const request = agentRequest(restored ? {...body,prompt:restored} : body);
      const model = resolveModel({model:body.model,hasSourceImage:!!body.url});
      if (turns.size >= 500) throw new BadRequestError("Studio is busy. Please try again later.");
      turn = {id,model,request,url:body.url || "",size:body.size,requestedSize:body.size,review:body.review===true,
        busy:0,tail:Promise.resolve(),touched:Date.now()};
      if (restored) {
        turn.review = true;
        turn.conversation = body.conversation;
        ready(turn,restored);
      }
      turns.set(id,turn);
    }
    turn.busy++;
    const result = turn.tail.then(()=>advance(client,turn,body));
    turn.tail = result.then(()=>{},()=>{});
    try { return await result; }
    finally { turn.busy--; turn.touched = Date.now(); }
  };
}

function view(t, fields) {
  t.last = {id:t.id,model:t.model,modelLabel:ALLOWED_MODELS[t.model].label,
    conversation:t.conversation,size:t.size,media:[],done:false,text:t.prompt || "",...fields};
  return t.last;
}

async function advance(client,t,b) {
  const api = client.agent.responses;
  if (b.action==="restore") return t.last;
  if (t.last?.done || (b.action==="create" && t.last)) return t.last;
  if (t.queueId) {
    if (b.action==="answer") return t.last;
    const result = await runAction(client,{action:b.action,model:t.model,id:t.queueId});
    return view(t,{...result,id:t.id,text:result.text || t.prompt});
  }
  if (b.action==="cancel") {
    if (t.responseId && (!t.prompt || t.refining)) await api.cancel(t.responseId,opts);
    if (t.refining) return keepOriginal(t);
    return view(t,{done:true,error:"Cancelled."});
  }
  if (t.last?.pending?.kind==="approval") {
    const p = t.last.pending;
    if (b.action!=="answer") return t.last;
    if (b.inputId!==p.id || b.target?.item_id!==p.target.item_id || b.target?.revision!==p.target.revision)
      throw new BadRequestError("The plan changed. Refresh before approving.");
    if (b.answer?.kind==="refine") {
      const change = typeof b.answer.text==="string" ? b.answer.text.trim() : "";
      if (!change || change.length>2000) throw new BadRequestError("Describe your change in 1–2,000 characters.");
      const request = agentRequest({prompt:t.prompt,url:t.url,model:t.model,size:t.size,conversation:t.conversation});
      request.input[0].content[0].text = [
        "Could you revise this written image prompt? I only need the full updated prompt as text.",
        "Change only what I request. Keep all unaffected details, composition, exact lettering, names and exclusions. Preserve the attached reference when present.",
        "Please start the full revised prompt with STILLROOM_PROMPT: and keep it within 3000 characters.",
        "Current prompt: " + t.prompt,
        "Requested change: " + change,
      ].join("\n");
      const response = await api.create(request,{...opts,idempotencyKey:identifier(b.key)});
      t.responseId = response.id;
      t.revision = p.target.revision + 1;
      t.refining = true;
      t.size = t.requestedSize;
      return processBrief(client,t,response);
    }
    if (b.answer?.kind==="revise") {
      const prompt = typeof b.answer.text==="string" ? b.answer.text.trim() : "";
      buildModelInput(t.model,{prompt,sourceUrl:t.url,size:t.size});
      t.revision = p.target.revision + 1;
      t.size = t.requestedSize;
      return ready(t,prompt,client);
    }
    if (checkedAnswer(p,b.answer).decision==="reject") return view(t,{done:true,error:"Cancelled."});
    return submit(client,t);
  }
  let r;
  if (b.action==="create") {
    r = await api.create(t.request,{...opts,idempotencyKey:t.id});
    t.responseId = r.id;
  } else {
    if (!t.responseId) throw new BadRequestError("Missing Agent response.");
    r = await api.retrieve(t.responseId,opts);
    if (b.action==="answer" && r.fal.phase==="waiting_for_input") {
      const p = r.pending_inputs[0];
      if (p?.kind==="clarification" && p.id===b.inputId) {
        r = await api.answer(t.responseId,{input_request_id:p.id,answer:checkedAnswer(p,b.answer)},
          {...opts,idempotencyKey:identifier(b.key)});
      }
    }
  }
  return processBrief(client,t,r);
}

function keepOriginal(t) {
  t.refining = false;
  return ready(t,t.prompt,undefined,"The revision was not applied. Your previous prompt is still here.");
}

async function processBrief(client,t,r) {
  const api = client.agent.responses;
  t.conversation = r.fal.conversation_id;
  if (r.fal.pending_submission) return view(t,{needsCheck:true,error:"Check this response before retrying."});
  if (r.pending_inputs.some(p=>p.kind==="approval") || r.artifacts.length) {
    if (r.fal.phase==="waiting_for_input") await api.cancel(r.id,opts);
    if (t.refining) return keepOriginal(t);
    return view(t,{done:true,error:"The agent proposed a media action. Studio stopped before sending a queue request."});
  }
  if (r.pending_inputs.length) return view(t,{pending:r.pending_inputs[0],text:r.output_text});
  if (["queued","in_progress"].includes(r.status)) return view(t,{progress:t.refining ? "Updating your prompt…" : "Preparing your brief…"});
  if (t.refining && r.status!=="completed") return keepOriginal(t);
  if (r.status!=="completed") return view(t,{done:true,error:"Brief preparation stopped."});
  const prompt = finalBrief(r.output_text);
  if (t.refining && (!prompt || prompt.length>3000)) return keepOriginal(t);
  if (!prompt) return view(t,{done:true,text:r.output_text,error:"No final brief received. No image request sent."});
  return ready(t,prompt,client);
}

function ready(t,prompt,client,notice) {
  t.refining = false;
  t.prompt = prompt;
  if ((!t.size || t.size==="auto") && t.model.startsWith("fal-ai/flux/") && /\b16\s*:\s*9\b/.test(prompt)) t.size="wide";
  if (t.prompt.length>3000) return view(t,{done:true,error:"Brief too long. Please shorten it."});
  if (t.review) return view(t,{notice,pending:{kind:"approval",id:"review-"+t.id,
    prompt:"Generate with "+ALLOWED_MODELS[t.model].label+"?",editable:true,refinable:true,target:{item_id:t.id,revision:t.revision || 1},
    accepted_answers:["approve","reject"]}});
  return submit(client,t);
}

async function submit(client,t) {
  // Never automatically resubmit an uncertain paid mutation.
  view(t,{done:true,error:"Submission unconfirmed. Check fal before retrying."});
  const result = await runAction(client,{action:"create",model:t.model,url:t.url,size:t.size,prompt:t.prompt});
  t.queueId = result.id;
  return view(t,{progress:result.progress});
}
