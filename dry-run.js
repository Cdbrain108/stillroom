import { createFalClient } from "@fal-ai/client";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { createAppServer } from "./server.js";

// Exercise the installed SDK's HTTP serialization and response getters locally.
export function createDryClient(trace = () => {}) {
  const jobs = new Map(), mutations = new Map();
  const preset = "https://preview.invalid/sun.png";
  const sdk = createFalClient({credentials:"offline:only",fetch:async (url, init) => {
    const path = new URL(url).pathname;
    const route = path.match(/\/responses(?:\/([^/]+)(?:\/(input|cancel))?)?$/);
    if (!route) throw Error("Unexpected offline SDK route");
    const [,id,action] = route;
    const body = JSON.parse(init.body || "{}");
    trace(path,body);
    const key = new Headers(init.headers).get("Idempotency-Key");
    const cacheKey = key && path + ":" + key;
    if (cacheKey && mutations.has(cacheKey)) return Response.json(mutations.get(cacheKey));
    let job = jobs.get(id);
    if (!id && init.method === "POST") {
      const [text,image] = body.input[0].content;
      const [original,change] = text.text.split("\nRequested change: ");
      const brief = change ? original.split("\nCurrent prompt: ").at(-1)+" — "+change : text.text.split("User brief: ").at(-1);
      job = {id:randomUUID(), conversation:body.conversation || randomUUID(), sequence:0,
        brief, edit:!!image, revised:!!change,
        ask:/make it better|something nice|कुछ अच्छा|इसे बेहतर/i.test(brief)};
      jobs.set(job.id,job);
      if(jobs.size>200) jobs.delete(jobs.keys().next().value);
    } else if (!job) return Response.json({message:"Unknown dry run"},{status:404});
    else if (action === "cancel" || body.answer?.decision === "reject") job.cancelled = true;
    else if (action === "input") {
      if (job.ask) {
        const a = body.answer.answers[0];
        job.brief += " — " + [...a.selected_option_ids,a.text].filter(Boolean).join(", ");
        job.ask = false;
      }
    }
    job.done = !job.ask;

    const pending = job.cancelled ? null : job.ask ? {
      id:"direction",kind:"clarification",prompt:"Choose a direction",
      questions:[{id:"look",text:"What should the image feel like?",multiple:false,allow_text:true,
        options:[{id:"warm daylight",label:"Warm daylight"},{id:"cool studio light",label:"Cool studio light"}]}]
    } : null;
    const status = job.cancelled ? "cancelled" : job.done ? "completed" : "in_progress";
    const output = [{id:"brief",type:"message",content:[{type:"output_text",
      text:job.ask ? "" : "STILLROOM_PROMPT: " + (job.revised ? "" : job.edit ? "Edit the reference · " : "Create one image · ") + job.brief}]}];
    if(pending) output.push({...pending,type:"fal.input_request",status:"pending"});
    const result = {id:job.id,status,output,fal:{conversation_id:job.conversation,sequence_number:++job.sequence,
      phase:pending ? "waiting_for_input" : status==="in_progress" ? "running" : "finished",
      pending_input_ids:pending ? [pending.id] : [],final_artifact_ids:[]}};
    if(cacheKey) {
      mutations.set(cacheKey,result);
      if(mutations.size>500) mutations.delete(mutations.keys().next().value);
    }
    return Response.json(result);
  }});
  const queue = {
    submit:async(model,{input})=>{
      trace("queue/"+model,input);
      return {request_id:randomUUID()};
    },
    status:async()=>({status:"COMPLETED"}),
    result:async()=>({data:{images:[{url:preset}]}}),
    cancel:async()=>{}
  };
  return {agent:sdk.agent,queue,storage:{upload:async()=>preset}};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  globalThis.fetch = async () => { throw Error("External fetch disabled"); };
  const env = {HOST:"127.0.0.1",STILLROOM_ENGINE:"agent"};
  createAppServer({env,falClient:createDryClient(),dryRun:true}).listen(3018,env.HOST,()=>{
    console.log("Offline SDK rehearsal at http://127.0.0.1:3018/studio");
  });
}
