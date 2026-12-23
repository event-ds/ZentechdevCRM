import { demoCampaigns, cpl } from "@/lib/meta-ads/types";
const inr=(n:number)=>"₹"+n.toLocaleString("en-IN",{maximumFractionDigits:0});
export default function AdsPage(){
 const t=demoCampaigns.reduce((a,r)=>({spend:a.spend+r.spend,leads:a.leads+r.leads,qualified:a.qualified+r.qualified,booked:a.booked+r.booked}),{spend:0,leads:0,qualified:0,booked:0});
 const cards=[["Ad spend",inr(t.spend)],["Leads",t.leads],["Qualified",t.qualified],["Booked",t.booked],["Cost / lead",inr(t.leads?t.spend/t.leads:0)],["Cost / booking",inr(t.booked?t.spend/t.booked:0)]];
 return <main className="mx-auto max-w-6xl p-6" style={{background:"#FFFAF0",color:"#0B0F0D"}}>
  <div className="flex flex-wrap items-center gap-3"><h1 className="text-2xl font-bold" style={{color:"#1F2A1F"}}>Meta Ads Leads</h1>
  <span className="rounded-full px-3 py-1 text-xs font-semibold text-white" style={{background:"#B08D57"}}>DEMO DATA — connect Meta ad account for live numbers</span></div>
  <p className="mt-2 text-sm opacity-70">Ad → WhatsApp/DM → qualified → booked, by campaign. Plan 3 deliverable.</p>
  <section className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">{cards.map(([k,v])=>
   <div key={k} className="rounded-2xl border p-4 bg-white" style={{borderColor:"#D9C7A3"}}><p className="text-xs uppercase tracking-wide" style={{color:"#3E5A3F"}}>{k}</p><p className="mt-1 text-2xl font-bold">{v}</p></div>)}</section>
  <section className="mt-6 overflow-x-auto rounded-2xl border bg-white" style={{borderColor:"#D9C7A3"}}>
   <table className="w-full text-sm"><thead style={{background:"#1F2A1F",color:"#FFFAF0"}}><tr>{["Campaign","Status","Spend","Impressions","Clicks","Leads","Qualified","Booked","CPL"].map(h=><th key={h} className="px-4 py-3 text-left font-semibold">{h}</th>)}</tr></thead>
   <tbody>{demoCampaigns.map(r=><tr key={r.id} className="border-t" style={{borderColor:"#EDE4D3"}}>
    <td className="px-4 py-3 font-medium">{r.name}</td><td className="px-4 py-3 capitalize" style={{color:r.status==="active"?"#3E5A3F":"#B08D57"}}>{r.status}</td>
    <td className="px-4 py-3">{inr(r.spend)}</td><td className="px-4 py-3">{r.impressions.toLocaleString("en-IN")}</td><td className="px-4 py-3">{r.clicks.toLocaleString("en-IN")}</td>
    <td className="px-4 py-3">{r.leads}</td><td className="px-4 py-3">{r.qualified}</td><td className="px-4 py-3 font-semibold">{r.booked}</td><td className="px-4 py-3">{inr(cpl(r))}</td></tr>)}</tbody></table></section>
  <p className="mt-4 text-xs opacity-60">Live version needs client ad-account read access (ads_read). Ad spend and campaign management are excluded.</p>
 </main>;
}
