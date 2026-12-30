const fs=require('node:fs/promises');const path=require('node:path');
const {getIdentity,handleError}=require('./__shared');
const types={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8'};
exports.handler=async(event)=>{
 if(event.httpMethod!=='GET')return {statusCode:405,body:'Method not allowed'};
 try{
  const identity=await getIdentity(event);
  if(!identity)return {statusCode:302,headers:{Location:'/?signin=1','Cache-Control':'no-store'},body:''};
  const raw=(event.path.split('/.netlify/functions/protected/')[1] || event.path.split('/app/')[1] || 'index.html');
  const name=decodeURIComponent(raw);
  const allowed=['index.html','upgrade.js','pricing.js','travel.js','travel.css'];
  if(!allowed.includes(name))return {statusCode:404,body:'Not found'};
  const candidates=[path.resolve(__dirname,'../../private',name),path.resolve(process.cwd(),'private',name),path.resolve(__dirname,'private',name)];
  let contents;for(const filename of candidates){try{contents=await fs.readFile(filename,'utf8');break}catch(e){if(e.code!=='ENOENT')throw e}}
  if(contents===undefined)throw Error('Protected estimator assets missing from function bundle');
  const response={statusCode:200,headers:{'Content-Type':types[path.extname(name)],'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'},body:contents};
  if(identity.headers.length)response.multiValueHeaders={'Set-Cookie':identity.headers};
  // Rewrite relative assets so the app works at /app and /app/.
  if(name==='index.html')response.body=contents.replace('<head>','<head>\n<base href="/app/">');
  return response;
 }catch(e){return handleError(e)}
};
