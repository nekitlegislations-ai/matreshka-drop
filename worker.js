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

async function ensureSupportTables(env){
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS support_tickets (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, title TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', created_at TEXT NOT NULL, updated_at TEXT NOT NULL)").run();
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS support_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, ticket_id INTEGER NOT NULL, sender_id TEXT NOT NULL, sender_role TEXT NOT NULL, message TEXT, photo_file_id TEXT, created_at TEXT NOT NULL)").run();
  await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_support_tickets_user ON support_tickets(user_id, updated_at DESC)").run();
  await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_support_messages_ticket ON support_messages(ticket_id, created_at ASC)").run();
}
async function sendTelegramSupport(env,chatId,text,photoData,ticketId){
  const prefix="Заявка №"+ticketId+" · MATRESHKA DROP\n";
  if(photoData){
    const match=String(photoData).match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);
    if(!match)throw new Error("Можно прикрепить только PNG, JPG или WEBP.");
    if(match[2].length>7_000_000)throw new Error("Скриншот слишком большой. Максимум 5 МБ.");
    const bytes=Uint8Array.from(atob(match[2]),c=>c.charCodeAt(0));
    const form=new FormData();form.append("chat_id",String(chatId));form.append("caption",(prefix+String(text||"Скриншот")).slice(0,1000));form.append("photo",new Blob([bytes],{type:match[1]}),"screenshot");
    const res=await fetch("https://api.telegram.org/bot"+env.BOT_TOKEN+"/sendPhoto",{method:"POST",body:form});
    const data=await res.json();if(!data.ok)throw new Error("Не удалось отправить скриншот в Telegram.");
    return data.result?.photo?.at(-1)?.file_id||null;
  }
  const res=await fetch("https://api.telegram.org/bot"+env.BOT_TOKEN+"/sendMessage",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({chat_id:chatId,text:(prefix+String(text||"")).slice(0,4000)})});
  const data=await res.json();if(!data.ok)throw new Error("Не удалось отправить уведомление в Telegram.");
  return null;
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

    if(url.pathname.startsWith("/api/support/")||url.pathname==="/api/admin/support/tickets"){
      await ensureSupportTables(env);
      const admin=!!user.is_admin;
      if(url.pathname==="/api/support/tickets"&&request.method==="GET"){
        const rows=await env.DB.prepare("SELECT id,title,status,created_at,updated_at FROM support_tickets WHERE user_id=? ORDER BY updated_at DESC").bind(id).all();
        return json({tickets:rows.results||[]});
      }
      if(url.pathname==="/api/support/tickets"&&request.method==="POST"){
        const body=await request.json(),message=String(body.message||"").trim(),photo=body.photo||null;
        const now=new Date().toISOString(),title="Заявка";
        const made=await env.DB.prepare("INSERT INTO support_tickets (user_id,title,status,created_at,updated_at) VALUES (?,?, 'open', ?, ?)").bind(id,title,now,now).run();
        const ticketId=made.meta?.last_row_id;
        if(!ticketId)return json({error:"Не удалось создать заявку."},500);
        let photoId=null;
        if(message||photo){
          const notification="Новое обращение от "+(user.username?"@"+user.username:user.first_name||id)+" (ID "+id+")";
          if(photo)photoId=await sendTelegramSupport(env,env.ADMIN_ID,notification+"\\n"+message,photo,ticketId);
          else await sendTelegramSupport(env,env.ADMIN_ID,notification+"\\n"+message,null,ticketId);
          await env.DB.prepare("INSERT INTO support_messages (ticket_id,sender_id,sender_role,message,photo_file_id,created_at) VALUES (?,?,?,?,?,?)").bind(ticketId,id,"user",message,photoId,now).run();
        }else{
          await sendTelegramSupport(env,env.ADMIN_ID,"Создана новая заявка от "+(user.username?"@"+user.username:user.first_name||id)+" (ID "+id+")",null,ticketId);
        }
        return json({ticket:{id:ticketId,title:"Заявка №"+ticketId,status:"open",created_at:now}});
      }
      if(url.pathname==="/api/admin/support/tickets"&&request.method==="GET"){
        if(!admin)return json({error:"Доступ запрещён"},403);
        const rows=await env.DB.prepare("SELECT t.id,t.user_id,t.title,t.status,t.created_at,t.updated_at,u.username,u.first_name FROM support_tickets t LEFT JOIN users u ON u.id=t.user_id ORDER BY t.updated_at DESC LIMIT 200").all();
        return json({tickets:rows.results||[]});
      }
      const match=url.pathname.match(/^\/api\/support\/tickets\/(\d+)\/messages$/);
      if(match){
        const ticketId=Number(match[1]),ticket=await env.DB.prepare("SELECT * FROM support_tickets WHERE id=?").bind(ticketId).first();
        if(!ticket||(!admin&&ticket.user_id!==id))return json({error:"Заявка не найдена"},404);
        if(request.method==="GET"){
          const rows=await env.DB.prepare("SELECT id,sender_role,message,photo_file_id,created_at FROM support_messages WHERE ticket_id=? ORDER BY created_at ASC").bind(ticketId).all();
          return json({messages:rows.results||[],ticket});
        }
        if(request.method==="POST"){
          const body=await request.json(),message=String(body.message||"").trim(),photo=body.photo||null;
          if(!message&&!photo)return json({error:"Напиши сообщение или прикрепи скриншот."},400);
          const now=new Date().toISOString(),role=admin?"admin":"user",recipient=admin?ticket.user_id:env.ADMIN_ID;
          let photoId=null;
          if(photo)photoId=await sendTelegramSupport(env,recipient,(admin?"Ответ разработчика":"Сообщение игрока")+"\n"+message,photo,ticketId);
          else await sendTelegramSupport(env,recipient,(admin?"Ответ разработчика":"Сообщение игрока")+"\n"+message,null,ticketId);
          await env.DB.prepare("INSERT INTO support_messages (ticket_id,sender_id,sender_role,message,photo_file_id,created_at) VALUES (?,?,?,?,?,?)").bind(ticketId,id,role,message,photoId,now).run();
          await env.DB.prepare("UPDATE support_tickets SET updated_at=?,status=? WHERE id=?").bind(now,admin?"answered":"open",ticketId).run();
          return json({ok:true});
        }
      }
      return json({error:"Not found"},404);
    }
    if(url.pathname==="/api/admin"&&request.method==="GET"){
      if(!user.is_admin)return json({error:"Доступ запрещён"},403);
      const count=await env.DB.prepare("SELECT COUNT(*) AS n FROM users").first();return json({users_count:count?.n||0});
    }
    return json({error:"Not found"},404);
  }catch(e){return json({error:e.message||"Server error"},e.message==="Please sign in with Telegram"?401:400)}
}
export default {fetch:handle};