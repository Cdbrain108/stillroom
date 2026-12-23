import test from "node:test";
import assert from "node:assert/strict";
import {agentRequest,createAgentRunner} from "./creative-agent.js";
import {createDryClient} from "./dry-run.js";
import {createAppServer} from "./server.js";

const start = {action:"create",key:"first",prompt:"A red cup",size:"portrait"};
const answer = (r,a)=>({action:"answer",id:r.id,inputId:r.pending.id,key:r.pending.id,target:r.pending.target,answer:a});
const approve = {kind:"approval",decision:"approve"};

test("Clear prompts run without review and return an editable artifact in the same conversation",async()=>{
  const calls = [];

  const client = createDryClient((path,body)=>calls.push(body));
  const run = createAgentRunner(client);
  const r = await run(start);
  assert.equal(r.pending,undefined);
  assert.equal((await run(start)).id,r.id);
  assert.equal(calls[0].background,true);
  assert.equal(calls[0].fal.on_ambiguity,"ask");
  assert.equal(calls[0].fal.generation_settings_overrides.preferences.aspect_ratio,"3:4");
  const image = await run({action:"check",id:r.id});
  assert.equal(image.media.length,1);
  await run({...start,key:"edit",prompt:"रंग नीला कर दो",conversation:r.conversation,url:image.media[0].url});
  assert.equal(calls.at(-2).conversation,r.conversation);
  assert.equal(calls.at(-2).input[0].content[1].type,"input_image");
  assert.match(calls.at(-2).input[0].content[0].text,/रंग नीला/);
});

test("Ambiguity, free text, review, stale revision and approval through SDK transport",async()=>{
  const client = createDryClient();
  const run = createAgentRunner(client);
  const q = await run({...start,prompt:"Make it better",review:true});
  assert.equal(q.pending.kind,"clarification");
  const reply = text=>answer(q,{kind:"answers",answers:[{question_id:"look",text}]});
  await assert.rejects(run(reply("")),/Check your answer/);
  const plan = await run(reply("golden hour"));
  assert.match(plan.text,/golden hour/);
  assert.equal(plan.pending.kind,"approval");
  const accept = answer(plan,approve);
  await assert.rejects(run({...accept,target:{...accept.target,revision:2}}),/plan changed/);
  assert.equal((await run(accept)).done,false);
  assert.equal((await run({action:"check",id:plan.id})).media.length,1);
});

test("Reject and cancel never return media",async()=>{
  const client = createDryClient();
  const run = createAgentRunner(client);
  const r = await run({...start,review:true});
  const rejected = await run(answer(r,{kind:"approval",decision:"reject"}));
  assert.equal(rejected.done,true);
  assert.deepEqual(rejected.media,[]);
  const next = await run({...start,key:"cancel-me"});
  assert.match((await run({action:"cancel",id:next.id})).error,/cancelled/i);
});

test("Unsupported endpoints, invalid references and unsafe dry-run configuration are refused",async()=>{
  assert.throws(()=>agentRequest({...start,model:"other/model"}));
  assert.throws(()=>agentRequest({...start,url:"http://localhost/example"}));
  assert.throws(()=>createAppServer({dryRun:true,env:{FAL_KEY:"dummy"},falClient:createDryClient()}));


});

test("Agent hands each of four creates and two edits to exactly its selected queue endpoint",async()=>{
  const {PUBLIC_MODELS}=await import("./agent.js");
  const calls=[];
  const client=createDryClient((path,body)=>calls.push({path,body}));
  const run=createAgentRunner(client);
  for (const [index,m] of PUBLIC_MODELS.entries()) {
    const url=m.mode==="edit" ? "https://preview.invalid/source.png" : "";
    const r=await run({...start,key:"case"+index,model:m.id,url,review:true});
    assert.equal(r.pending.kind,"approval");
    assert.equal(calls.at(-1).body.fal.generation_settings_overrides.reviewBeforeGenerating,true);
    const decision={...answer(r,approve),model:"outside",url:"https://example.com/changed.png"};
    await Promise.all([run(decision),run(decision)]);
    assert.equal(calls.at(-1).path,"queue/"+m.id);
    assert.deepEqual(calls.at(-1).body.image_urls,url?[url]:undefined);
    assert.equal((await run({action:"check",id:r.id})).media.length,1);
  }
  assert.equal(calls.filter(c=>c.path.startsWith("queue/")).length,6);
});

test("Provider approval requests and unstructured text cannot invoke image generation",async()=>{
  for (const pending of [[],[{kind:"approval",id:"provider"}]]) {
    let cancelled=false;
    const client={agent:{responses:{
      create:async()=>({id:"resp",status:pending.length?"in_progress":"completed",
        pending_inputs:pending,artifacts:[],output_text:"I need more information",
        fal:{phase:pending.length?"waiting_for_input":"finished"}}),
      cancel:async()=>{cancelled=true;}
    }}};
    const result=await createAgentRunner(client)(start);
    assert.equal(result.done,true);
    assert.ok(result.error);
    assert.equal(cancelled,Boolean(pending.length));
  }
});

