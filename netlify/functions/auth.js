const crypto=require('node:crypto');
const {api,json,err,config,getIdentity,hash,sessionHeaders,clearHeaders,setCookies,checkOrigin,handleError}=require('./__shared');
const bodyOf=e=>{try{return JSON.parse(e.body||'{}')}catch{throw Object.assign(Error('Invalid JSON'),{status:400})}};
const emailOK=e=>typeof e==='string'&&e.length<255&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
exports.handler=async(event)=>{
 if(event.httpMethod!=='POST' || !checkOrigin(event))return err(403,'Forbidden');
 try{
 config();const {action,...v}=bodyOf(event);
 if(action==='login'){
  if(!emailOK(v.email)||typeof v.password!=='string')return err(400,'Email and password required');
  const token=await api('/auth/v1/token?grant_type=password',{method:'POST',body:{email:v.email,password:v.password}});
  const fake={headers:{cookie:`est_access=${encodeURIComponent(token.access_token)}`}};
  const identity=await getIdentity(fake);
  if(!identity)return err(403,'Account is not authorized or is disabled.');
  return setCookies(json(200,{ok:true,role:identity.role,email:identity.user.email}),sessionHeaders(token));
 }
 if(action==='logout')return setCookies(json(200,{ok:true}),clearHeaders());
 if(action==='session'){
  const identity=await getIdentity(event);if(!identity)return err(401,'Sign in required');
  return setCookies(json(200,{ok:true,role:identity.role,email:identity.user.email}),identity.headers);
 }
 if(action==='register'){
  const email=String(v.email||'').trim().toLowerCase();
  if(!emailOK(email)||!/^.{12,128}$/.test(v.password||''))return err(400,'Valid email, 12+ character password and invitation required');
  // Invite token is sent in request and hashed on server: never trust client-side hashes.
  if(typeof v.invite!=='string'||v.invite.length<32)return err(400,'Invitation required');
  const digest=hash(v.invite);
  const inv=await api(`/rest/v1/estimator_invites?token_hash=eq.${digest}&select=email,expires_at,used_at,revoked_at,role`,{admin:true});
  if(inv.length!==1||inv[0].email!==email||inv[0].used_at||inv[0].revoked_at||Date.parse(inv[0].expires_at)<=Date.now())return err(403,'Invitation is invalid or expired');
  let user;
  try{
   const created=await api('/auth/v1/admin/users',{admin:true,method:'POST',body:{email,password:v.password,email_confirm:true}});user=created.user||created;
   await api('/rest/v1/rpc/estimator_redeem_invite',{admin:true,method:'POST',body:{p_hash:digest,p_email:email,p_user_id:user.id}});
  }catch(e){if(user?.id){try{await api(`/auth/v1/admin/users/${user.id}`,{admin:true,method:'DELETE'})}catch{}}throw e}
  return json(200,{ok:true,message:'Account created. Sign in.'});
 }
 if(action==='createInvite'||action==='listInvites'||action==='revokeInvite'){
  const identity=await getIdentity(event);if(!identity||identity.role!=='owner')return err(403,'Owner access only');
  if(action==='listInvites'){
   const invites=await api('/rest/v1/estimator_invites?select=id,email,role,created_at,expires_at,used_at,revoked_at&order=created_at.desc&limit=100',{admin:true});
   return setCookies(json(200,{invites}),identity.headers);
  }
  if(action==='revokeInvite'){
   if(!/^[0-9a-f-]{36}$/i.test(v.id||''))return err(400,'Invalid invite');
   await api(`/rest/v1/estimator_invites?id=eq.${v.id}&used_at=is.null`,{admin:true,method:'PATCH',body:{revoked_at:new Date().toISOString()}});
   return setCookies(json(200,{ok:true}),identity.headers);
  }
  const email=String(v.email||'').trim().toLowerCase();if(!emailOK(email))return err(400,'Enter a valid email');
  const role=v.role==='customer'?'customer':'trusted';
  const token=crypto.randomBytes(32).toString('hex');
  const expires=new Date(Date.now()+48*3600*1000).toISOString();
  await api('/rest/v1/estimator_invites',{admin:true,method:'POST',body:{email,role,token_hash:hash(token),expires_at:expires}});
  const host=event.headers.host;
  return setCookies(json(200,{ok:true,url:`https://${host}/?invite=${token}&email=${encodeURIComponent(email)}`,expires_at:expires}),identity.headers);
 }
 if(action==='listUsers'||action==='setUserStatus'){
  const identity=await getIdentity(event);if(!identity||identity.role!=='owner')return err(403,'Owner access only');
  if(action==='listUsers'){
   const profiles=await api('/rest/v1/estimator_profiles?select=user_id,email,role,enabled,created_at&order=created_at.desc',{admin:true});
   return setCookies(json(200,{profiles}),identity.headers);
  }
  if(!/^[0-9a-f-]{36}$/i.test(v.userId||'')||typeof v.enabled!=='boolean')return err(400,'Invalid user');
  await api(`/rest/v1/estimator_profiles?user_id=eq.${v.userId}`,{admin:true,method:'PATCH',body:{enabled:v.enabled}});
  return setCookies(json(200,{ok:true}),identity.headers);
 }
 return err(400,'Unknown action');
 }catch(e){return handleError(e)}
};
