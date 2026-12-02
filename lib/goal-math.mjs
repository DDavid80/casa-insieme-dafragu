export function distributeCents(total, count) {
  const n = Math.max(0, Math.trunc(count));
  if (!n) return [];
  const cents = Math.max(0, Math.round(total));
  const base = Math.floor(cents / n), remainder = cents % n;
  return Array.from({length:n}, (_, i) => base + (i < remainder ? 1 : 0));
}
export function redistributeAfter(entries, index, value, targetCents, paidCents) {
  const ordered = entries.map((entry,i)=>({entry,i})).sort((a,b)=>a.entry.date.localeCompare(b.entry.date)||a.i-b.i);
  const position = ordered.findIndex(x=>x.i===index);
  if (position < 0) return entries;
  const updated = entries.map((item,i)=>i===index?{...item,cents:Math.max(0,Math.round(value))}:{...item});
  const before = ordered.slice(0, position+1).reduce((sum,x)=>sum+(updated[x.i].settled ? 0 : updated[x.i].cents), 0);
  const rest = ordered.slice(position+1).filter(x=>!updated[x.i].settled);
  const allocations = distributeCents(targetCents-paidCents-before, rest.length);
  rest.forEach((x,i)=>{updated[x.i].cents=allocations[i]});
  return updated;
}