test("Default server uses Agent and prevents mode mismatches before SDK calls",async()=>{
  const calls=[];
  const run=createAgentRunner(createDryClient(path=>calls.push(path)));
  for (const args of [{model:"bad/model"},{model:"openai/gpt-image-2/edit"},
    {model:"fal-ai/flux/dev",url:"https://preview.invalid/source.png"}]) {
    await assert.rejects(run({...start,...args}));
  }
  assert.equal(calls.length,0);
  const server=createAppServer({env:{HOST:"127.0.0.1"},falClient:createDryClient()});
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  try {
    const mode=await (await fetch("http://127.0.0.1:"+server.address().port+"/mode")).json();
    assert.equal(mode.engine,"agent");
  } finally {server.close();}
});

test("Joined Agent messages and saved failed briefs both stop for review before queue submission",async()=>{
  const text="One quick detail.STILLROOM_PROMPT: A wide 16:9 website hero for Stillroom.";
  const payloads=[];
  const client=createDryClient((path,body)=>payloads.push(body));
  let requests=0;
  client.agent={responses:{create:async()=>{
    requests++;
    return {id:"r",status:"completed",output_text:text,artifacts:[],pending_inputs:[],fal:{phase:"finished"}};
  }}};
  const run=createAgentRunner(client);
  for(const action of ["create","restore"]){
    const review=await run({...start,action,key:action,text,size:"auto",review:action==="create"});
    assert.equal(review.pending.kind,"approval");
    assert.equal(review.text,"A wide 16:9 website hero for Stillroom.");
    assert.equal(review.size,"wide");
    assert.equal(payloads.length,0);
  }
  assert.equal(requests,1);
  const r=await run({action:"check",id:"restore"});
  await run(answer(r,approve));
  assert.equal(payloads[0].image_size,"landscape_16_9");
  assert.equal(payloads[0].prompt,r.text);
});

test("Editing a review cannot generate, invalidate the model, or reuse an old approval",async()=>{
  const calls=[];
  const run=createAgentRunner(createDryClient((path,body)=>calls.push({path,body})));
  const plan=await run({...start,review:true});
  const revise=text=>run(answer(plan,{kind:"revise",text}));
  await assert.rejects(revise("   "),/prompt/);
  await assert.rejects(revise("a".repeat(3001)),/prompt/);
  const updated=await revise("A green ceramic mug with silver trim");
  assert.equal(updated.pending.target.revision,2);
  assert.equal(updated.model,plan.model);
  await assert.rejects(run(answer(plan,approve)),/plan changed/);
  assert.equal(calls.length,1);
  await run(answer(updated,approve));
  assert.equal(calls.length,2);
  assert.equal(calls[1].body.prompt,updated.text);
});

test("Change requests reuse the latest reviewed text, reference and conversation, with separate approval",async()=>{
  const calls=[];
  const run=createAgentRunner(createDryClient((path,body)=>calls.push({path,body})));
  const url="https://preview.invalid/original.png";
  const original=await run({...start,url,review:true});
  const manual=await run(answer(original,{kind:"revise",text:"A red mug marked GOLD on oak."}));
  const updated=await run(answer(manual,{kind:"refine",text:"सिर्फ रोशनी बदलो"}));
  assert.equal(calls.length,2);
  const req=calls[1].body;
  assert.equal(req.conversation,original.conversation);
  assert.equal(req.fal.generation_settings_overrides.reviewBeforeGenerating,true);
  assert.equal(req.input[0].content[1].image_url,url);
  assert.match(req.input[0].content[0].text,/marked GOLD/);
  assert.match(req.input[0].content[0].text,/सिर्फ रोशनी बदलो/);
  assert.equal(updated.pending.target.revision,3);
  assert.equal(updated.model,original.model);
  await assert.rejects(run(answer(manual,approve)),/plan changed/);
  assert.equal(calls.length,2);
  await run(answer(updated,approve));
  assert.equal(calls[2].body.prompt,updated.text);
  assert.deepEqual(calls[2].body.image_urls,[url]);
});

test("Unusable revisions retain the previous prompt and require a new decision",async()=>{
  const client=createDryClient();
  const run=createAgentRunner(client);
  const plan=await run({...start,review:true});
  client.agent={responses:{create:async()=>({id:"r",status:"completed",fal:{phase:"finished"},
    pending_inputs:[],artifacts:[],output_text:"No updated brief available."})}};
  const updated=await run(answer(plan,{kind:"refine",text:"Change the light"}));
  assert.equal(updated.text,plan.text);
  assert.equal(updated.pending.kind,"approval");
  assert.ok(updated.notice);
});
