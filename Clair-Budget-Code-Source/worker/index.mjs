const headers = {'Cache-Control':'private, no-store', 'X-Content-Type-Options':'nosniff'};
const reply = (data,status = 200) => Response.json(data,{status,headers});
const collectionPattern = /^(spaces|(?:records|envelopes|charges|incomes|goals|caps):[a-zA-Z0-9-]{1,80})$/;
const idPattern = /^[a-zA-Z0-9-]{1,80}$/;

function validChange(item) {
  return item && idPattern.test(item.op) && typeof item.op === 'string' &&
    typeof item.collection === 'string' && collectionPattern.test(item.collection) &&
    typeof item.id === 'string' && idPattern.test(item.id) &&
    (item.value === null || (typeof item.value === 'object' && item.value.id === item.id &&
      JSON.stringify(item.value).length <= 4096)) &&
    (item.importOnly === undefined || item.importOnly === true);
}
async function readChanges(request) {
  if (!request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let length = 0;
  let input = '';
  for (;;) {
    const {value,done} = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > 400000) {
      await reader.cancel();
      return null;
    }
    input += decoder.decode(value,{stream:true});
  }
  try {
    const changes = JSON.parse(input + decoder.decode());
    if (Array.isArray(changes) && changes.length > 0 && changes.length <= 20 && changes.every(validChange)) return changes;
  } catch {
    return null;
  }
  return null;
}
async function accountId(user) {
  const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(user));
  return Array.from(new Uint8Array(digest),byte => byte.toString(16).padStart(2,'0')).join('');
}
async function sync(request,env,user) {
  if (!user) return reply({error:'Connexion requise'},401);
  if (request.headers.get('X-Budget-Account') !== await accountId(user)) {
    return reply({error:'Le compte actif a changé'},409);
  }
  const db = env.DB.withSession('first-primary');
  if (request.method === 'GET') {
    const {results} = await db.prepare('SELECT collection, id, value FROM budget_entries WHERE owner = ? AND value IS NOT NULL')
      .bind(user).all();
    return reply(results.map(row => ({collection:row.collection,id:row.id,value:JSON.parse(row.value)})));
  }
  if (request.method !== 'POST') return reply({error:'Méthode non autorisée'},405);
  if (request.headers.get('Origin') !== new URL(request.url).origin ||
    request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') {
    return reply({error:'Requête refusée'},403);
  }
  const changes = await readChanges(request);
  if (!changes) return reply({error:'Modifications invalides'},400);
  const queries = [];
  for (const {op,collection,id,value,importOnly} of changes) {
    const update = importOnly ? 'DO NOTHING' : 'DO UPDATE SET value = excluded.value';
    queries.push(db.prepare(`INSERT INTO budget_entries(owner,collection,id,value)
      SELECT ?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM applied_changes WHERE owner = ? AND id = ?)
      ON CONFLICT(owner,collection,id) ${update}`)
      .bind(user,collection,id,value === null ? null : JSON.stringify(value),user,op));
    queries.push(db.prepare('INSERT OR IGNORE INTO applied_changes(owner,id) VALUES (?,?)').bind(user,op));
  }
  await db.batch(queries);
  return reply({saved:true});
}

export default {
  async fetch(request,env) {
    const pathname = new URL(request.url).pathname;
    const user = request.headers.get('oai-authenticated-user-id');
    if (pathname === '/api/budget') {
      try {
        return await sync(request,env,user);
      } catch {
        return reply({error:'Synchronisation temporairement indisponible'},503);
      }
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null,{status:405});
    if (pathname === '/' || pathname === '/index.html') {
      if (!user) return new Response('Connexion requise',{status:401,headers});
      const account = await accountId(user);
      return new Response(request.method === 'HEAD' ? null : page.replace('__BUDGET_ACCOUNT__',account),
        {headers:{...headers,'Content-Type':'text/html; charset=utf-8'}});
    }
    const asset = assets[pathname];
    if (!asset || !Object.hasOwn(assets,pathname)) return new Response(null,{status:404});
    const [type,encoded] = asset;
    const bytes = Uint8Array.from(atob(encoded),char => char.charCodeAt(0));
    return new Response(request.method === 'HEAD' ? null : bytes,{headers:{...headers,'Content-Type':type}});
  }
};
