'use strict';

const budgetSync = (() => {
  const account = document.querySelector('meta[name="budget-account"]')?.content;
  if (!/^[a-f0-9]{64}$/.test(account ?? '')) return null;
  const cacheKey = 'clair-budget-sync-v1:' + account;
  const stateText = document.getElementById('sync-status');
  const retry = document.getElementById('sync-retry');
  const importButton = document.getElementById('sync-import');
  let active;
  let refresh;
  let currentRequest;
  let dirty = false;
  let retries = 0;
  let retryTimer;

  function read() {
    const saved = localStorage.getItem(cacheKey);
    return saved ? JSON.parse(saved) : {remote:[],pending:[],imported:false};
  }
  function persist(state) {
    localStorage.setItem(cacheKey,JSON.stringify(state));
  }
  function entityKey({collection,id}) {
    return collection + '/' + id;
  }
  function view(state) {
    const entries = new Map(state.remote.map(item => [entityKey(item),item]));
    for (const item of state.pending) {
      const key = entityKey(item);
      if (item.importOnly && entries.has(key)) continue;
      if (item.value === null) entries.delete(key);
      else entries.set(key,item);
    }
    return [...entries.values()];
  }
  function collection(name) {
    return view(read()).filter(item => item.collection === name).map(item => item.value);
  }
  function mutation(collection,id,value,importOnly) {
    return {op:crypto.randomUUID(),collection,id,value,...(importOnly ? {importOnly:true} : {})};
  }
  function write(updates) {
    const state = read();
    for (const [name,before,after] of updates) {
      const afterById = new Map(after.map(item => [item.id,item]));
      for (const item of before) {
        const next = afterById.get(item.id);
        if (!next) state.pending.push(mutation(name,item.id,null));
      }
      const beforeById = new Map(before.map(item => [item.id,JSON.stringify(item)]));
      for (const item of after) {
        if (beforeById.get(item.id) !== JSON.stringify(item)) state.pending.push(mutation(name,item.id,item));
      }
    }
    persist(state);
    void synchronize();
  }
  function updateView() {
    if (document.querySelector('dialog[open]')) return;
    if (dirty) {
      dirty = false;
      refresh();
    }
  }
  async function exchange() {
    let state = read();
    const uploaded = new Set();
    while (true) {
      const batch = state.pending.filter(item => !uploaded.has(item.op)).slice(0,20);
      if (!batch.length) break;
      const response = await fetch('/api/budget',{
        method:'POST',headers:{'Content-Type':'application/json','X-Budget-Account':account},body:JSON.stringify(batch)
      });
      if (!response.ok) throw new Error(response.status === 409 ? 'Compte changé. Rouvrez l’application.' : 'Synchronisation en attente.');
      for (const item of batch) uploaded.add(item.op);
      state = read();
    }
    const response = await fetch('/api/budget',{cache:'no-store',headers:{'X-Budget-Account':account}});
    if (!response.ok) throw new Error(response.status === 409 ? 'Compte changé. Rouvrez l’application.' : 'Synchronisation en attente.');
    const remote = await response.json();
    if (!Array.isArray(remote)) throw new Error('Réponse inattendue');
    state = read();
    const before = JSON.stringify(view(state).map(({collection,id,value})=>({collection,id,value})).sort((a,b)=>entityKey(a).localeCompare(entityKey(b))));
    state.remote = remote;
    state.pending = state.pending.filter(item => !uploaded.has(item.op));
    const after = JSON.stringify(view(state).map(({collection,id,value})=>({collection,id,value})).sort((a,b)=>entityKey(a).localeCompare(entityKey(b))));
    persist(state);
    if (before !== after) dirty = true;
    updateView();
    if (state.pending.length) return exchange();
  }
  function synchronize() {
    if (currentRequest) return currentRequest;
    clearTimeout(retryTimer);
    stateText.textContent = 'Synchronisation…';
    retry.hidden = true;
    currentRequest = exchange().then(() => {
      retries = 0;
      stateText.textContent = 'Synchronisé avec votre compte.';
    }).catch(error => {
      stateText.textContent = error.message === 'Compte changé. Rouvrez l’application.' ? error.message : 'Synchronisation en attente.';
      retry.hidden = false;
      if (retries < 4) {
        retryTimer = setTimeout(() => { void synchronize(); }, 2000 * 2 ** retries);
        retries += 1;
      }
    }).finally(() => { currentRequest = null; });
    return currentRequest;
  }
  function legacy() {
    const recordsBase = 'clair-budget-operations-v1';
    const planningBase = 'clair-budget-planning-v1';
    const oldSpaces = JSON.parse(localStorage.getItem('clair-budget-spaces-v1') || '[]');
    const data = [['spaces',oldSpaces]];
    for (const id of ['personal',...oldSpaces.map(space=>space.id)]) {
      const suffix = id === 'personal' ? '' : ':' + id;
      const entries = JSON.parse(localStorage.getItem(recordsBase + suffix) || '[]');
      const planning = JSON.parse(localStorage.getItem(planningBase + suffix) || '{}');
      data.push(['records:' + id,entries],['envelopes:' + id,planning.envelopes ?? []],
        ['charges:' + id,planning.charges ?? []]);
    }
    return data.flatMap(([name,items]) => items.map(item => ({name,item})));
  }
  function start(onRefresh) {
    if (active) return;
    active = true;
    refresh = onRefresh;
    document.getElementById('sync-controls').hidden = false;
    retry.onclick = () => { void synchronize(); };
    let previous = [];
    try {
      if (!read().imported) previous = legacy();
    } catch {
      stateText.textContent = 'Les données locales sont illisibles.';
    }
    if (previous.length) {
      importButton.hidden = false;
      importButton.onclick = () => {
        try {
          const state = read();
          if (!state.imported) {
            state.pending.push(...previous.map(({name,item}) => mutation(name,item.id,item,true)));
            state.imported = true;
            persist(state);
          }
          importButton.hidden = true;
          refresh();
          void synchronize();
        } catch {
          stateText.textContent = 'Impossible d’importer les données locales.';
        }
      };
    }
    for (const dialog of document.querySelectorAll('dialog')) dialog.addEventListener('close',updateView);
    window.addEventListener('online',() => { void synchronize(); });
    window.addEventListener('focus',() => { void synchronize(); });
    window.addEventListener('storage',event => {
      if (event.key === cacheKey) {
        dirty = true;
        updateView();
      }
    });
    document.addEventListener('visibilitychange',() => {
      if (document.visibilityState === 'visible') void synchronize();
    });
    setInterval(() => {
      if (document.visibilityState === 'visible') void synchronize();
    },30000);
    void synchronize();
  }
  return {collection,write,start,account};
})();
