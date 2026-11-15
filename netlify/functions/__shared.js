const crypto = require('node:crypto');
const supa = process.env.SUPABASE_URL?.replace(/\/$/, '');
const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
const publicKey = process.env.SUPABASE_ANON_KEY;
const ownerEmail = (process.env.OWNER_EMAIL || '').trim().toLowerCase();
const cookieOptions = 'HttpOnly; Secure; SameSite=Lax; Path=/';
const json = (code, data, extra={}) => ({ statusCode:code,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...extra},body:JSON.stringify(data)});
const err = (status,message)=>json(status,{error:message});
function config(){if(!supa||!service||!publicKey||!ownerEmail)throw Error('Server configuration missing. Set SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, OWNER_EMAIL.');}
function cookies(event){return Object.fromEntries((event.headers.cookie||event.headers.Cookie||'').split(';').map(x=>x.trim()).filter(Boolean).map(x=>{const i=x.indexOf('=');return [x.slice(0,i),decodeURIComponent(x.slice(i+1))]}));}
function sessionHeaders(tokens){const headers=[];if(tokens.access_token)headers.push(`est_access=${encodeURIComponent(tokens.access_token)}; Max-Age=${Math.max(1,tokens.expires_in||3600)}; ${cookieOptions}`);if(tokens.refresh_token)headers.push(`est_refresh=${encodeURIComponent(tokens.refresh_token)}; Max-Age=2592000; ${cookieOptions}`);return headers;}
function clearHeaders(){return [`est_access=; Max-Age=0; ${cookieOptions}`,`est_refresh=; Max-Age=0; ${cookieOptions}`]}
async function api(path,options={}){
 config();const {admin=false,method='GET',body,accessToken,...rest}=options;
 const h={'apikey': admin?service:publicKey,'Authorization':`Bearer ${accessToken || (admin?service:publicKey)}`,...(body===undefined?{}:{'Content-Type':'application/json'}),...rest.headers};
 const res=await fetch(`${supa}${path}`,{method,headers:h,body:body===undefined?undefined:JSON.stringify(body)});
 const text=await res.text();let payload;try{payload=JSON.parse(text)}catch{payload={message:text.slice(0,200)}};
 if(!res.ok){const e=Error(payload.msg||payload.message||payload.error_description||payload.error||`Supabase error ${res.status}`);e.status=res.status;throw e}return payload;
}
async function getIdentity(event){
 const c=cookies(event);let access=c.est_access;let replacement=[];let user;
 if(access){try{user=await api('/auth/v1/user',{accessToken:access})}catch{}}
 if(!user && c.est_refresh){try{const renewed=await api('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:c.est_refresh}});access=renewed.access_token;replacement=sessionHeaders(renewed);user=await api('/auth/v1/user',{accessToken:access})}catch{}}
 if(!user)return null;
 const owner=user.email?.toLowerCase()===ownerEmail && !!user.email_confirmed_at;
 if(owner)return {user,role:'owner',headers:replacement};
 const records=await api(`/rest/v1/estimator_profiles?user_id=eq.${encodeURIComponent(user.id)}&select=role,enabled`,{admin:true});
 if(!records?.length||!records[0].enabled)return null;
 return {user,role:records[0].role,headers:replacement};
}
function hash(token){return crypto.createHash('sha256').update(token).digest('hex')}
function setCookies(response,headerList){if(headerList?.length)response.multiValueHeaders={'Set-Cookie':headerList};return response;}
function checkOrigin(event){const origin=event.headers.origin;if(!origin)return true;try{return new URL(origin).host===event.headers.host}catch{return false}}
function handleError(e){console.error('Estimator API error:',e.message);return err(e.status>=400&&e.status<500?e.status:500,e.status>=400&&e.status<500?e.message:'Request failed. Check server configuration or retry.');}
module.exports={api,cookies,json,err,config,getIdentity,hash,sessionHeaders,clearHeaders,setCookies,checkOrigin,handleError};
