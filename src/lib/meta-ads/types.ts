/** Meta Ads leads dashboard types. Later: fill from Meta Marketing API
 * (ads_read, system-user token, per-client ad account) + CRM pipeline
 * join on campaign/UTM/ref token. No live API call yet. */
export interface CampaignRow { id:string; name:string; status:"active"|"paused"; spend:number; impressions:number; clicks:number; leads:number; qualified:number; booked:number }
export const demoCampaigns: CampaignRow[] = [
 {id:"demo-1",name:"Wedding Dates — WhatsApp (Demo)",status:"active",spend:12400,impressions:84200,clicks:2130,leads:86,qualified:41,booked:12},
 {id:"demo-2",name:"Clinic Appointments — Lead Form (Demo)",status:"active",spend:7800,impressions:41900,clicks:1120,leads:54,qualified:29,booked:9},
 {id:"demo-3",name:"Salon Offer — Instagram DM (Demo)",status:"paused",spend:3600,impressions:22100,clicks:640,leads:21,qualified:8,booked:2},
];
export const cpl=(r:CampaignRow)=>r.leads?r.spend/r.leads:0;
