const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Methods":"GET,POST,OPTIONS","Access-Control-Allow-Headers":"Content-Type,Authorization","Access-Control-Max-Age":"86400"};
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{...cors,"Content-Type":"application/json; charset=utf-8"}});
const enc=new TextEncoder();
const b64=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const unb64=s=>Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")+"=".repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));
async function sign(data,secret){const k=await crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);return b64(await crypto.subtle.sign("HMAC",k,enc.encode(data)))}
async function passwordHash(password,salt){const key=await crypto.subtle.importKey("raw",enc.encode(password),"PBKDF2",false,["deriveBits"]);const bits=await crypto.subtle.deriveBits({name:"PBKDF2",salt:unb64(salt),iterations:100000,hash:"SHA-256"},key,256);return b64(bits)}
function secureRandomInt(max){if(!Number.isInteger(max)||max<1||max>0x100000000)throw Error("Invalid random range");const limit=Math.floor(0x100000000/max)*max;let value;do{value=crypto.getRandomValues(new Uint32Array(1))[0]}while(value>=limit);return value%max}
async function makePasswordRecord(password){const salt=b64(crypto.getRandomValues(new Uint8Array(16)));return "pbkdf2$100000$"+salt+"$"+await passwordHash(password,salt)}
async function verifyPassword(password,record){const p=String(record||"").split("$");if(p.length!==4||p[0]!=="pbkdf2"||p[1]!=="100000")return false;return await passwordHash(password,p[2])===p[3]}
async function token(payload,env){if(!env.AUTH_SECRET)throw Error("Не настроен AUTH_SECRET");const body=b64(enc.encode(JSON.stringify({...payload,exp:Date.now()+31536000000})));return body+"."+await sign(body,env.AUTH_SECRET)}
async function session(req,env){const h=req.headers.get("Authorization")||"",p=(h.startsWith("Bearer ")?h.slice(7):"").split(".");if(p.length!==2||!env.AUTH_SECRET)throw Error("Сессия истекла. Войди снова.");if(await sign(p[0],env.AUTH_SECRET)!==p[1])throw Error("Недействительная сессия");let x;try{x=JSON.parse(new TextDecoder().decode(unb64(p[0])))}catch{throw Error("Недействительная сессия")}if(x.exp<Date.now())throw Error("Сессия истекла. Войди снова.");return x}
let schemaReady=null;
async function schema(env){
 if(!schemaReady)schemaReady=schemaInit(env).catch(error=>{schemaReady=null;throw error;});
 return schemaReady;
}
async function schemaInit(env){const statements=[
"CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,username TEXT,first_name TEXT NOT NULL,last_name TEXT,photo_url TEXT,balance INTEGER NOT NULL DEFAULT 0 CHECK(balance >= 0),created_at TEXT NOT NULL,updated_at TEXT NOT NULL)",
 "CREATE TABLE IF NOT EXISTS casino_presence(user_id TEXT PRIMARY KEY,seen_at INTEGER NOT NULL)",
 "CREATE TABLE IF NOT EXISTS visitor_presence(visitor_id TEXT PRIMARY KEY,seen_at INTEGER NOT NULL)",
 "CREATE INDEX IF NOT EXISTS idx_visitor_presence_seen ON visitor_presence(seen_at)",
 "CREATE INDEX IF NOT EXISTS idx_casino_presence_seen ON casino_presence(seen_at)",
"CREATE TABLE IF NOT EXISTS transactions(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),type TEXT NOT NULL CHECK(type IN ('topup','game','admin')),amount INTEGER NOT NULL,description TEXT NOT NULL,created_at TEXT NOT NULL)",
"CREATE INDEX IF NOT EXISTS idx_transactions_user_created ON transactions(user_id,created_at DESC)",
"CREATE TABLE IF NOT EXISTS admin_audit(id INTEGER PRIMARY KEY AUTOINCREMENT,admin_id TEXT NOT NULL,target_user_id TEXT NOT NULL,action TEXT NOT NULL,details TEXT,created_at TEXT NOT NULL)",
"CREATE TABLE IF NOT EXISTS admin_login_attempts(ip_hash TEXT NOT NULL,created_at INTEGER NOT NULL)","CREATE TABLE IF NOT EXISTS player_setup_codes(user_id TEXT PRIMARY KEY,code_hash TEXT NOT NULL,expires_at INTEGER NOT NULL)",
"CREATE TABLE IF NOT EXISTS referral_profiles(user_id TEXT PRIMARY KEY,code TEXT NOT NULL UNIQUE,created_at TEXT NOT NULL)",
"CREATE TABLE IF NOT EXISTS referral_links(inviter_id TEXT NOT NULL,invitee_id TEXT NOT NULL UNIQUE,code TEXT NOT NULL,created_at TEXT NOT NULL)",
"CREATE INDEX IF NOT EXISTS idx_referral_links_inviter ON referral_links(inviter_id)",
"CREATE TABLE IF NOT EXISTS referral_claims(user_id TEXT NOT NULL,milestone INTEGER NOT NULL,reward INTEGER NOT NULL,claim_id TEXT NOT NULL UNIQUE,claimed_at TEXT NOT NULL,PRIMARY KEY(user_id,milestone))","CREATE TABLE IF NOT EXISTS daily_bonus_claims(user_id TEXT NOT NULL,day TEXT NOT NULL,reward INTEGER NOT NULL,claimed_at TEXT NOT NULL,PRIMARY KEY(user_id,day))","CREATE TABLE IF NOT EXISTS promo_codes(code TEXT PRIMARY KEY,reward INTEGER NOT NULL,active INTEGER NOT NULL DEFAULT 1)","CREATE TABLE IF NOT EXISTS promo_claims(user_id TEXT NOT NULL,code TEXT NOT NULL,claimed_at TEXT NOT NULL,PRIMARY KEY(user_id,code))",
"CREATE INDEX IF NOT EXISTS idx_admin_login_attempts_ip_time ON admin_login_attempts(ip_hash,created_at)",
"CREATE TABLE IF NOT EXISTS support_tickets(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id TEXT NOT NULL,title TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'open',created_at TEXT NOT NULL,updated_at TEXT NOT NULL)",
"CREATE TABLE IF NOT EXISTS support_messages(id INTEGER PRIMARY KEY AUTOINCREMENT,ticket_id INTEGER NOT NULL,sender_id TEXT NOT NULL,sender_role TEXT NOT NULL,message TEXT,photo_file_id TEXT,created_at TEXT NOT NULL)",
"CREATE INDEX IF NOT EXISTS idx_support_tickets_user ON support_tickets(user_id,updated_at DESC)",
"CREATE INDEX IF NOT EXISTS idx_support_messages_ticket ON support_messages(ticket_id,created_at ASC)"].map(sql=>env.DB.prepare(sql));await env.DB.batch(statements);await env.DB.batch([env.DB.prepare("INSERT OR IGNORE INTO promo_codes(code,reward,active) VALUES(?,?,1)").bind("DROPSTART",100),env.DB.prepare("INSERT OR IGNORE INTO promo_codes(code,reward,active) VALUES(?,?,1)").bind("DROP1117",500000)]);const cols=await env.DB.prepare("PRAGMA table_info(users)").all(),known=new Set((cols.results||[]).map(c=>c.name));const migrations=[["server_number","ALTER TABLE users ADD COLUMN server_number TEXT"],["nickname","ALTER TABLE users ADD COLUMN nickname TEXT"],["is_banned","ALTER TABLE users ADD COLUMN is_banned INTEGER NOT NULL DEFAULT 0"],["balance_locked","ALTER TABLE users ADD COLUMN balance_locked INTEGER NOT NULL DEFAULT 0"],["welcome_credit_granted","ALTER TABLE users ADD COLUMN welcome_credit_granted INTEGER NOT NULL DEFAULT 0"],["password_hash","ALTER TABLE users ADD COLUMN password_hash TEXT"],["auth_version","ALTER TABLE users ADD COLUMN auth_version INTEGER NOT NULL DEFAULT 1"],["google_sub","ALTER TABLE users ADD COLUMN google_sub TEXT"]].filter(([name])=>!known.has(name)).map(([,sql])=>env.DB.prepare(sql));for(const migration of migrations){try{await migration.run()}catch(error){if(!/duplicate column name/i.test(String(error.message||error)))throw error}}await env.DB.prepare("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_sub ON users(google_sub) WHERE google_sub IS NOT NULL").run();const now=new Date().toISOString();await env.DB.batch([env.DB.prepare("INSERT OR IGNORE INTO users(id,username,first_name,balance,created_at,updated_at,server_number,nickname) VALUES(?,?,?,?,?,?,?,?)").bind("admin","Admins","Администратор",0,now,now,"150","Admins"),env.DB.prepare("UPDATE users SET balance=CASE WHEN balance=0 THEN 1000 ELSE balance END,welcome_credit_granted=1 WHERE id='admin' AND welcome_credit_granted=0"),env.DB.prepare("UPDATE users SET welcome_credit_granted=1 WHERE balance>0 AND welcome_credit_granted=0"),env.DB.prepare("UPDATE users SET balance=1000,welcome_credit_granted=1 WHERE balance=0 AND welcome_credit_granted=0")]);}
async function saveMessage(env,ticket,sender,role,message,photo,now){let stored=null;if(photo){const m=String(photo).match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);if(!m)throw Error("Разрешены только PNG, JPG и WEBP");if(m[2].length>350000)throw Error("Скриншот слишком большой. Максимум около 250 КБ");stored=photo}await env.DB.prepare("INSERT INTO support_messages(ticket_id,sender_id,sender_role,message,photo_file_id,created_at) VALUES(?,?,?,?,?,?)").bind(ticket,sender,role,message,stored,now).run()}

