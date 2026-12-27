(() => {
  const url = 'https://pxhiwktidzczufuqzwlx.supabase.co';
  const key = 'sb_publishable_YqbFdBhlY3bsG07RzGrODg_y4Q-WVXv';
  const sessionKey = 'sb-pxhiwktidzczufuqzwlx-auth-token';
  const defaults = {
    hero_title:'Ricko',
    hero_intro:'Jeg bygger digitale projekter, som jeg selv ville bruge. Fra komponenter og projektstyring til et fællesskab for udviklere.',
    project_order:['devindex','ricko-ui','taskflow'],
    section_order:['om-mig','kontakt','devindex'],
    about_intro:'Jeg lærer bedst ved at bygge noget selv. Fra idé til kode, design og en færdig hjemmeside.',
    dev_description:'Jeg er med til at bygge DevIndex, et fællesskab for udviklere på alle niveauer. Her kan vi dele vores projekter, finde ressourcer, få feedback og blive bedre sammen.'
  };
  async function request(path, {token, method='GET', body}={}) {
    const headers = {apikey:key,Accept:'application/json'};
    if(token) headers.Authorization = 'Bearer '+token;
    if(body !== undefined) headers['Content-Type']='application/json';
    if(method==='PATCH') headers.Prefer='return=representation';
    const response = await fetch(url+path,{method,headers,cache:'no-store',body:body===undefined?undefined:JSON.stringify(body)});
    if(!response.ok) throw new Error('Anmodningen mislykkedes ('+response.status+').');
    return response.json();
  }
  const route='/rest/v1/portfolio_settings?id=eq.1&select=*';
  async function read(){const rows=await request(route);if(!rows[0])throw new Error('Indstillingerne mangler.');return rows[0];}
  function token(){try{const session=JSON.parse(localStorage.getItem(sessionKey));return session?.expires_at*1000>Date.now()+5000?session.access_token:null;}catch{return null;}}
  async function isAdmin(accessToken){return accessToken?await request('/rest/v1/rpc/portfolio_is_admin',{token:accessToken,method:'POST',body:{}}):false;}
  async function save(settings,accessToken){
    if(!accessToken)throw new Error('Log ind igen via TaskFlow.');
    const body=Object.fromEntries(Object.keys(defaults).map(k=>[k,settings[k]]));
    const rows=await request(route,{token:accessToken,method:'PATCH',body});
    if(rows.length!==1)throw new Error('Du har ikke tilladelse til at gemme.');
    return rows[0];
  }
  function apply(settings){
    const textFields={'hero-name':'hero_title','hero-intro':'hero_intro','about-intro':'about_intro','dev-description':'dev_description'};
    for(const [id,field] of Object.entries(textFields)){const node=document.getElementById(id);if(node&&typeof settings[field]==='string')node.textContent=settings[field];}
    const projects=document.getElementById('projekter');
    for(const id of settings.project_order||[]){const node=Array.from(projects.children).find(n=>n.dataset.project===id);if(node)projects.append(node);}
    for(const id of settings.section_order||[]){const node=document.getElementById(id);if(node?.parentElement===document.querySelector('main'))node.parentElement.append(node);}
  }
  window.RickoPortfolio={defaults,read,token,isAdmin,save,apply};
})();
