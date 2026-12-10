import { useEffect, useState } from "react";
import type { ChatImageAttachment } from "../shared/harness";

export default function ChatImage({attachment,projectId,role,onRemove,disabled}: {
  attachment:ChatImageAttachment;projectId:string;role:string;onRemove?:()=>void;disabled?:boolean;
}) {
  const [url,setUrl]=useState(""),[error,setError]=useState("");
  useEffect(()=>{
    const controller=new AbortController();let objectUrl="";
    setUrl("");setError("");
    void fetch(`/api/projects/${encodeURIComponent(projectId)}/harness/project-chat/images/${encodeURIComponent(attachment.uploadId)}`,{headers:{"x-workbench-role":role},signal:controller.signal})
      .then(async response=>{if(!response.ok)throw new Error("Image preview unavailable");const blob=await response.blob();if(!controller.signal.aborted){objectUrl=URL.createObjectURL(blob);setUrl(objectUrl);}})
      .catch(e=>{if(!controller.signal.aborted)setError((e as Error).message);});
    return()=>{controller.abort();if(objectUrl)URL.revokeObjectURL(objectUrl);};
  },[attachment.uploadId,projectId,role]);
  return <figure className="project-chat-image">
    {url?<a href={url} target="_blank" rel="noopener noreferrer" title={`Open ${attachment.name}`}><img src={url} alt={`Attached image: ${attachment.name}`}/></a>:<span>{error||"Loading image…"}</span>}
    <figcaption>{attachment.name}</figcaption>
    {onRemove&&<button type="button" disabled={disabled} aria-label={`Remove image ${attachment.name}`} onClick={onRemove}>Remove</button>}
  </figure>;
}