async function ensureCrashTables(env){
 return ensureCrashTablesInit(env);
}
async function ensureCrashTablesInit(env){
 await env.DB.batch([env.DB.prepare("CREATE TABLE IF NOT EXISTS crash_state(id INTEGER PRIMARY KEY CHECK(id=1),round_id TEXT NOT NULL,phase TEXT NOT NULL,betting_started_at INTEGER NOT NULL,flight_started_at INTEGER,crash_multiplier REAL NOT NULL,crash_at_ms INTEGER,finished_at INTEGER)"),env.DB.prepare("CREATE TABLE IF NOT EXISTS crash_bets(id TEXT PRIMARY KEY,round_id TEXT NOT NULL,user_id TEXT NOT NULL,nickname TEXT NOT NULL,server_number TEXT,stake INTEGER NOT NULL,auto_cashout REAL,status TEXT NOT NULL DEFAULT 'active',cashout_multiplier REAL,payout INTEGER NOT NULL DEFAULT 0,created_at INTEGER NOT NULL,settled_at INTEGER,UNIQUE(round_id,user_id))"),env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_crash_bets_round ON crash_bets(round_id,status,created_at)"),env.DB.prepare("CREATE TABLE IF NOT EXISTS crash_history(round_id TEXT PRIMARY KEY,multiplier REAL NOT NULL,finished_at INTEGER NOT NULL)"),env.DB.prepare("CREATE TABLE IF NOT EXISTS casino_rounds(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,game TEXT NOT NULL,stake INTEGER NOT NULL,current_payout INTEGER NOT NULL,step INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL,created_at TEXT NOT NULL,mine_layout TEXT,picked_cells TEXT NOT NULL DEFAULT '[]')")]);

 const legacy=await env.DB.prepare("SELECT id,user_id,current_payout FROM casino_rounds WHERE game='crash' AND status='active'").all();
 for(const row of (legacy.results||[])){
  const amount=Number(row.current_payout)||0,now=new Date().toISOString();
  await env.DB.batch([
   env.DB.prepare("UPDATE casino_rounds SET status='paying' WHERE id=? AND status='active'").bind(row.id),
   env.DB.prepare("UPDATE users SET balance=balance+(SELECT current_payout FROM casino_rounds WHERE id=? AND status='paying'),updated_at=? WHERE id=? AND EXISTS(SELECT 1 FROM casino_rounds WHERE id=? AND status='paying')").bind(row.id,now,row.user_id,row.id),
   env.DB.prepare("INSERT OR IGNORE INTO transactions(id,user_id,type,amount,description,created_at) SELECT ?,?,'game',?,?,? FROM casino_rounds WHERE id=? AND status='paying'").bind("crash-legacy-close:"+row.id,row.user_id,amount,"CRASH · возврат при переходе на новый режим",now,row.id),
   env.DB.prepare("UPDATE casino_rounds SET status='cashed' WHERE id=? AND status='paying'").bind(row.id)
  ]);
 }
}
async function closeLegacyCrashRounds(env,userId){
 const rows=await env.DB.prepare("SELECT id,user_id,current_payout FROM casino_rounds WHERE game='crash' AND status='active' AND (? IS NULL OR user_id=?)").bind(userId??null,userId??null).all();
 for(const row of (rows.results||[])){
  const amount=Number(row.current_payout)||0,now=new Date().toISOString();
  await env.DB.batch([
   env.DB.prepare("UPDATE casino_rounds SET status='paying' WHERE id=? AND user_id=? AND status='active'").bind(row.id,row.user_id),
   env.DB.prepare("UPDATE users SET balance=balance+(SELECT current_payout FROM casino_rounds WHERE id=? AND user_id=? AND status='paying'),updated_at=? WHERE id=? AND EXISTS(SELECT 1 FROM casino_rounds WHERE id=? AND user_id=? AND status='paying')").bind(row.id,row.user_id,now,row.user_id,row.id,row.user_id),
   env.DB.prepare("INSERT OR IGNORE INTO transactions(id,user_id,type,amount,description,created_at) SELECT ?,?,'game',?,?,? FROM casino_rounds WHERE id=? AND user_id=? AND status='paying'").bind("crash-legacy-close:"+row.id,row.user_id,amount,"CRASH · возврат незавершённого старого раунда",now,row.id,row.user_id),
   env.DB.prepare("UPDATE casino_rounds SET status='cashed' WHERE id=? AND user_id=? AND status='paying'").bind(row.id,row.user_id)
  ]);
 }
}
function crashPoint(){const r=crypto.getRandomValues(new Uint32Array(1))[0]/4294967296;return Math.min(309,Math.max(1.08,Math.floor((0.95/(1-r))*100)/100));}
async function crashAutoSettle(env,round,now){
 if(round.phase!=="running")return;
 // Never settle an auto-cashout using time after the actual crash.
 const crashAt=Number(round.crash_at_ms)||now;
 const effectiveNow=Math.min(now,crashAt);
 const elapsed=Math.max(0,effectiveNow-Number(round.flight_started_at));
 const current=Math.min(309,Number(round.crash_multiplier)||309,Math.exp(elapsed/16000));
 const due=await env.DB.prepare("SELECT id,user_id,stake,auto_cashout FROM crash_bets WHERE round_id=? AND status='active' AND auto_cashout IS NOT NULL AND auto_cashout<=? ").bind(round.round_id,current).all();
 for(const bet of (due.results||[])){
  const target=Number(bet.auto_cashout),payout=Math.floor(Number(bet.stake)*target),at=new Date(now).toISOString();
  await env.DB.batch([
   env.DB.prepare("UPDATE crash_bets SET status='paying',cashout_multiplier=?,payout=?,settled_at=? WHERE id=? AND status='active'").bind(target,payout,now,bet.id),
   env.DB.prepare("UPDATE users SET balance=balance+(SELECT payout FROM crash_bets WHERE id=? AND status='paying'),updated_at=? WHERE id=? AND EXISTS(SELECT 1 FROM crash_bets WHERE id=? AND status='paying')").bind(bet.id,at,bet.user_id,bet.id),
   env.DB.prepare("INSERT OR IGNORE INTO transactions(id,user_id,type,amount,description,created_at) SELECT ?,?,'game',?,?,? FROM crash_bets WHERE id=? AND status='paying'").bind("crash-payout:"+bet.id,bet.user_id,payout,"CRASH · авто-забор ×"+target.toFixed(2),at,bet.id),
   env.DB.prepare("UPDATE crash_bets SET status='cashed' WHERE id=? AND status='paying'").bind(bet.id)
  ]);
 }
}
async function currentCrashRound(env){
 await ensureCrashTables(env);let now=Date.now(),round=await env.DB.prepare("SELECT * FROM crash_state WHERE id=1").first();
 if(!round){const rid=crypto.randomUUID();await env.DB.prepare("INSERT OR IGNORE INTO crash_state(id,round_id,phase,betting_started_at,crash_multiplier) VALUES(1,?,'betting',?,?)").bind(rid,now,crashPoint()).run();round=await env.DB.prepare("SELECT * FROM crash_state WHERE id=1").first();}
 if(round.phase==="betting"&&now>=round.betting_started_at+10000){const flight=round.betting_started_at+10000,point=Number(round.crash_multiplier)||1,crashAt=flight+Math.max(0,Math.log(point)*16000);await env.DB.prepare("UPDATE crash_state SET phase='running',flight_started_at=?,crash_at_ms=? WHERE id=1 AND round_id=? AND phase='betting'").bind(flight,crashAt,round.round_id).run();round=await env.DB.prepare("SELECT * FROM crash_state WHERE id=1").first();}
 if(round.phase==="running"){await crashAutoSettle(env,round,now);if(now>=Number(round.crash_at_ms)){const finish=now;await env.DB.batch([env.DB.prepare("UPDATE crash_state SET phase='crashed',finished_at=? WHERE id=1 AND round_id=? AND phase='running'").bind(finish,round.round_id),env.DB.prepare("UPDATE crash_bets SET status='lost',settled_at=? WHERE round_id=? AND status='active'").bind(finish,round.round_id),env.DB.prepare("INSERT OR IGNORE INTO crash_history(round_id,multiplier,finished_at) VALUES(?,?,?)").bind(round.round_id,round.crash_multiplier,finish)]);round=await env.DB.prepare("SELECT * FROM crash_state WHERE id=1").first();}}
 if(round.phase==="crashed"&&now>=Number(round.finished_at||now)){const rid=crypto.randomUUID();await env.DB.prepare("UPDATE crash_state SET round_id=?,phase='betting',betting_started_at=?,flight_started_at=NULL,crash_multiplier=?,crash_at_ms=NULL,finished_at=NULL WHERE id=1 AND round_id=? AND phase='crashed'").bind(rid,now,crashPoint(),round.round_id).run();round=await env.DB.prepare("SELECT * FROM crash_state WHERE id=1").first();}
 return round;
}
async function crashStateResponse(env,userId){
 const round=await currentCrashRound(env),now=Date.now();
 const bets=await env.DB.prepare("SELECT nickname,server_number,stake,status,cashout_multiplier,payout,created_at FROM crash_bets WHERE round_id=? ORDER BY created_at ASC LIMIT 250").bind(round.round_id).all();
 const own=await env.DB.prepare("SELECT id,stake,auto_cashout,status,cashout_multiplier,payout FROM crash_bets WHERE round_id=? AND user_id=?").bind(round.round_id,userId).first(),history=await env.DB.prepare("SELECT multiplier,finished_at FROM crash_history ORDER BY finished_at DESC LIMIT 12").all(),bal=await env.DB.prepare("SELECT balance FROM users WHERE id=?").bind(userId).first(),elapsed=round.phase==="running"?Math.max(0,now-Number(round.flight_started_at)):0;
 return {round:{round_id:round.round_id,phase:round.phase,betting_started_at:round.betting_started_at,flight_started_at:round.flight_started_at,crash_multiplier:round.phase==="crashed"?round.crash_multiplier:null,finished_at:round.finished_at,current_multiplier:round.phase==="running"?Math.min(309,Math.exp(elapsed/16000)):1},bets:bets.results||[],ownBet:own,history:history.results||[],totalStake:(bets.results||[]).reduce((n,b)=>n+Number(b.stake),0),balance:bal?.balance??0,serverNow:now};
}

async function handle(req,env){const u=new URL(req.url);if(req.method==="OPTIONS")return new Response(null,{headers:cors});if(u.pathname==="/health"){try{if(!env.DB)throw Error("D1 database binding missing");await schema(env);await env.DB.prepare("SELECT 1 AS ok").first();return json({ok:true,db:true,service:"matreshka-drop-api",version:"2026-12-16-auth-pbkdf2-100k-v2"});}catch(e){return json({ok:false,db:false,service:"matreshka-drop-api",error:e.message||"Database check failed"},503);}}if(req.method==="POST"&&u.pathname==="/api/auth/google-login"){try{if(!env.AUTH_SECRET)throw Error("Не настроен AUTH_SECRET");const b=await req.json(),credential=String(b.credential||"");if(!credential||credential.length>10000)return json({error:"Не получен Google credential"},400);const response=await fetch("https://oauth2.googleapis.com/tokeninfo?id_token="+encodeURIComponent(credential),{signal:AbortSignal.timeout(8000)});if(!response.ok)return json({error:"Google-токен не прошёл проверку"},401);const claims=await response.json();if(claims.aud!=="830312669737-4v3vnu6oe5ode1a76dviki05u892boug.apps.googleusercontent.com"||(claims.iss!=="https://accounts.google.com"&&claims.iss!=="accounts.google.com")||!(claims.email_verified===true||claims.email_verified==="true")||Number(claims.exp)*1000<=Date.now()||!claims.sub||!claims.email)return json({error:"Не удалось подтвердить Google-аккаунт"},401);const email=String(claims.email).toLowerCase();if(email==="nekit.legislations@gmail.com")return json({token:await token({sub:"admin",role:"admin"},env),user:{id:"admin",first_name:"Администратор",username:"admin",is_admin:true}});if(!env.DB)throw Error("Не подключена база D1");await schema(env);const now=new Date().toISOString();const googleSub=String(claims.sub),name=String(claims.name||claims.given_name||email.split("@")[0]).trim().slice(0,80)||"Игрок",photo=String(claims.picture||"").startsWith("https://")?String(claims.picture).slice(0,1000):null;let user=await env.DB.prepare("SELECT id,is_banned FROM users WHERE google_sub=?").bind(googleSub).first();if(!user){const id="google:"+googleSub;await env.DB.prepare("INSERT OR IGNORE INTO users(id,username,first_name,last_name,photo_url,balance,created_at,updated_at,google_sub,nickname,welcome_credit_granted) VALUES(?,?,?,?,?,1000,?,?,?,?,1)").bind(id,email,name,String(claims.family_name||"").slice(0,80),photo,now,now,googleSub,name).run();user=await env.DB.prepare("SELECT id,is_banned FROM users WHERE google_sub=?").bind(googleSub).first();if(!user)return json({error:"Не удалось создать аккаунт. Попробуй ещё раз."},500);const referralCode=String(b.referral_code||"").trim().toUpperCase();if(referralCode&&/^[A-Z0-9]{6,12}$/.test(referralCode))await env.DB.prepare("INSERT OR IGNORE INTO referral_links(inviter_id,invitee_id,code,created_at) SELECT user_id,?,?,? FROM referral_profiles WHERE code=? AND user_id<>?").bind(user.id,referralCode,now,referralCode,user.id).run();}if(user.is_banned)return json({error:"Аккаунт заблокирован администратором"},403);const fresh=await env.DB.prepare("SELECT id,username,first_name,balance,photo_url,server_number,nickname,google_sub FROM users WHERE id=?").bind(user.id).first(),ver=Number((await env.DB.prepare("SELECT auth_version FROM users WHERE id=?").bind(user.id).first())?.auth_version||1);return json({user:{...fresh,is_admin:false},token:await token({sub:user.id,role:"player",ver,auth:"google"},env)});}catch(e){return json({error:e.message||"Ошибка входа Google"},500)}}if(!u.pathname.startsWith("/api/"))return json({error:"Not found"},404);try{if(!env.DB)throw Error("Не подключена база D1");await schema(env);if(u.pathname==="/api/visitor-presence"&&req.method==="POST"){const b=await req.json(),visitorId=String(b.visitor_id||"");if(!/^[A-Za-z0-9_-]{12,80}$/.test(visitorId))return json({error:"Invalid visitor id"},400);const now=Date.now();await env.DB.prepare("INSERT INTO visitor_presence(visitor_id,seen_at) VALUES(?,?) ON CONFLICT(visitor_id) DO UPDATE SET seen_at=excluded.seen_at").bind(visitorId,now).run();await env.DB.prepare("DELETE FROM visitor_presence WHERE seen_at<?").bind(now-300000).run();return json({ok:true});}if(u.pathname==="/api/online"&&req.method==="GET"){const cutoff=Date.now()-90000;const row=await env.DB.prepare("SELECT COUNT(*) AS count FROM visitor_presence WHERE seen_at>?").bind(cutoff).first();return json({online:Number(row?.count||0)});}if(req.method==="POST"&&u.pathname==="/api/auth"){
 const b=await req.json(),server=String(b.server||"").trim(),nickname=String(b.nickname||"").trim(),password=String(b.password||"");
 if(!/^\d{1,3}$/.test(server))throw Error("Введи номер игрового сервера от 1 до 34");
 if(!/^[A-Za-zА-Яа-яЁё0-9_]{2,32}$/.test(nickname))throw Error("Ник: 2–32 символа, буквы, цифры или подчёркивание");
 if(server==="150"&&nickname.toLocaleLowerCase("ru-RU")==="admins")return json({error:"Это имя зарезервировано для входа администратора"},403);
 if(Number(server)<1||Number(server)>34)throw Error("В Matreshka RP доступны игровые серверы с 1 по 34");
 const id="rp:"+server+":"+nickname.toLocaleLowerCase("ru-RU"),now=new Date().toISOString();
 let user=await env.DB.prepare("SELECT id,password_hash FROM users WHERE id=?").bind(id).first();
 if(user?.password_hash&&!password)return json({needsPassword:true,needsSetup:false,needsLogin:true});
 if(!user&&!password)return json({needsPassword:true,needsSetup:false});
 if(user&&!user.password_hash)return json({needsPassword:true,needsSetup:true,needsLogin:true});
 if(!password||password.length<8||password.length>128)return json({error:"Пароль должен содержать от 8 до 128 символов"},400);
 if(!user){
  await env.DB.prepare("INSERT OR IGNORE INTO users(id,username,first_name,balance,created_at,updated_at,server_number,nickname,password_hash) VALUES(?,?,?,0,?,?,?,?,?)").bind(id,nickname,nickname,now,now,server,nickname,await makePasswordRecord(password)).run();
  user=await env.DB.prepare("SELECT id,password_hash FROM users WHERE id=?").bind(id).first();
  if(!user?.password_hash)return json({error:"Не удалось создать аккаунт. Попробуй ещё раз."},409);
  if(!await verifyPassword(password,user.password_hash))return json({error:"Аккаунт уже создан. Войди со своим паролем."},409);
  await env.DB.prepare("UPDATE users SET balance=CASE WHEN balance=0 THEN 1000 ELSE balance END,welcome_credit_granted=1 WHERE id=? AND welcome_credit_granted=0").bind(id).run();
  const referralCode=String(b.referral_code||"").trim().toUpperCase();if(referralCode&&/^[A-Z0-9]{6,12}$/.test(referralCode)){await env.DB.prepare("INSERT OR IGNORE INTO referral_links(inviter_id,invitee_id,code,created_at) SELECT user_id,?,?,? FROM referral_profiles WHERE code=? AND user_id<>?").bind(id,referralCode,now,referralCode,id).run();}
 }else if(!user.password_hash){
  const record=await makePasswordRecord(password);
  await env.DB.prepare("UPDATE users SET password_hash=?,auth_version=COALESCE(auth_version,1),updated_at=? WHERE id=? AND password_hash IS NULL").bind(record,now,id).run();
  user=await env.DB.prepare("SELECT id,password_hash FROM users WHERE id=?").bind(id).first();
  if(!user?.password_hash||!await verifyPassword(password,user.password_hash))return json({error:"Не удалось установить пароль аккаунта. Возможно, пароль уже задан — войди с ним."},409);
 }else{
  if(!await verifyPassword(password,user.password_hash))return json({error:"Неверный пароль"},401);
 }
 const fresh=await env.DB.prepare("SELECT id,username,first_name,balance,server_number,nickname FROM users WHERE id=?").bind(id).first();
 return json({user:fresh,token:await token({sub:id,role:"player",ver:Number((await env.DB.prepare("SELECT auth_version FROM users WHERE id=?").bind(id).first())?.auth_version||1)},env)});
}const s=await session(req,env),admin=s.role==="admin",id=String(s.sub);
if(u.pathname==="/api/referrals"&&req.method==="GET"){
 if(admin)return json({error:"Доступ запрещён"},403);
 let profile=await env.DB.prepare("SELECT code FROM referral_profiles WHERE user_id=?").bind(id).first();
 if(!profile){let code="";for(let n=0;n<5&&!profile;n++){code=Array.from(crypto.getRandomValues(new Uint8Array(8)),x=>"ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[x%32]).join("");await env.DB.prepare("INSERT OR IGNORE INTO referral_profiles(user_id,code,created_at) VALUES(?,?,?)").bind(id,code,new Date().toISOString()).run();profile=await env.DB.prepare("SELECT code FROM referral_profiles WHERE user_id=?").bind(id).first();}}
 const row=await env.DB.prepare("SELECT COUNT(*) AS total,SUM(CASE WHEN julianday('now')-julianday(u.created_at)>=1 AND COALESCE((SELECT SUM(-t.amount) FROM transactions t WHERE t.user_id=u.id AND t.type='game' AND t.amount<0),0)>=10000 THEN 1 ELSE 0 END) AS qualified FROM referral_links rl JOIN users u ON u.id=rl.invitee_id WHERE rl.inviter_id=?").bind(id).first();
 const claimed=await env.DB.prepare("SELECT milestone,reward FROM referral_claims WHERE user_id=? ORDER BY reward DESC").bind(id).all();
 return json({code:profile?.code||"",total:Number(row?.total||0),qualified:Number(row?.qualified||0),claimed:claimed.results||[],tiers:[{count:1,reward:5000},{count:3,reward:10000},{count:5,reward:15000},{count:10,reward:25000},{count:20,reward:50000},{count:40,reward:100000}]});
}
if(u.pathname==="/api/referrals/claim"&&req.method==="POST"){
 if(admin)return json({error:"Доступ запрещён"},403);
 const b=await req.json(),milestone=Number(b.milestone),tiers={1:5000,3:10000,5:15000,10:25000,20:50000,40:100000},reward=tiers[milestone];
 if(!reward)return json({error:"Неизвестная награда"},400);
 const row=await env.DB.prepare("SELECT COUNT(*) AS qualified FROM referral_links rl JOIN users u ON u.id=rl.invitee_id WHERE rl.inviter_id=? AND julianday('now')-julianday(u.created_at)>=1 AND COALESCE((SELECT SUM(-t.amount) FROM transactions t WHERE t.user_id=u.id AND t.type='game' AND t.amount<0),0)>=10000").bind(id).first();
 if(Number(row?.qualified||0)<milestone)return json({error:"Пока недостаточно активных приглашений"},400);
 const prior=await env.DB.prepare("SELECT MAX(reward) AS reward FROM referral_claims WHERE user_id=?").bind(id).first();
 const priorReward=Number(prior?.reward||0),delta=reward-priorReward;if(delta<=0)return json({error:"Эта награда уже получена"},409);
 const claimId=crypto.randomUUID(),now=new Date().toISOString(),description="Партнёрская программа · уровень "+milestone+" приглашений";
 await env.DB.batch([
  env.DB.prepare("INSERT OR IGNORE INTO referral_claims(user_id,milestone,reward,claim_id,claimed_at) SELECT ?,?,?,?,? WHERE ?=(SELECT COALESCE(MAX(reward),0) FROM referral_claims WHERE user_id=?)").bind(id,milestone,reward,claimId,now,priorReward,id),
  env.DB.prepare("INSERT OR IGNORE INTO transactions(id,user_id,type,amount,description,created_at) SELECT ?,?,'admin',?,?,? WHERE EXISTS(SELECT 1 FROM referral_claims WHERE user_id=? AND milestone=? AND claim_id=?)").bind("referral:"+claimId,id,delta,description,now,id,milestone,claimId),
  env.DB.prepare("UPDATE users SET balance=balance+?,updated_at=? WHERE id=? AND EXISTS(SELECT 1 FROM transactions WHERE id=?)").bind(delta,now,id,"referral:"+claimId)
 ]);
 const credit=await env.DB.prepare("SELECT amount FROM transactions WHERE id=? AND user_id=?").bind("referral:"+claimId,id).first();
 if(!credit)return json({error:"Награда уже изменилась. Обнови статистику и попробуй ещё раз."},409);
 const bal=await env.DB.prepare("SELECT balance FROM users WHERE id=?").bind(id).first();
 return json({ok:true,credited:Number(credit.amount||0),balance:Number(bal?.balance||0)});
}
if(u.pathname==="/api/bonus/daily"&&req.method==="GET"){if(admin)return json({claimed:false});const day=new Date().toISOString().slice(0,10),row=await env.DB.prepare("SELECT reward FROM daily_bonus_claims WHERE user_id=? AND day=?").bind(id,day).first();return json({claimed:!!row,reward:Number(row?.reward||0),day});}
 if(u.pathname==="/api/bonus/daily"&&req.method==="POST"){if(admin)return json({error:"Доступ запрещён"},403);const day=new Date().toISOString().slice(0,10),roll=secureRandomInt(1000000),reward=roll<450000?1:roll<750000?10:roll<900000?50:roll<970000?100:roll<990000?500:roll<998000?1000:roll<999500?5000:roll<999900?10000:roll<999990?50000:1000000,now=new Date().toISOString(),claimId="daily-bonus:"+id+":"+day;await env.DB.prepare("INSERT OR IGNORE INTO daily_bonus_claims(user_id,day,reward,claimed_at) VALUES(?,?,?,?)").bind(id,day,reward,now).run();const row=await env.DB.prepare("SELECT reward FROM daily_bonus_claims WHERE user_id=? AND day=?").bind(id,day).first();if(!row)return json({error:"Не удалось получить бонус"},500);const credit=await env.DB.prepare("INSERT OR IGNORE INTO transactions(id,user_id,type,amount,description,created_at) VALUES(?,?,'admin',?,'Ежедневная рулетка',?)").bind(claimId,id,Number(row.reward),now).run();if(Number(credit.meta?.changes||0)>0)await env.DB.prepare("UPDATE users SET balance=balance+?,updated_at=? WHERE id=?").bind(Number(row.reward),now,id).run();return json({ok:true,reward:Number(row.reward)});}
if(u.pathname==="/api/promo/claim"&&req.method==="POST"){if(admin)return json({error:"Доступ запрещён"},403);const b=await req.json(),code=String(b.code||"").trim().toUpperCase();if(!/^[A-Z0-9_-]{3,24}$/.test(code))return json({error:"Промокод указан неверно"},400);const promo=await env.DB.prepare("SELECT reward FROM promo_codes WHERE code=? AND active=1").bind(code).first();if(!promo)return json({error:"Промокод не найден или отключён"},404);const now=new Date().toISOString(),reward=Number(promo.reward)||0,claimId="promo:"+id+":"+code;const result=await env.DB.prepare("INSERT OR IGNORE INTO promo_claims(user_id,code,claimed_at) VALUES(?,?,?)").bind(id,code,now).run();if(!result.meta?.changes)return json({error:"Ты уже использовал этот промокод"},409);await env.DB.batch([env.DB.prepare("INSERT OR IGNORE INTO transactions(id,user_id,type,amount,description,created_at) VALUES(?,?,'admin',?,?,?)").bind(claimId,id,reward,"Промокод "+code,now),env.DB.prepare("UPDATE users SET balance=balance+?,updated_at=? WHERE id=? AND EXISTS(SELECT 1 FROM transactions WHERE id=?)").bind(reward,now,id,claimId)]);return json({ok:true,reward});}
if(u.pathname==="/api/presence"&&req.method==="POST"){const now=Date.now();await env.DB.prepare("INSERT INTO casino_presence(user_id,seen_at) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET seen_at=excluded.seen_at").bind(id,now).run();await env.DB.prepare("DELETE FROM casino_presence WHERE seen_at<?").bind(now-300000).run();return json({ok:true});}
if(u.pathname.startsWith("/api/game/double/")||u.pathname==="/api/game/play")return json({error:"Старая версия игрового движка отключена. Обнови страницу казино."},410);if(!admin){const gate=await env.DB.prepare("SELECT is_banned,password_hash,auth_version,google_sub FROM users WHERE id=?").bind(id).first();if(gate?.is_banned)return json({error:"Аккаунт заблокирован администратором"},403);if(!gate?.password_hash&&!gate?.google_sub)return json({error:"Для аккаунта нужно завершить активацию входа."},401);if(Number(s.ver||0)!==Number(gate.auth_version||1))return json({error:"Сессия устарела. Войди снова."},401)}
if(u.pathname==="/api/crash/state"&&req.method==="GET"){return json(await crashStateResponse(env,id));}
if(u.pathname==="/api/crash/bet"&&req.method==="POST"){
 const b=await req.json(),stake=Number(b.stake),rawAuto=b.autoCashout;
 if(!Number.isSafeInteger(stake)||stake<20||stake>1000000)return json({error:"Ставка должна быть целым числом от 20 до 1 000 000 кредитов"},400);
 const auto=rawAuto===null||rawAuto===undefined||rawAuto===""?null:Number(rawAuto);
 if(auto!==null&&(!Number.isFinite(auto)||auto<1.10||auto>309))return json({error:"Автозабор должен быть от ×1.10 до ×309"},400);
 const round=await currentCrashRound(env);if(round.phase!=="betting")return json({error:"Приём ставок закрыт. Поставь на следующий раунд."},409);
 const user=await env.DB.prepare("SELECT balance,balance_locked,nickname,server_number,username FROM users WHERE id=?").bind(id).first();
 if(!user)return json({error:"Аккаунт не найден"},404);if(user.balance_locked)return json({error:"Баланс временно заблокирован"},403);if(user.balance<stake)return json({error:"Недостаточно кредитов"},400);
 const bid=crypto.randomUUID(),now=Date.now(),iso=new Date(now).toISOString();
 await env.DB.batch([
  env.DB.prepare("INSERT INTO crash_bets(id,round_id,user_id,nickname,server_number,stake,auto_cashout,status,created_at) SELECT ?,?,?,?,?,?,?,'active',? FROM crash_state WHERE id=1 AND round_id=? AND phase='betting' AND EXISTS(SELECT 1 FROM users WHERE id=? AND balance>=? AND balance_locked=0) ON CONFLICT(round_id,user_id) DO NOTHING").bind(bid,round.round_id,id,user.nickname||user.username||"Игрок",user.server_number,stake,auto,now,round.round_id,id,stake),
  env.DB.prepare("UPDATE users SET balance=balance-?,updated_at=? WHERE id=? AND balance>=? AND balance_locked=0 AND EXISTS(SELECT 1 FROM crash_bets WHERE id=? AND user_id=? AND status='active')").bind(stake,iso,id,stake,bid,id),
  env.DB.prepare("INSERT OR IGNORE INTO transactions(id,user_id,type,amount,description,created_at) SELECT ?,?,'game',?,?,? FROM crash_bets WHERE id=? AND user_id=?").bind("crash-stake:"+bid,id,-stake,"CRASH · ставка раунда "+round.round_id,iso,bid,id)
 ]);
 const own=await env.DB.prepare("SELECT id FROM crash_bets WHERE round_id=? AND user_id=?").bind(round.round_id,id).first();
 if(!own)return json({error:"Не удалось принять ставку. Возможно, окно ставок уже закрылось или ставка в этом раунде уже сделана."},409);
 return json(await crashStateResponse(env,id));
}
if(u.pathname==="/api/crash/cashout"&&req.method==="POST"){
 const b=await req.json(),bid=String(b.betId||""),bet=await env.DB.prepare("SELECT * FROM crash_bets WHERE id=? AND user_id=?").bind(bid,id).first();
 if(!bet)return json({error:"Ставка не найдена"},404);if(bet.status==="cashed")return json(await crashStateResponse(env,id));
 const round=await currentCrashRound(env),now=Date.now();
 if(round.round_id!==bet.round_id||round.phase!=="running"||now>=Number(round.crash_at_ms)||bet.status!=="active")return json({error:"Раунд уже завершён — ставка проиграла."},409);
 const mult=Math.max(1,Math.floor(Math.min(309,Math.exp(Math.max(0,now-Number(round.flight_started_at))/16000))*100)/100);if(mult<1.10)return json({error:"Забрать можно начиная с ×1.10"},409);const payout=Math.floor(Number(bet.stake)*mult),iso=new Date(now).toISOString();
 await env.DB.batch([
  env.DB.prepare("UPDATE crash_bets SET status='paying',cashout_multiplier=?,payout=?,settled_at=? WHERE id=? AND user_id=? AND status='active'").bind(mult,payout,now,bid,id),
  env.DB.prepare("UPDATE users SET balance=balance+(SELECT payout FROM crash_bets WHERE id=? AND status='paying'),updated_at=? WHERE id=? AND EXISTS(SELECT 1 FROM crash_bets WHERE id=? AND status='paying')").bind(bid,iso,id,bid),
  env.DB.prepare("INSERT OR IGNORE INTO transactions(id,user_id,type,amount,description,created_at) SELECT ?,?,'game',?,?,? FROM crash_bets WHERE id=? AND status='paying'").bind("crash-payout:"+bid,id,payout,"CRASH · забрано ×"+mult.toFixed(2),iso,bid),
  env.DB.prepare("UPDATE crash_bets SET status='cashed' WHERE id=? AND status='paying'").bind(bid)
 ]);
 return json(await crashStateResponse(env,id));
}
if(u.pathname==="/api/profile/nickname"&&req.method==="POST"){if(admin)return json({error:"Нельзя менять ник администратора"},403);const b=await req.json(),nickname=String(b.nickname||"").trim().replace(/\s+/g," ");if(nickname.length<2||nickname.length>20||!/[\p{L}\p{N}]/u.test(nickname)||!/^[\p{L}\p{N}_ ]+$/u.test(nickname))return json({error:"Ник: 2–20 символов, только буквы, цифры, пробел и _"},400);const duplicate=await env.DB.prepare("SELECT id FROM users WHERE lower(trim(nickname))=lower(?) AND id<>? LIMIT 1").bind(nickname,id).first();if(duplicate)return json({error:"Этот ник уже занят. Выбери другой."},409);await env.DB.prepare("UPDATE users SET nickname=?,updated_at=? WHERE id=?").bind(nickname,new Date().toISOString(),id).run();return json({ok:true,nickname});}
if(u.pathname==="/api/me"&&req.method==="GET"){if(admin){const user=await env.DB.prepare("SELECT id,username,first_name,balance,server_number,nickname,is_banned,balance_locked FROM users WHERE id=?").bind("admin").first();return json({user:{...user,is_admin:true}});}const user=await env.DB.prepare("SELECT id,username,first_name,balance,server_number,nickname,is_banned,balance_locked FROM users WHERE id=?").bind(id).first();if(!user)return json({error:"Аккаунт не найден"},404);if(user.is_banned)return json({error:"Аккаунт заблокирован администратором"},403);return json({user:{...user,is_admin:false}})}

if(u.pathname==="/api/game/double/active"&&req.method==="GET"){
 await env.DB.prepare("CREATE TABLE IF NOT EXISTS double_sessions(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,stake INTEGER NOT NULL,current_payout INTEGER NOT NULL,step INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL,created_at TEXT NOT NULL)").run();
 const row=await env.DB.prepare("SELECT * FROM double_sessions WHERE user_id=? AND status='active' ORDER BY created_at DESC LIMIT 1").bind(id).first();
 return json({session:row||null});
}
if(u.pathname==="/api/game/double/start"&&req.method==="POST"){
 const b=await req.json(),stake=Number(b.stake),sid=String(b.sessionId||"");
 if(!Number.isSafeInteger(stake)||stake<20||stake>1000000)return json({error:"Ставка должна быть от 20 до 1 000 000 DROP"},400);
 if(!/^[a-f0-9-]{36}$/i.test(sid))return json({error:"Некорректный номер игры"},400);
 await env.DB.prepare("CREATE TABLE IF NOT EXISTS double_sessions(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,stake INTEGER NOT NULL,current_payout INTEGER NOT NULL,step INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL,created_at TEXT NOT NULL)").run();
 const prior=await env.DB.prepare("SELECT * FROM double_sessions WHERE id=?").bind(sid).first();
 if(prior){if(prior.user_id!==id)return json({error:"Игра уже существует"},409);return json({session:prior,replayed:true,balance:(await env.DB.prepare("SELECT balance FROM users WHERE id=?").bind(id).first())?.balance??0})}
 const active=await env.DB.prepare("SELECT id FROM double_sessions WHERE user_id=? AND status='active' LIMIT 1").bind(id).first();if(active)return json({error:"У тебя уже есть активный раунд. Открой DOUBLE UP, чтобы продолжить или забрать выигрыш."},409);
 const user=await env.DB.prepare("SELECT balance,balance_locked FROM users WHERE id=?").bind(id).first();
 if(!user)return json({error:"Аккаунт не найден"},404);
 if(user.balance_locked)return json({error:"Баланс временно заблокирован"},403);
 if(user.balance<stake)return json({error:"Недостаточно DROP"},400);
 const now=new Date().toISOString();
 await env.DB.batch([
  env.DB.prepare("INSERT INTO double_sessions(id,user_id,stake,current_payout,step,status,created_at) SELECT ?,?,?,?,0,'active',? FROM users WHERE id=? AND balance>=? AND balance_locked=0 AND NOT EXISTS(SELECT 1 FROM double_sessions WHERE user_id=? AND status='active') ON CONFLICT(id) DO NOTHING").bind(sid,id,stake,stake,now,id,stake),
  env.DB.prepare("UPDATE users SET balance=balance-?,updated_at=? WHERE id=? AND balance>=? AND balance_locked=0 AND EXISTS(SELECT 1 FROM double_sessions WHERE id=? AND user_id=? AND status='active')").bind(stake,now,id,stake,sid,id),
  env.DB.prepare("INSERT OR IGNORE INTO transactions(id,user_id,type,amount,description,created_at) SELECT ?,?,'game',?,?,? FROM double_sessions WHERE id=? AND user_id=?").bind("double-start:"+sid,id,-stake,"DOUBLE UP · ставка "+stake+" DROP",now,sid,id)
 ]);
 const sessionRow=await env.DB.prepare("SELECT * FROM double_sessions WHERE id=? AND user_id=?").bind(sid,id).first();
 const current=await env.DB.prepare("SELECT balance FROM users WHERE id=?").bind(id).first();
 if(!sessionRow)return json({error:"Не удалось начать раунд"},409);
 return json({session:sessionRow,balance:current?.balance??0});
}
if(u.pathname==="/api/game/double/step"&&req.method==="POST"){
 const b=await req.json(),sid=String(b.sessionId||"");
 const row=await env.DB.prepare("SELECT * FROM double_sessions WHERE id=? AND user_id=?").bind(sid,id).first();
 if(!row)return json({error:"Раунд не найден"},404);
 if(row.status!=="active")return json({session:row,continued:false});
 if(row.step>=20)return json({error:"Достигнут предел раунда. Забери выигрыш."},409);
 const expectedStep=Number(row.step)||0;
 const won=crypto.getRandomValues(new Uint32Array(1))[0]<2061584302;
 await env.DB.prepare("UPDATE double_sessions SET current_payout=CASE WHEN ?=1 THEN current_payout*2 ELSE 0 END,step=step+1,status=CASE WHEN ?=1 THEN 'active' ELSE 'lost' END WHERE id=? AND user_id=? AND status='active' AND step=?").bind(won?1:0,won?1:0,sid,id,expectedStep).run();
 const updated=await env.DB.prepare("SELECT * FROM double_sessions WHERE id=? AND user_id=?").bind(sid,id).first();
 const applied=Number(updated?.step)===expectedStep+1;
 return json({session:updated,continued:updated?.status==="active",won:applied?!!won:updated?.status==="active",replayed:!applied,probability:48});
}
if(u.pathname==="/api/game/double/cashout"&&req.method==="POST"){
 const b=await req.json(),sid=String(b.sessionId||"");
 const row=await env.DB.prepare("SELECT * FROM double_sessions WHERE id=? AND user_id=?").bind(sid,id).first();
 if(!row)return json({error:"Раунд не найден"},404);
 if(row.status!=="active")return json({error:"Забрать можно только активный выигрыш"},409);
 const now=new Date().toISOString();
 await env.DB.batch([
  env.DB.prepare("UPDATE double_sessions SET status='paying' WHERE id=? AND user_id=? AND status='active'").bind(sid,id),
  env.DB.prepare("UPDATE users SET balance=balance+(SELECT current_payout FROM double_sessions WHERE id=? AND user_id=? AND status='paying'),updated_at=? WHERE id=? AND EXISTS(SELECT 1 FROM double_sessions WHERE id=? AND user_id=? AND status='paying')").bind(sid,id,now,id,sid,id),
  env.DB.prepare("UPDATE double_sessions SET status='cashed' WHERE id=? AND user_id=? AND status='paying'").bind(sid,id),
  env.DB.prepare("INSERT OR IGNORE INTO transactions(id,user_id,type,amount,description,created_at) SELECT ?,?,'game',current_payout,? ,? FROM double_sessions WHERE id=? AND user_id=? AND status='cashed'").bind("double-cashout:"+sid,id,"DOUBLE UP · забрано "+row.current_payout+" DROP · ×"+(row.current_payout/row.stake),now,sid,id)
 ]);
 const updated=await env.DB.prepare("SELECT * FROM double_sessions WHERE id=? AND user_id=?").bind(sid,id).first();
 const current=await env.DB.prepare("SELECT balance FROM users WHERE id=?").bind(id).first();
 return json({session:updated,balance:current?.balance??0,payout:row.current_payout});
}

if(u.pathname==="/api/casino/active"&&req.method==="GET"){
 // Reconcile the shared CRASH round before checking whether the player has an unfinished casino session.
 await currentCrashRound(env);
 await closeLegacyCrashRounds(env,id);
 await env.DB.prepare("CREATE TABLE IF NOT EXISTS casino_rounds(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,game TEXT NOT NULL,stake INTEGER NOT NULL,current_payout INTEGER NOT NULL,step INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL,created_at TEXT NOT NULL,mine_layout TEXT,picked_cells TEXT NOT NULL DEFAULT '[]')").run();
 const row=await env.DB.prepare("SELECT id,user_id,game,stake,current_payout,step,status,created_at,picked_cells FROM casino_rounds WHERE user_id=? AND status='active' ORDER BY created_at DESC LIMIT 1").bind(id).first();
 return json({session:row||null});
}
if(u.pathname==="/api/casino/start"&&req.method==="POST"){
 // Finalize a CRASH round that may have ended while its game screen was closed.
 await currentCrashRound(env);
 await closeLegacyCrashRounds(env,id);
 const b=await req.json(),game=String(b.game||""),stake=Number(b.stake),sid=String(b.sessionId||""),mineCount=Number(b.mineCount||3),plinkoBalls=game==="plinko"?Number(b.plinkoBalls||1):1,plinkoRisk=String(b.plinkoRisk||"medium");
 const names={crash:"CRASH",mines:"MINES",higher:"COIN FLIP",plinko:"PLINKO",double:"DOUBLE UP",keno:"KENO",nuts:"NUTS"};
 if(!names[game])return json({error:"Неизвестная игра"},400);
 if(!Number.isSafeInteger(stake)||stake<20||stake>1000000)return json({error:"Ставка должна быть целым числом от 20 до 1 000 000 кредитов"},400);
 if(!/^[a-f0-9-]{36}$/i.test(sid))return json({error:"Некорректный номер раунда"},400);
 if(game==="mines"&&(!Number.isInteger(mineCount)||mineCount<3||mineCount>24))return json({error:"Выбери от 3 до 24 мин"},400);
 if(game==="plinko"&&(!Number.isInteger(plinkoBalls)||plinkoBalls<1||plinkoBalls>10||!["low","medium","high"].includes(plinkoRisk)))return json({error:"Выбери от 1 до 10 шаров и допустимый риск"},400);
 const kenoPicks=Array.isArray(b.kenoPicks)?b.kenoPicks.map(Number):[];if(game==="keno"&&(kenoPicks.length<2||kenoPicks.length>8||new Set(kenoPicks).size!==kenoPicks.length||kenoPicks.some(n=>!Number.isInteger(n)||n<0||n>39)))return json({error:"Для KENO выбери от 2 до 8 разных чисел"},400);
 await env.DB.prepare("CREATE TABLE IF NOT EXISTS casino_rounds(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,game TEXT NOT NULL,stake INTEGER NOT NULL,current_payout INTEGER NOT NULL,step INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL,created_at TEXT NOT NULL,mine_layout TEXT,picked_cells TEXT NOT NULL DEFAULT '[]')").run();
 const prior=await env.DB.prepare("SELECT * FROM casino_rounds WHERE id=?").bind(sid).first();
 if(prior){if(prior.user_id!==id)return json({error:"Номер раунда уже использован"},409);const bal=await env.DB.prepare("SELECT balance FROM users WHERE id=?").bind(id).first();return json({session:{...prior,mine_layout:undefined},balance:bal?.balance??0,replayed:true})}
 const active=await env.DB.prepare("SELECT game,stake,step,current_payout FROM casino_rounds WHERE user_id=? AND status='active' ORDER BY created_at DESC LIMIT 1").bind(id).first();
 if(active)return json({error:"У тебя уже есть незавершённый раунд: "+String(active.game||"").toUpperCase()+". Ставка: "+Number(active.stake||0)+", шагов: "+Number(active.step||0)+". Вернись в эту игру и заверши раунд."},409);
 const user=await env.DB.prepare("SELECT balance,balance_locked FROM users WHERE id=?").bind(id).first();
 if(!user)return json({error:"Аккаунт не найден"},404);
 if(user.balance_locked)return json({error:"Баланс временно заблокирован"},403);
 if(Number(user.balance)<stake)return json({error:"Недостаточно кредитов. Баланс: "+Number(user.balance||0)+", ставка: "+stake+"."},400);
 const now=new Date().toISOString();
 let layout=null;
 if(game==="mines"){
  const cells=Array.from({length:25},(_,i)=>i);
  for(let i=cells.length-1;i>0;i--){const a=secureRandomInt(i+1);[cells[i],cells[a]]=[cells[a],cells[i]]}
  layout=JSON.stringify(cells.slice(0,mineCount).sort((a,b)=>a-b));
 }else if(game==="keno"){const cells=Array.from({length:40},(_,i)=>i);for(let i=cells.length-1;i>0;i--){const a=secureRandomInt(i+1);[cells[i],cells[a]]=[cells[a],cells[i]]}layout=JSON.stringify(cells.slice(0,10).sort((a,b)=>a-b));
 }else if(game==="nuts"){layout=JSON.stringify(Array.from({length:7},()=>secureRandomInt(5)));}
 await env.DB.batch([
  env.DB.prepare("INSERT INTO casino_rounds(id,user_id,game,stake,current_payout,step,status,created_at,mine_layout,picked_cells) SELECT ?,?,?,?,?,0,'active',?,?,? FROM users WHERE id=? AND balance>=? AND balance_locked=0 AND NOT EXISTS(SELECT 1 FROM casino_rounds WHERE user_id=? AND status='active') ON CONFLICT(id) DO NOTHING").bind(sid,id,game,stake,stake,now,layout,game==="plinko"?JSON.stringify({balls:plinkoBalls,perBallStake:stake/plinkoBalls,risk:plinkoRisk,results:[]}):game==="keno"?JSON.stringify(kenoPicks):"[]",id,stake,id),
  env.DB.prepare("UPDATE users SET balance=balance-?,updated_at=? WHERE id=? AND balance>=? AND balance_locked=0 AND EXISTS(SELECT 1 FROM casino_rounds WHERE id=? AND user_id=? AND status='active') AND NOT EXISTS(SELECT 1 FROM transactions WHERE id=?)").bind(stake,now,id,stake,sid,id,"casino-start:"+sid),
  env.DB.prepare("INSERT OR IGNORE INTO transactions(id,user_id,type,amount,description,created_at) SELECT ?,?,'game',?,?,? FROM casino_rounds WHERE id=? AND user_id=?").bind("casino-start:"+sid,id,-stake,names[game]+" · ставка "+stake+" кредитов",now,sid,id)
 ]);
 const row=await env.DB.prepare("SELECT id,user_id,game,stake,current_payout,step,status,created_at,picked_cells FROM casino_rounds WHERE id=? AND user_id=?").bind(sid,id).first();
 const bal=await env.DB.prepare("SELECT balance FROM users WHERE id=?").bind(id).first();
 if(!row)return json({error:"У тебя уже есть активный раунд или недостаточно средств"},409);
 return json({session:row,balance:bal?.balance??0});
}
if(u.pathname==="/api/casino/step"&&req.method==="POST"){
 const b=await req.json(),sid=String(b.sessionId||""),cell=Number(b.cell);
 const row=await env.DB.prepare("SELECT * FROM casino_rounds WHERE id=? AND user_id=?").bind(sid,id).first();
 if(!row)return json({error:"Раунд не найден"},404);
 if(row.status!=="active")return json({session:{...row,mine_layout:undefined},continued:false,won:false});
 if(row.step>=(row.game==="nuts"?7:20))return json({error:"Достигнут лимит раунда. Забери выплату."},409);
 let picked=JSON.parse(row.picked_cells||"[]"),won=false,nextPicked=picked,mines=[],nextPayout=0;
 if(row.game==="mines"){
  if(!Number.isInteger(cell)||cell<0||cell>24)return json({error:"Выбери ячейку на поле"},400);
  if(picked.includes(cell))return json({error:"Эта ячейка уже открыта"},409);
  nextPicked=[...picked,cell];mines=JSON.parse(row.mine_layout||"[]");won=!mines.includes(cell);
 }else if(row.game==="nuts"){if(!Number.isInteger(cell)||cell<0||cell>4)return json({error:"Выбери одну из пяти клеток"},400);mines=JSON.parse(row.mine_layout||"[]");won=cell===mines[Number(row.step)||0];nextPicked=[...picked,cell];
 }else if(row.game==="keno"){if(Number(row.step)!==0)return json({error:"Розыгрыш KENO уже проведён"},409);const picks=Array.isArray(picked)?picked:[];mines=JSON.parse(row.mine_layout||"[]");const hits=picks.filter(n=>mines.includes(n)).length;const multipliers=[0,0,0.5,1.5,4,10,25,100,500];const choose=(n,k)=>{if(k<0||k>n)return 0;let v=1;for(let j=1;j<=k;j++)v=v*(n-j+1)/j;return v};let expected=0;for(let h=0;h<=picks.length;h++)expected+=choose(10,h)*choose(30,picks.length-h)/choose(40,picks.length)*(multipliers[h]||0);const factor=(multipliers[hits]||0)*0.95/expected;won=factor>0;nextPayout=Math.floor(Number(row.stake)*factor);nextPicked={picks,hits,draw:mines};
 }else{
  const rng=crypto.getRandomValues(new Uint32Array(1))[0];
  won=row.game==="higher"?rng<2147483648:row.game==="plinko"?rng<2576980378:rng<2791728742;
 }
 if(won){
  if(row.game==="keno"){/* payout calculated from hit count above */}
  else if(row.game==="mines"){
   let safeProbability=1;
   for(let i=0;i<nextPicked.length;i++)safeProbability*=((25-mines.length-i)/(25-i));
   nextPayout=Math.floor(Number(row.stake)*0.95/safeProbability);
  }else nextPayout=Math.floor(Number(row.current_payout)*(row.game==="higher"?1.90:row.game==="plinko"?1.58:row.game==="nuts"?4.75:1.45));
 }
 const expected=Number(row.step)||0;
 const result=await env.DB.prepare("UPDATE casino_rounds SET current_payout=?,step=step+1,status=CASE WHEN ?=1 THEN 'active' ELSE 'lost' END,picked_cells=? WHERE id=? AND user_id=? AND status='active' AND step=?").bind(nextPayout,won?1:0,JSON.stringify(nextPicked),sid,id,expected).run();
 const applied=Number(result.meta?.changes||0)>0;
 const updated=await env.DB.prepare("SELECT id,user_id,game,stake,current_payout,step,status,created_at,picked_cells FROM casino_rounds WHERE id=? AND user_id=?").bind(sid,id).first();
 const mineChance=row.game==="mines"?(25-mines.length-picked.length)/(25-picked.length)*100:null;
 return json({session:updated,continued:updated?.status==="active",won:applied?won:updated?.status==="active",replayed:!applied,cell:row.game==="mines"?cell:undefined,probability:row.game==="mines"?mineChance:row.game==="higher"?50:row.game==="plinko"?60:65});
}
if(u.pathname==="/api/casino/plinko/drop"&&req.method==="POST"){
 const b=await req.json(),sid=String(b.sessionId||"");
 const row=await env.DB.prepare("SELECT * FROM casino_rounds WHERE id=? AND user_id=?").bind(sid,id).first();
 if(!row||row.game!=="plinko")return json({error:"Раунд PLINKO не найден"},404);
 if(row.status!=="active")return json({session:{...row,mine_layout:undefined},won:false,replayed:true});
 if(Number(row.step)>0)return json({error:"Шары этого раунда уже брошены. Забери выплату или начни новый раунд."},409);
 let cfg={};try{cfg=JSON.parse(row.picked_cells||"{}")}catch{}
 const count=Math.max(1,Math.min(10,Number(cfg.balls)||1)),baseStake=Math.floor(Number(row.stake)/count),remainder=Number(row.stake)%count,risk=["low","medium","high"].includes(cfg.risk)?cfg.risk:"medium";
 const tables={
  low:[5.6,2.1,1.1,1,0.5,1,1.1,2.1,5.6],
  medium:[12.6,2.7,1.2,0.7,0.4,0.7,1.2,2.7,12.6],
  high:[27.6,3.8,1.4,0.3,0.2,0.3,1.4,3.8,27.6]
 };
 const table=tables[risk],results=[];let payout=0;
 for(let n=0;n<count;n++){
  const bytes=crypto.getRandomValues(new Uint8Array(8));let slot=0;
  for(const byte of bytes)slot+=byte&1;
  const unit=baseStake+(n<remainder?1:0),multiplier=table[slot],riskRtp=risk==="low"?0.98984375:0.9453125,amount=Math.floor(unit*multiplier*0.95/riskRtp);
  payout+=amount;results.push({slot,multiplier,stake:unit,amount});
 }
 const now=new Date().toISOString(),status=payout>0?"active":"lost";
 const update=await env.DB.prepare("UPDATE casino_rounds SET current_payout=?,step=1,status=?,picked_cells=? WHERE id=? AND user_id=? AND status='active' AND step=0").bind(payout,status,JSON.stringify({...cfg,results}),sid,id).run();
 if(Number(update.meta?.changes||0)===0){
  const latest=await env.DB.prepare("SELECT id,user_id,game,stake,current_payout,step,status,created_at,picked_cells FROM casino_rounds WHERE id=? AND user_id=?").bind(sid,id).first();
  return json({session:latest,won:latest?.status==="active",replayed:true,results:JSON.parse(latest?.picked_cells||"{}").results||[]});
 }
 const updated=await env.DB.prepare("SELECT id,user_id,game,stake,current_payout,step,status,created_at,picked_cells FROM casino_rounds WHERE id=? AND user_id=?").bind(sid,id).first();
 return json({session:updated,won:payout>0,results});
}
if(u.pathname==="/api/casino/cashout"&&req.method==="POST"){
 const b=await req.json(),sid=String(b.sessionId||"");
 const row=await env.DB.prepare("SELECT * FROM casino_rounds WHERE id=? AND user_id=?").bind(sid,id).first();
 if(!row)return json({error:"Раунд не найден"},404);
 if(row.status==="cashed"){const bal=await env.DB.prepare("SELECT balance FROM users WHERE id=?").bind(id).first();return json({session:{...row,mine_layout:undefined},balance:bal?.balance??0,payout:row.current_payout,replayed:true})}
 if(row.status!=="active"||row.step<1)return json({error:"Сначала выиграй хотя бы один шаг"},409);
 const now=new Date().toISOString();
 await env.DB.batch([
  env.DB.prepare("UPDATE casino_rounds SET status='paying' WHERE id=? AND user_id=? AND status='active' AND step>0").bind(sid,id),
  env.DB.prepare("UPDATE users SET balance=balance+(SELECT current_payout FROM casino_rounds WHERE id=? AND user_id=? AND status='paying'),updated_at=? WHERE id=? AND EXISTS(SELECT 1 FROM casino_rounds WHERE id=? AND user_id=? AND status='paying')").bind(sid,id,now,id,sid,id),
  env.DB.prepare("UPDATE casino_rounds SET status='cashed' WHERE id=? AND user_id=? AND status='paying'").bind(sid,id),
  env.DB.prepare("INSERT OR IGNORE INTO transactions(id,user_id,type,amount,description,created_at) SELECT ?,?,'game',current_payout,?,? FROM casino_rounds WHERE id=? AND user_id=? AND status='cashed'").bind("casino-cashout:"+sid,id,"Выигрыш в "+row.game+" · ×"+(row.current_payout/row.stake)+" · "+row.current_payout+" кредитов",now,sid,id)
 ]);
 const updated=await env.DB.prepare("SELECT id,user_id,game,stake,current_payout,step,status,created_at,picked_cells FROM casino_rounds WHERE id=? AND user_id=?").bind(sid,id).first();
 const bal=await env.DB.prepare("SELECT balance FROM users WHERE id=?").bind(id).first();
 if(updated?.status!=="cashed")return json({error:"Не удалось завершить выплату. Обнови баланс и проверь историю."},409);
 return json({session:updated,balance:bal?.balance??0,payout:row.current_payout});
}
if(u.pathname==="/api/game/play"&&req.method==="POST"){

const b=await req.json(),game=String(b.game||""),stake=Number(b.stake),roundId=String(b.roundId||"");
const gameNames={crash:"CRASH",mines:"MINES",higher:"ОРЁЛ ИЛИ РЕШКА",plinko:"PLINKO"};
if(!gameNames[game])return json({error:"Неизвестная игра"},400);
if(!Number.isSafeInteger(stake)||stake<20||stake>1000000||stake%4!==0)return json({error:"Ставка должна быть кратна 4 и находиться в диапазоне 20–1 000 000 DROP"},400);
if(!/^[a-f0-9-]{36}$/i.test(roundId))return json({error:"Некорректный номер раунда"},400);
await env.DB.prepare("CREATE TABLE IF NOT EXISTS game_rounds(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,game TEXT NOT NULL,stake INTEGER NOT NULL,won INTEGER NOT NULL,payout INTEGER NOT NULL,net INTEGER NOT NULL,created_at TEXT NOT NULL,settled INTEGER NOT NULL DEFAULT 0)").run();
try{await env.DB.prepare("ALTER TABLE game_rounds ADD COLUMN settled INTEGER NOT NULL DEFAULT 0").run()}catch{}
const prior=await env.DB.prepare("SELECT * FROM game_rounds WHERE id=?").bind(roundId).first();
if(prior){if(prior.user_id!==id)return json({error:"Номер раунда уже использован"},409);if(!prior.settled)return json({error:"Раунд обрабатывается. Повтори запрос через секунду."},409);const current=await env.DB.prepare("SELECT balance FROM users WHERE id=?").bind(id).first();return json({round:{id:prior.id,game:prior.game,stake:prior.stake,won:!!prior.won,payout:prior.payout,net:prior.net,multiplier:prior.won?4.75:0},balance:current?.balance??0,replayed:true})}
const rng=new Uint32Array(1);crypto.getRandomValues(rng);
const won=rng[0]<858993459,payout=won?Math.floor(stake*4.75):0,net=payout-stake,now=new Date().toISOString();
await env.DB.batch([
env.DB.prepare("INSERT INTO game_rounds(id,user_id,game,stake,won,payout,net,created_at,settled) SELECT ?,?,?,?,?,?,?,?,0 FROM users WHERE id=? AND balance>=? AND balance_locked=0 ON CONFLICT(id) DO NOTHING").bind(roundId,id,game,stake,won?1:0,payout,net,now,id,stake),
env.DB.prepare("UPDATE users SET balance=balance+?,updated_at=? WHERE id=? AND balance>=? AND balance_locked=0 AND EXISTS(SELECT 1 FROM game_rounds WHERE id=? AND user_id=? AND settled=0)").bind(net,now,id,stake,roundId,id),
env.DB.prepare("UPDATE game_rounds SET settled=1 WHERE id=? AND user_id=? AND settled=0").bind(roundId,id),
env.DB.prepare("INSERT OR IGNORE INTO transactions(id,user_id,type,amount,description,created_at) SELECT ?,?,?,?, ?,? FROM game_rounds WHERE id=? AND user_id=? AND settled=1").bind(roundId,id,"game",net,gameNames[game]+" · ставка "+stake+" DROP · "+(won?"выигрыш "+payout+" DROP":"проигрыш"),now,roundId,id)
]);
const result=await env.DB.prepare("SELECT * FROM game_rounds WHERE id=?").bind(roundId).first();
if(!result||result.user_id!==id||!result.settled){const check=await env.DB.prepare("SELECT balance,balance_locked FROM users WHERE id=?").bind(id).first();if(check?.balance_locked)return json({error:"Баланс временно заблокирован"},403);return json({error:"Недостаточно DROP"},400)}
const current=await env.DB.prepare("SELECT balance FROM users WHERE id=?").bind(id).first();
return json({round:{id:result.id,game:result.game,stake:result.stake,won:!!result.won,payout:result.payout,net:result.net,multiplier:result.won?4.75:0},balance:current?.balance??0,probability:20,rtp:95});
}
if(u.pathname==="/api/transactions"&&req.method==="GET"){const r=await env.DB.prepare("SELECT id,type,amount,description,created_at FROM transactions WHERE user_id=? ORDER BY created_at DESC LIMIT 100").bind(id).all();return json({transactions:r.results||[]})}
const playerPasswordRoute=u.pathname.match(/^\/api\/admin\/players\/([^/]+)\/password$/);
if(playerPasswordRoute&&req.method==="POST"){if(!admin)return json({error:"Доступ запрещён"},403);const target=decodeURIComponent(playerPasswordRoute[1]),b=await req.json(),password=String(b.password||"");if(password.length<8||password.length>128)return json({error:"Пароль должен содержать от 8 до 128 символов"},400);const user=await env.DB.prepare("SELECT id FROM users WHERE id=?").bind(target).first();if(!user)return json({error:"Игрок не найден"},404);const now=new Date().toISOString(),record=await makePasswordRecord(password);await env.DB.prepare("UPDATE users SET password_hash=?,auth_version=COALESCE(auth_version,1)+1,updated_at=? WHERE id=?").bind(record,now,target).run();await env.DB.prepare("DELETE FROM player_setup_codes WHERE user_id=?").bind(target).run();await env.DB.prepare("INSERT INTO admin_audit(admin_id,target_user_id,action,details,created_at) VALUES(?,?,?,?,?)").bind(id,target,"password_set_by_admin","Администратор установил или сменил пароль",now).run();return json({ok:true,message:"Пароль установлен. Старые сессии игрока завершены."})}
if(u.pathname==="/api/admin/players"&&req.method==="GET"){if(!admin)return json({error:"Доступ запрещён"},403);const q=String(u.searchParams.get("q")||"").trim(),like="%"+q+"%";const r=await env.DB.prepare("SELECT id,username,first_name,balance,server_number,nickname,is_banned,balance_locked,created_at,(password_hash IS NOT NULL AND password_hash!='') AS has_password FROM users WHERE (?='' OR id LIKE ? OR nickname LIKE ? OR username LIKE ? OR server_number LIKE ?) ORDER BY created_at DESC LIMIT 300").bind(q,like,like,like,like).all();return json({players:r.results||[]})}
const playerAction=u.pathname.match(/^\/api\/admin\/players\/([^/]+)\/(status|balance)$/);
if(playerAction&&req.method==="POST"){if(!admin)return json({error:"Доступ запрещён"},403);const target=decodeURIComponent(playerAction[1]),b=await req.json(),now=new Date().toISOString();const user=await env.DB.prepare("SELECT id,balance,is_banned,balance_locked FROM users WHERE id=?").bind(target).first();if(!user)return json({error:"Игрок не найден"},404);
if(playerAction[2]==="status"){const action=String(b.action||""),reason=String(b.reason||"").trim().slice(0,240);if(!["ban","unban","lock","unlock"].includes(action))return json({error:"Неизвестное действие"},400);if(target==="admin"&&(action==="ban"||action==="unban"))return json({error:"Нельзя заблокировать главный аккаунт администратора"},400);const banned=action==="ban"?1:action==="unban"?0:user.is_banned,locked=action==="lock"?1:action==="unlock"?0:user.balance_locked;await env.DB.prepare("UPDATE users SET is_banned=?,balance_locked=?,updated_at=? WHERE id=?").bind(banned,locked,now,target).run();await env.DB.prepare("INSERT INTO admin_audit(admin_id,target_user_id,action,details,created_at) VALUES(?,?,?,?,?)").bind(id,target,action,reason,now).run();return json({ok:true,is_banned:banned,balance_locked:locked})}
const action=String(b.action||""),amount=Number(b.amount),reason=String(b.reason||"").trim().slice(0,240);if(!["add","subtract"].includes(action)||!Number.isSafeInteger(amount)||amount<1||amount>1000000000)return json({error:"Укажи целое число DROP от 1 до 1 000 000 000"},400);if(action==="subtract"&&user.balance<amount)return json({error:"Недостаточно DROP на балансе"},400);const delta=action==="add"?amount:-amount;const changed=await env.DB.prepare("UPDATE users SET balance=balance+?,updated_at=? WHERE id=? AND (?='add' OR balance>=?)").bind(delta,now,target,action,amount).run();if(Number(changed.meta?.changes||0)===0)return json({error:"Недостаточно DROP на балансе"},400);const current=await env.DB.prepare("SELECT balance FROM users WHERE id=?").bind(target).first(),updated=Number(current?.balance||0);await env.DB.prepare("INSERT INTO transactions(id,user_id,type,amount,description,created_at) VALUES(?,?,?,?,?,?)").bind(crypto.randomUUID(),target,"admin",delta,(action==="add"?"Начисление администратором":"Списание администратором")+(reason?": "+reason:""),now).run();await env.DB.prepare("INSERT INTO admin_audit(admin_id,target_user_id,action,details,created_at) VALUES(?,?,?,?,?)").bind(id,target,action,amount+" DROP"+(reason?" · "+reason:""),now).run();return json({ok:true,balance:updated})}
if(u.pathname==="/api/admin/audit"&&req.method==="GET"){if(!admin)return json({error:"Доступ запрещён"},403);const r=await env.DB.prepare("SELECT a.id,a.target_user_id,a.action,a.details,a.created_at,u.nickname,u.server_number FROM admin_audit a LEFT JOIN users u ON u.id=a.target_user_id ORDER BY a.created_at DESC LIMIT 200").all();return json({events:r.results||[]})}
if(u.pathname==="/api/admin"&&req.method==="GET"){if(!admin)return json({error:"Доступ запрещён"},403);const n=await env.DB.prepare("SELECT COUNT(*) AS n FROM users").first();return json({users_count:n?.n||0})}
if(u.pathname==="/api/support/tickets"&&req.method==="GET"){if(admin)return json({error:"Доступ запрещён"},403);const r=await env.DB.prepare("SELECT id,title,status,created_at,updated_at FROM support_tickets WHERE user_id=? ORDER BY updated_at DESC").bind(id).all();return json({tickets:r.results||[]})}
if(u.pathname==="/api/support/tickets"&&req.method==="POST"){if(admin)return json({error:"Доступ запрещён"},403);const b=await req.json(),msg=String(b.message||"").trim(),now=new Date().toISOString();if(!msg&&!b.photo)return json({error:"Добавь первое сообщение к заявке"},400);const r=await env.DB.prepare("INSERT INTO support_tickets(user_id,title,status,created_at,updated_at) VALUES(?,'Заявка','open',?,?)").bind(id,now,now).run(),tid=r.meta?.last_row_id;if(!tid)return json({error:"Не удалось создать заявку"},500);await saveMessage(env,tid,id,"user",msg,b.photo,now);return json({ticket:{id:tid,title:"Заявка №"+tid,status:"open",created_at:now}})}
if(u.pathname==="/api/admin/support/tickets"&&req.method==="GET"){if(!admin)return json({error:"Доступ запрещён"},403);const r=await env.DB.prepare("SELECT t.id,t.user_id,t.title,t.status,t.created_at,t.updated_at,u.username,u.first_name,u.server_number,u.nickname FROM support_tickets t LEFT JOIN users u ON u.id=t.user_id ORDER BY t.updated_at DESC LIMIT 200").all();return json({tickets:r.results||[]})}
const m=u.pathname.match(/^\/api\/support\/tickets\/(\d+)\/messages$/);if(m){const tid=Number(m[1]),t=await env.DB.prepare("SELECT * FROM support_tickets WHERE id=?").bind(tid).first();if(!t||(!admin&&t.user_id!==id))return json({error:"Заявка не найдена"},404);if(req.method==="GET"){const r=await env.DB.prepare("SELECT id,sender_role,message,photo_file_id,created_at FROM support_messages WHERE ticket_id=? ORDER BY created_at ASC").bind(tid).all();return json({messages:r.results||[],ticket:t})}if(req.method==="POST"){const b=await req.json(),msg=String(b.message||"").trim();if(!msg&&!b.photo)return json({error:"Напиши сообщение или прикрепи скриншот"},400);const now=new Date().toISOString();await saveMessage(env,tid,id,admin?"admin":"user",msg,b.photo,now);await env.DB.prepare("UPDATE support_tickets SET updated_at=?,status=? WHERE id=?").bind(now,admin?"answered":"open",tid).run();return json({ok:true})}}
return json({error:"Not found"},404)}catch(e){return json({error:e.message||"Server error"},/сессия|авторизац/i.test(e.message)?401:400)}}
export default {fetch:handle};
// Redeploy trigger: apply updated GitHub Actions secrets.
