(() => {
  const CONFIG_URL=window.SMD21_AUTH_CONFIG_URL||'data/auth-config.json';
  const SESSION_KEY=SMD21Auth.CLOUD_SESSION||'smd21_cloud_session';
  const SESSION_SCOPE_KEY='smd21_cloud_session_scope';
  let configPromise=null;
  let refreshPromise=null;
  const cleanBase=(v)=>String(v||'').replace(/\/+$/,'');
  const json=async(res)=>{const t=await res.text();try{return t?JSON.parse(t):{}}catch{return {error_description:t||`HTTP ${res.status}`}}};
  async function config(){
    if(!configPromise)configPromise=fetch(CONFIG_URL,{cache:'no-store'}).then(r=>r.ok?r.json():Promise.reject(new Error('Auth config failed to load'))).catch(err=>({enabled:false,error:String(err)}));
    return configPromise;
  }
  function configured(c){return !!(c?.enabled&&cleanBase(c.supabaseUrl)&&String(c.publishableKey||'').trim()&&c.security?.allowServiceRoleInBrowser===false);}
  function sessionSource(){if(sessionStorage.getItem(SESSION_KEY))return 'session';if(localStorage.getItem(SESSION_KEY))return 'persistent';return null}
  function session(){try{return JSON.parse(sessionStorage.getItem(SESSION_KEY)||localStorage.getItem(SESSION_KEY)||'null')}catch{return null}}
  function saveSession(s,mode){
    const target=mode||(sessionStorage.getItem(SESSION_SCOPE_KEY)==='session'?'session':'persistent');
    if(target==='session'){sessionStorage.setItem(SESSION_KEY,JSON.stringify(s));localStorage.removeItem(SESSION_KEY)}
    else{localStorage.setItem(SESSION_KEY,JSON.stringify(s));sessionStorage.removeItem(SESSION_KEY)}
  }
  function clearSession(){localStorage.removeItem(SESSION_KEY);sessionStorage.removeItem(SESSION_KEY);sessionStorage.removeItem(SESSION_SCOPE_KEY)}
  function callbackUrl(c){
    const path=window.SMD21_AUTH_CALLBACK_URL||c.redirectPath||'auth-callback.html';
    return new URL(path,location.href).href.split('#')[0];
  }
  async function startGoogleSignIn(returnTo='app.html#dictionary',options={}){
    const c=await config();if(!configured(c))throw new Error('Google/Supabase sign-in is not configured.');
    const chooseAnother=options.chooseAnother===true,sessionOnly=options.sessionOnly===true;
    sessionStorage.setItem('smd21_oauth_return',returnTo);
    if(chooseAnother||sessionOnly)clearSession();
    if(sessionOnly)sessionStorage.setItem(SESSION_SCOPE_KEY,'session');else sessionStorage.removeItem(SESSION_SCOPE_KEY);
    const u=new URL(`${cleanBase(c.supabaseUrl)}/auth/v1/authorize`);
    u.searchParams.set('provider',c.provider||'google');
    u.searchParams.set('redirect_to',callbackUrl(c));
    if(chooseAnother)u.searchParams.set('prompt','select_account');
    location.assign(u.toString());
  }
  async function requestUser(accessToken,c){
    const r=await fetch(`${cleanBase(c.supabaseUrl)}/auth/v1/user`,{headers:{apikey:c.publishableKey,Authorization:`Bearer ${accessToken}`}});
    const body=await json(r);if(!r.ok)throw new Error(body.msg||body.error_description||body.message||`User lookup failed (${r.status})`);return body;
  }
  async function refreshSession(){
    const c=await config(),source=sessionSource(),s=session();if(!configured(c)||!s?.refresh_token)return null;
    const r=await fetch(`${cleanBase(c.supabaseUrl)}/auth/v1/token?grant_type=refresh_token`,{method:'POST',headers:{apikey:c.publishableKey,'Content-Type':'application/json'},body:JSON.stringify({refresh_token:s.refresh_token})});
    const body=await json(r);
    if(session()?.refresh_token!==s.refresh_token)return session();
    if(!r.ok){if(r.status===400||r.status===401||r.status===403)clearSession();return null}
    const user=body.user||await requestUser(body.access_token,c);
    const next={access_token:body.access_token,refresh_token:body.refresh_token||s.refresh_token,expires_at:Date.now()+Math.max(60,Number(body.expires_in||3600))*1000,user:{id:user.id,email:user.email,app_metadata:user.app_metadata||{}}};
    if(session()?.refresh_token!==s.refresh_token)return session();
    saveSession(next,source||'persistent');return next;
  }
  async function getValidSession(){const s=session();if(!s?.access_token)return null;if(!s.expires_at||s.expires_at-Date.now()>60000)return s;if(!refreshPromise)refreshPromise=refreshSession().finally(()=>{refreshPromise=null});return refreshPromise}
  async function handleCallback(){
    const c=await config();if(!configured(c))throw new Error('Cloud authentication is disabled or incomplete.');
    const q=new URLSearchParams(location.search);if(q.get('error'))throw new Error(q.get('error_description')||q.get('error'));
    const h=new URLSearchParams(location.hash.replace(/^#/,''));
    history.replaceState(null,'',location.pathname+location.search);
    if(h.get('error'))throw new Error(h.get('error_description')||h.get('error'));
    const access=h.get('access_token'),refresh=h.get('refresh_token');
    if(!access){if(q.get('code'))throw new Error('This callback returned a PKCE code, but this static build is configured for the browser implicit flow. Restart sign-in.');throw new Error('No authentication token was returned.')}
    if(!SMD21Auth.getConsent()?.privacy||!SMD21Auth.getConsent()?.terms)throw new Error('Privacy and Terms consent is required before cloud sign-in.');
    const returnTo=sessionStorage.getItem('smd21_oauth_return');
    if(!returnTo)throw new Error('Start sign-in again from the app.');
    const user=await requestUser(access,c),expiresIn=Math.max(60,Number(h.get('expires_in')||3600)),sessionOnly=sessionStorage.getItem(SESSION_SCOPE_KEY)==='session';
    if(!user.id||!user.email)throw new Error('Google did not return an account email.');
    saveSession({access_token:access,refresh_token:refresh||'',expires_at:Date.now()+expiresIn*1000,user:{id:user.id,email:user.email,app_metadata:user.app_metadata||{}}},sessionOnly?'session':'persistent');
    if(!sessionOnly)SMD21Auth.saveAccount(user.email,'google',{id:user.id,cloud:true});
    sessionStorage.removeItem('smd21_oauth_return');
    sessionStorage.removeItem(SESSION_SCOPE_KEY);
    return {user,returnTo,sessionOnly};
  }
  async function getVerifiedUser(){const c=await config(),source=sessionSource(),s=await getValidSession();if(!configured(c)||!s?.access_token)throw new Error('No verified cloud session is connected.');const user=await requestUser(s.access_token,c);if(session()?.access_token!==s.access_token)throw new Error('The account session changed.');saveSession({...s,user:{id:user.id,email:user.email,app_metadata:user.app_metadata||{}}},source||'persistent');return user}
  async function signOutRemote(){
    const s=session();
    clearSession();
    sessionStorage.removeItem('smd21_oauth_return');
    if(!s?.access_token)return;
    const c=await config();
    if(!configured(c))return;
    await fetch(`${cleanBase(c.supabaseUrl)}/auth/v1/logout?scope=local`,{
      method:'POST',headers:{apikey:c.publishableKey,Authorization:`Bearer ${s.access_token}`},
      signal:AbortSignal.timeout(2500)
    });
  }
  async function status(){const c=await config(),s=await getValidSession();return {configured:configured(c),config:c,session:s,source:sessionSource(),connected:!!(s?.access_token&&s?.user?.id)}}
  window.SMD21CloudAuth={config,configured,session,sessionSource,getValidSession,getVerifiedUser,startGoogleSignIn,handleCallback,signOutRemote,status,clearSession};
})();