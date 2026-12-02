"use client";
import { useEffect, useState } from "react";
import { distributeCents, redistributeAfter } from "../lib/goal-math.mjs";

type Entry={date:string;cents:number;settled?:boolean};
type Person="Davide"|"Francesca";
type SubPlan={source:string;destination:string;entries:Entry[]};
type Configuration={mode:"single"|"shared";owner:Person|"";shareDavideCents:number;plans:Record<string,SubPlan>};
type Contribution={source:string;amount:number};
type Stored={goalId:number;source:string;destination:string;entries:Entry[]|Configuration;updatedAt:string};
const money=new Intl.NumberFormat("it-IT",{style:"currency",currency:"EUR"});
const empty=():SubPlan=>({source:"",destination:"",entries:[]});
function addMonth(date:string,offset:number){const[y,m,d]=date.split("-").map(Number);const first=new Date(Date.UTC(y,m-1+offset,1));const last=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0)).getUTCDate();return `${first.getUTCFullYear()}-${String(first.getUTCMonth()+1).padStart(2,"0")}-${String(Math.min(d,last)).padStart(2,"0")}`;}
function fromStored(item:Stored|undefined,targetCents:number):Configuration {
  if (!item) return {mode:"single",owner:"",shareDavideCents:Math.floor(targetCents/2),plans:{}};
  if (Array.isArray(item.entries)) return {mode:"single",owner:"",shareDavideCents:Math.floor(targetCents/2),plans:{single:{source:item.source,destination:item.destination,entries:item.entries}}};
  return item.entries;
}
function contributor(source:string):Person|"" { const s=source.trim();return /^(Davide)(?:\s*·|\s*$)/i.test(s)?"Davide":/^(Francesca)(?:\s*·|\s*$)/i.test(s)?"Francesca":""; }
function AmountInput({value,onValue,label}:{value:number;onValue:(cents:number)=>void;label:string}) {
  const [draft,setDraft]=useState(String(value/100));
  const [focused,setFocused]=useState(false);
  useEffect(()=>{if(!focused)setDraft(String(value/100))},[value,focused]);
  return <input aria-label={label} type="number" min="0" step="0.01" value={draft} onFocus={()=>setFocused(true)} onBlur={()=>{setFocused(false);setDraft(String(value/100))}} onChange={e=>{const raw=e.target.value;setDraft(raw);if(raw!=="" && !raw.endsWith(".") && Number.isFinite(Number(raw)))onValue(Math.max(0,Math.round(Number(raw)*100)))}}/>;
}
export function GoalPlanner({goalId,target,paid,contributions,accounts}:{goalId:number;target:number;paid:number;contributions:Contribution[];accounts:string[]}) {
  const targetCents=Math.round(target*100);
  const [config,setConfig]=useState<Configuration>({mode:"single",owner:"",shareDavideCents:Math.floor(targetCents/2),plans:{}});
  const [revision,setRevision]=useState<string|null>(null);
  const [selected,setSelected]=useState<Person>("Davide");
  const [count,setCount]=useState(12);const[start,setStart]=useState("");
  const [state,setState]=useState<"loading"|"ready"|"saving"|"error">("loading");const[message,setMessage]=useState("");
  useEffect(()=>{setStart(new Date().toISOString().slice(0,10));fetch("/api/goal-plans").then(async r=>{if(!r.ok)throw Error();return r.json()}).then(data=>{const row=data.plans.find((v:Stored)=>v.goalId===goalId);setConfig(fromStored(row,targetCents));setRevision(row?.updatedAt??null);setState("ready")}).catch(()=>setState("error"))},[goalId,targetCents]);
  const key=config.mode==="shared"?selected:"single";
  const plan=config.plans[key]??empty();
  const individualPaid=config.mode==="single"?Math.round(paid*100):Math.round(contributions.filter(x=>contributor(x.source)===selected).reduce((n,x)=>n+x.amount,0)*100);
  const unassigned=Math.round(contributions.filter(x=>!contributor(x.source)).reduce((n,x)=>n+x.amount,0)*100);
  const planTarget=config.mode==="single"?targetCents:selected==="Davide"?config.shareDavideCents:targetCents-config.shareDavideCents;
  const edit=(change:(p:SubPlan)=>SubPlan)=>{setConfig(c=>({...c,plans:{...c.plans,[key]:change(c.plans[key]??empty())}}));setMessage("Modifiche da salvare.")};
  function generate(){if(!start||!Number.isInteger(count)||count<1||count>360){setMessage("Inserisci una data e un numero di quote da 1 a 360.");return}const values=distributeCents(planTarget-individualPaid,count);edit(p=>({...p,entries:[...p.entries.filter(e=>e.settled),...values.map((cents,i)=>({date:addMonth(start,i),cents}))]}));}
  async function save(){setState("saving");setMessage("");try{const r=await fetch("/api/goal-plans",{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({goalId,configuration:config,updatedAt:revision})});const j=await r.json();if(!r.ok)throw Error(j.error);setConfig(j.plan.entries);setRevision(j.plan.updatedAt);setState("ready");setMessage("Piano salvato.")}catch(e){setState("ready");setMessage(e instanceof Error?e.message:"Errore nel salvataggio.")}}
  let cumulative=individualPaid;const total=plan.entries.reduce((n,e)=>n+(e.settled?0:e.cents),0)+cumulative;
  const checked=plan.entries.filter(e=>e.settled); const checkedCents=checked.reduce((n,e)=>n+e.cents,0);
  if(state==="loading")return <p>Caricamento piano…</p>;
  if(state==="error")return <p role="alert">Impossibile caricare il piano. Ricarica la pagina.</p>;
  return <details className="goal-plan"><summary>Piano per raggiungere l’obiettivo</summary>
    <div className="goal-plan-fields"><label>Tipo obiettivo<select value={config.mode} onChange={e=>{setConfig({...config,mode:e.target.value as Configuration["mode"]});setMessage("Modifiche da salvare.")}}><option value="single">Singolo</option><option value="shared">Comune</option></select></label>
    {config.mode==="single"?<label>Obiettivo di<select value={config.owner} onChange={e=>setConfig({...config,owner:e.target.value as Person|""})}><option value="">Non indicato</option><option>Davide</option><option>Francesca</option></select></label>:<label>Quota obiettivo Davide (€)<input type="number" min="0" max={target} step="0.01" value={config.shareDavideCents/100} onChange={e=>setConfig({...config,shareDavideCents:Math.max(0,Math.min(targetCents,Math.round(Number(e.target.value)*100)))})}/></label>}</div>
    {config.mode==="shared"&&<><p>Quota Davide: {money.format(config.shareDavideCents/100)} · Quota Francesca: {money.format((targetCents-config.shareDavideCents)/100)}</p><div className="goal-plan-people"><button type="button" className={selected==="Davide"?"primary-btn":"secondary-btn"} onClick={()=>setSelected("Davide")}>Piano Davide</button> <button type="button" className={selected==="Francesca"?"primary-btn":"secondary-btn"} onClick={()=>setSelected("Francesca")}>Piano Francesca</button></div>{unassigned>0&&<p>Versamenti non attribuiti a una persona: {money.format(unassigned/100)}. Sono inclusi nel totale dell’obiettivo, ma non nei singoli piani.</p>}{config.plans.single?.entries.length>0&&<p>Il piano singolo precedente è conservato. Per usarlo qui, <button type="button" className="secondary-btn" onClick={()=>{if(plan.entries.length&&!window.confirm(`Sostituire il piano di ${selected} con il piano singolo precedente?`))return;edit(()=>({...config.plans.single,entries:config.plans.single.entries.map(e=>({...e}))}))}}>copia nel piano di {selected}</button>.</p>}</>}
    <p>Spunta una quota dopo aver registrato il versamento nell’obiettivo. La spunta conserva lo storico e non crea movimenti né modifica i saldi. Le quote spuntate non vengono aggiunte di nuovo al totale previsto.</p>
    <p>Quote spuntate: <strong>{checked.length} su {plan.entries.length}</strong> · {money.format(checkedCents/100)}. Versamenti registrati: {money.format(individualPaid/100)}.</p>
    <p>Obiettivo {config.mode==="shared"?`di ${selected}`:"personale"}: <strong>{money.format(planTarget/100)}</strong> · Già versato: <strong>{money.format(individualPaid/100)}</strong></p>
    <div className="goal-plan-fields"><label>Conto di partenza<select value={plan.source} onChange={e=>edit(p=>({...p,source:e.target.value}))}><option value="">Non indicato</option><option>Davide</option><option>Francesca</option>{accounts.map(a=><option key={a}>{a}</option>)}</select></label>
    <label>Conto di destinazione (facoltativo)<select value={plan.destination} onChange={e=>edit(p=>({...p,destination:e.target.value}))}><option value="">Non indicato</option>{accounts.map(a=><option key={a}>{a}</option>)}</select></label>
    <label>Data prima quota<input type="date" value={start} onChange={e=>setStart(e.target.value)}/></label><label>Numero quote mensili<input type="number" min="1" max="360" value={count} onChange={e=>setCount(Number(e.target.value))}/></label></div>
    <p>Quota suggerita: <strong>{count>0?money.format(Math.max(0,planTarget-individualPaid)/100/count):"—"}</strong> al mese.</p><button type="button" className="secondary-btn" onClick={generate}>Calcola piano</button>
    {plan.entries.length>0&&<><p className={total>=planTarget?"goal-plan-ok":"goal-plan-missing"}><strong>{total>=planTarget?"Obiettivo previsto raggiunto":"Obiettivo previsto non raggiunto"}</strong> · Totale previsto {money.format(total/100)} · Differenza {money.format((total-planTarget)/100)}</p>
    <div className="goal-plan-table"><table><thead><tr><th>Versata</th><th>Data</th><th>Quota prevista</th><th>Totale previsto</th><th>Percentuale</th><th>Da raggiungere</th><th>Azioni</th></tr></thead><tbody>{plan.entries.map((entry,i)=>({entry,i})).sort((a,b)=>a.entry.date.localeCompare(b.entry.date)||a.i-b.i).map(({entry,i})=>{if(!entry.settled)cumulative+=entry.cents;const accumulated=cumulative;return <tr key={i}><td><label><input type="checkbox" aria-label={`Quota ${i+1} già versata`} checked={!!entry.settled} onChange={e=>edit(p=>({...p,entries:p.entries.map((r,j)=>j===i?{...r,settled:e.target.checked}:r)}))}/> {entry.settled?"Versata":"Da versare"}</label></td><td><input aria-label={`Data quota ${i+1}`} type="date" value={entry.date} onChange={e=>edit(p=>({...p,entries:p.entries.map((r,j)=>j===i?{...r,date:e.target.value}:r)}))}/></td><td>{entry.settled?money.format(entry.cents/100):<AmountInput label={`Importo quota ${i+1}`} value={entry.cents} onValue={cents=>edit(p=>({...p,entries:redistributeAfter(p.entries,i,cents,planTarget,individualPaid)}))}/>}</td><td>{entry.settled?"Spuntata":money.format(accumulated/100)}</td><td className={accumulated>=planTarget?"goal-plan-ok":"goal-plan-missing"}>{entry.settled?"—":`${planTarget?Math.round(accumulated/planTarget*100):0}%`}</td><td className={accumulated>=planTarget?"goal-plan-ok":"goal-plan-missing"}>{entry.settled?"—":money.format(Math.max(0,planTarget-accumulated)/100)}</td><td><button type="button" className="secondary-btn" onClick={()=>edit(p=>({...p,entries:p.entries.filter((_,j)=>j!==i)}))}>Rimuovi</button></td></tr>})}</tbody></table></div></>}
    <button type="button" className="primary-btn" disabled={state==="saving"} onClick={save}>{state==="saving"?"Salvataggio…":"Salva piano"}</button>{message&&<p role="status">{message}</p>}
  </details>;
}
