const cors = {
  "Access-Control-Allow-Origin": "https://nekitlegislations-ai.github.io",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type,Authorization",
  "Vary": "Origin"
};
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{...cors,"Content-Type":"application/json; charset=utf-8"}});
async function hmac(key,data){const k=await crypto.subtle.importKey("raw",key,{name:"HMAC",hash:"SHA-256"},false,["sign"]);return new Uint8Array(await crypto.subtle.sign("HMAC",k,data))}
const hex=b=>Array.from(b).map(x=>x.toString(16).padStart(2,"0")).join("");
async function verifyInitData(initData,token){
  if(!initData||!token)throw new Error("Telegram auth is not configured");
  const p=new URLSearchParams(initData),hash=p.get("hash");if(!hash)throw new Error("Invalid Telegram data");
  p.delete("hash");const authDate=Number(p.get("auth_date"));if(!authDate||Math.abs(Date.now()/1000-authDate)>86400)throw new Error("Telegram session expired. Reopen the app.");
  const check=[...p.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>k+"="+v).join("\n");
  const secret=await hmac(new TextEncoder().encode("WebAppData"),new TextEncoder().encode(token));
  const actual=hex(await hmac(secret,new TextEncoder().encode(check)));
  if(actual.length!==hash.length)throw new Error("Telegram verification failed");
  let diff=0;for(let i=0;i<actual.length;i++)diff|=actual.charCodeAt(i)^hash.charCodeAt(i);if(diff!==0)throw new Error("Telegram verification failed");
  let user;try{user=JSON.parse(p.get("user")||"{}")}catch{throw new Error("Invalid Telegram user")}
  if(!user.id)throw new Error("Telegram user is missing");return user;
}
async function authUser(request,env){
  const header=request.headers.get("Authorization")||"";if(!header.startsWith("tma "))throw new Error("Please sign in with Telegram");
  const tg=await verifyInitData(header.slice(4),env.BOT_TOKEN);
  const id=String(tg.id),now=new Date().toISOString();
  const created=await env.DB.prepare("INSERT OR IGNORE INTO users (id, username, first_name, last_name, photo_url, balance, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1000, ?, ?)").bind(id,tg.username||null,tg.first_name||"Игрок",tg.last_name||null,tg.photo_url||null,now,now).run();\n  if(created.meta&&created.meta.changes===1)await env.DB.prepare("INSERT INTO transactions (id,user_id,type,amount,description,created_at) VALUES (?,?,?,?,?,?)").bind(crypto.randomUUID(),id,"topup",1000,"Стартовое начисление DROP",now).run();
  await env.DB.prepare("UPDATE users SET username=?, first_name=?, last_name=?, photo_url=?, updated_at=? WHERE id=?").bind(tg.username||null,tg.first_name||"Игрок",tg.last_name||null,tg.photo_url||null,now,id).run();
  const user=await env.DB.prepare("SELECT id,username,first_name,last_name,photo_url,balance FROM users WHERE id=?").bind(id).first();
  return {...user,is_admin:!!env.ADMIN_ID&&id===String(env.ADMIN_ID)};
}
async function handle(request,env){
  const url=new URL(request.url);if(request.method==="OPTIONS")return new Response(null,{headers:cors});
  if(url.pathname==="/health")return json({ok:true,service:"matreshka-drop-api"});
  if(!url.pathname.startsWith("/api/"))return json({error:"Not found"},404);
  try{
    if(!env.DB||!env.BOT_TOKEN)throw new Error("Server is not configured");
    const user=await authUser(request,env),id=String(user.id);
    if(url.pathname==="/api/auth"&&request.method==="POST")return json({user});
    if(url.pathname==="/api/me"&&request.method==="GET")return json({user});
    if(url.pathname==="/api/transactions"&&request.method==="GET"){
      const rows=await env.DB.prepare("SELECT id,type,amount,description,created_at FROM transactions WHERE user_id=? ORDER BY created_at DESC LIMIT 100").bind(id).all();
      return json({transactions:rows.results||[]});
    }
    if(url.pathname==="/api/game/play"&&request.method==="POST"){
      const body=await request.json(),game=String(body.game||""),stake=Math.floor(Number(body.stake));
      if(!["crash","mines","higher"].includes(game))return json({error:"Unknown game"},400);
      if(!Number.isSafeInteger(stake)||stake<10||stake>1000000)return json({error:"Ставка должна быть от 10 до 1 000 000 DROP"},400);
      const current=await env.DB.prepare("SELECT balance FROM users WHERE id=?").bind(id).first();
      if(!current||current.balance<stake)return json({error:"Недостаточно DROP на балансе"},400);
      const rates={crash:{chance:.43,multiplier:2.1},mines:{chance:.46,multiplier:2.0},higher:{chance:.48,multiplier:1.95}},rule=rates[game];
      const win=crypto.getRandomValues(new Uint32Array(1))[0]/4294967296<rule.chance;
      const payout=win?Math.floor(stake*rule.multiplier):0,net=payout-stake,now=new Date().toISOString();
      const debit=await env.DB.prepare("UPDATE users SET balance=balance-?,updated_at=? WHERE id=? AND balance>=?").bind(stake,now,id,stake).run();
      if(!debit.meta||debit.meta.changes!==1)return json({error:"Баланс изменился. Обнови страницу."},409);
      await env.DB.prepare("INSERT INTO transactions (id,user_id,type,amount,description,created_at) VALUES (?,?,?,?,?,?)").bind(crypto.randomUUID(),id,"game",-stake,"Ставка · "+({crash:"Краш",mines:"Мины",higher:"Больше-меньше"}[game]),now).run();
      if(payout>0){
        await env.DB.prepare("UPDATE users SET balance=balance+?,updated_at=? WHERE id=?").bind(payout,now,id).run();
        await env.DB.prepare("INSERT INTO transactions (id,user_id,type,amount,description,created_at) VALUES (?,?,?,?,?,?)").bind(crypto.randomUUID(),id,"game",payout,"Выигрыш · "+({crash:"Краш",mines:"Мины",higher:"Больше-меньше"}[game]),now).run();
      }
      const updated=await env.DB.prepare("SELECT balance FROM users WHERE id=?").bind(id).first();
      return json({win,payout,net,balance:updated.balance,message:win?"Победа! Начислено "+payout+" DROP.":"Раунд завершён. Ставка не выиграла."});
    }
    if(url.pathname==="/api/admin"&&request.method==="GET"){
      if(!user.is_admin)return json({error:"Доступ запрещён"},403);
      const count=await env.DB.prepare("SELECT COUNT(*) AS n FROM users").first();return json({users_count:count?.n||0});
    }
    return json({error:"Not found"},404);
  }catch(e){return json({error:e.message||"Server error"},e.message==="Please sign in with Telegram"?401:400)}
}
export default {fetch:handle};