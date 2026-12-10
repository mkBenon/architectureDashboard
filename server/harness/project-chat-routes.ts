import type { FastifyInstance, FastifyRequest } from "fastify";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { HttpError, getProject, type WorkbenchDb } from "../db.js";
import type { HarnessActor } from "../../shared/harness.js";
import { command } from "./store.js";
import { controlProjectChat, projectChatSnapshot, projectChatState, projectMessages, projectMessage } from "./project-chat.js";
import { maxChatImageBytes } from "../../shared/harness.js";
import { attachedUploadIdsSchema, imageAttachments, readChatImage, storeChatImage } from "./images.js";

export function registerProjectChatRoutes(app: FastifyInstance, db: WorkbenchDb, actor: (request: FastifyRequest)=>HarnessActor) {
  const base="/api/projects/:projectId/harness/project-chat";
  const project=(request:FastifyRequest)=>{const {projectId}=request.params as {projectId:string};getProject(db,projectId);return projectId;};
  function parse<T>(schema:z.ZodType<T>,value:unknown):T {
    const result=schema.safeParse(value);if(!result.success)throw new HttpError(400,result.error.issues.map(issue=>issue.message).join("; "));return result.data;
  }
  app.get(base,async request=>{
    actor(request);const projectId=project(request);
    const {after}=parse(z.object({after:z.coerce.number().int().nonnegative().default(0)}),request.query);
    return projectChatSnapshot(db,projectId,after);
  });
  app.post(`${base}/images`,async(request,reply)=>{
    actor(request);const projectId=project(request);
    const file=await request.file({limits:{fileSize:maxChatImageBytes,files:1}});
    if(!file)throw new HttpError(400,"Attach an image file.");
    const attachment=storeChatImage(db,projectId,{bytes:await file.toBuffer(),name:file.filename,mimeType:file.mimetype});
    reply.code(201);return {attachment};
  });
  app.get(`${base}/images/:uploadId`,async(request,reply)=>{
    actor(request);const projectId=project(request),{uploadId}=request.params as {uploadId:string};
    const attachment=imageAttachments(db,projectId,[uploadId])[0],image=readChatImage(db,projectId,attachment);
    return reply.header("Cache-Control","private, no-store").header("X-Content-Type-Options","nosniff").type(image.mimeType).send(image.bytes);
  });
  app.post(`${base}/control`,async request=>{
    const who=actor(request),projectId=project(request);
    const body=parse(z.object({action:z.enum(["start","pause","resume","select-run"]),expectedVersion:z.number().int().nonnegative(),runId:z.string().uuid().optional(),actorRole:z.string().optional()}).strict(),request.body);
    return command(db,projectId,String(request.headers["idempotency-key"]??""),{kind:"project-chat.control",who,body},()=>({state:controlProjectChat(db,projectId,who,body)}));
  });
  app.post(`${base}/messages`,async(request,reply)=>{
    const who=actor(request),projectId=project(request);
    const body=parse(z.object({message:z.string().trim().max(12000).default(""),attachedUploadIds:attachedUploadIdsSchema,expectedVersion:z.number().int().nonnegative(),actorRole:z.string().optional()}).strict(),request.body);
    const result=command(db,projectId,String(request.headers["idempotency-key"]??""),{kind:"project-chat.message",who,body},()=>{
      const state=projectChatState(db,projectId);
      if(state.version!==body.expectedVersion)throw new HttpError(409,"Project guidance changed. Refresh before sending your message.");
      const attachments=imageAttachments(db,projectId,body.attachedUploadIds);
      if(!body.message&&!attachments.length)throw new HttpError(400,"Write a message or attach an image.");
      const pending=db.prepare("select count(*) as n from harness_project_questions where project_id=? and status in ('queued','running')").get(projectId) as {n:number};
      if(pending.n>=10)throw new HttpError(429,"Wait for the pending project questions before sending more.");
      // Creating a conversation does not enable artifact execution.
      if(!state.version)db.prepare("insert or ignore into harness_project_chats values (?,?,?)").run(projectId,0,JSON.stringify(state));
      const id=randomUUID(),messageId=projectMessage(db,projectId,`question:${id}`,{role:"user",kind:"discussion",text:body.message||"Please inspect the attached images.",actor:who,...(attachments.length?{attachments}:{})});
      db.prepare("insert into harness_project_questions(id,project_id,message_id,actor_json) values (?,?,?,?)").run(id,projectId,messageId,JSON.stringify(who));
      return {messageId,requestId:id};
    });
    reply.code(202);return result;
  });
  app.get(`${base}/events`,async(request,reply)=>{
    actor(request);const projectId=project(request);
    const after=parse(z.coerce.number().int().nonnegative(),request.headers["last-event-id"]??(request.query as {after?:string}).after??0);
    if((request.query as {format?:string}).format==="json")return {events:projectMessages(db,projectId,after)};
    reply.hijack();reply.raw.writeHead(200,{"Content-Type":"text/event-stream","Cache-Control":"no-cache",Connection:"keep-alive","X-Accel-Buffering":"no"});
    let cursor=after,closed=false;
    const send=()=>{if(closed)return;for(const message of projectMessages(db,projectId,cursor)){reply.raw.write(`id: ${message.id}\nevent: project-chat\ndata: ${JSON.stringify(message)}\n\n`);cursor=message.id;}reply.raw.write(": heartbeat\n\n");};
    send();const timer=setInterval(send,1000);
    const close=()=>{closed=true;clearInterval(timer);};request.raw.on("close",close);reply.raw.on("close",close);
  });
}
