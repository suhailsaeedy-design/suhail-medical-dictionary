(() => {
  const CONFIG_URL=window.SMD21_AUTH_CONFIG_URL||'data/auth-config.json';
  const SESSION_KEY=SMD21Auth.CLOUD_SESSION||'smd21_cloud_session';
  const SESSION_SCOPE_KEY='smd21_cloud_session_scope';
  const ATTEMPT_KEY='smd21_google_attempt';
  const ATTEMPT_TTL=15*60*1000;
  const ADMIN_PENDING='smd_private_admin_oauth_pending_v3:medical-dictionary';
  const ADMIN_RETURN='admin-login.html?oauth=return';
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
  function readAttempt(storage){
    try{
      const attempt=JSON.parse(storage.getItem(ATTEMPT_KEY)||'null');
      if(!attempt)return null;
      const age=Date.now()-attempt.createdAt;
      if(!/^[0-9a-f]{64}$/.test(attempt.verifier)||!Number.isFinite(age)||age<0||age>ATTEMPT_TTL){
        storage.removeItem(ATTEMPT_KEY);
        return null;
      }
      return attempt;
    }catch{return null}
  }

  function clearAttempt(verifier){
    for(const storage of [sessionStorage,localStorage]){
      try{
        if(!verifier||readAttempt(storage)?.verifier===verifier)storage.removeItem(ATTEMPT_KEY);
      }catch{}
    }
  }

  async function startGoogleSignIn(returnTo='app.html#dictionary',options={}){
    const c=await config();
    if(!configured(c))throw new Error('Google sign-in is temporarily unavailable.');
    const consent=SMD21Auth.getConsent();
    if(options.acceptTerms!==true&&!(consent?.privacy===true&&consent?.terms===true)){
      throw new Error('Please start sign-in from the app.');
    }

    const verifier=Array.from(crypto.getRandomValues(new Uint8Array(32)),
      byte=>byte.toString(16).padStart(2,'0')).join('');
    const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier)));
    const challenge=btoa(String.fromCharCode(...digest)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
    const attempt=JSON.stringify({verifier,createdAt:Date.now(),returnTo:SMD21Auth.safeReturn(returnTo)});

    // Local storage lets a new tab in the same browser finish the attempt.
    // The tab copy keeps separate sign-in attempts from replacing one another.
    let stored=false;
    for(const storage of [localStorage,sessionStorage]){
      try{storage.setItem(ATTEMPT_KEY,attempt);stored=true}catch{}
    }
    if(!stored)throw new Error('This browser could not save the sign-in attempt.');
    sessionStorage.removeItem(SESSION_SCOPE_KEY);

    const u=new URL(`${cleanBase(c.supabaseUrl)}/auth/v1/authorize`);
    u.searchParams.set('provider',c.provider||'google');
    u.searchParams.set('redirect_to',callbackUrl(c));
    u.searchParams.set('code_challenge',challenge);
    u.searchParams.set('code_challenge_method','s256');
    if(options.chooseAnother===true)u.searchParams.set('prompt','select_account');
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
  function callbackError(code,message){
    const error=new Error(message);
    error.code=code;
    return error;
  }

  async function handleAdminCallback(fragment,c){
    const access=fragment.get('access_token');
    const returnTo=sessionStorage.getItem('smd21_oauth_return');
    const consent=SMD21Auth.getConsent();
    if(!access||!returnTo||SMD21Auth.safeReturn(returnTo)!==ADMIN_RETURN||!consent?.privacy||!consent?.terms){
      throw callbackError('admin_restart','Start a new sign-in from the administration page.');
    }
    const user=await requestUser(access,c);
    if(!user.id||!user.email)throw callbackError('admin_restart','Google did not provide an account email.');
    saveSession({
      access_token:access,refresh_token:fragment.get('refresh_token')||'',
      expires_at:Date.now()+Math.max(60,Number(fragment.get('expires_in')||3600))*1000,
      user:{id:user.id,email:user.email,app_metadata:user.app_metadata||{}}
    },'session');
    sessionStorage.removeItem('smd21_oauth_return');
    sessionStorage.removeItem(SESSION_SCOPE_KEY);
    return {user,returnTo:ADMIN_RETURN,sessionOnly:true};
  }

  async function handleCallback(){
    const query=new URLSearchParams(location.search);
    const fragment=new URLSearchParams(location.hash.slice(1));
    const code=query.get('code');
    history.replaceState(null,'',location.pathname);

    // Existing owner sign-ins use the separate session-only admin entry point.
    if(!code&&sessionStorage.getItem(SESSION_SCOPE_KEY)==='session'&&
      sessionStorage.getItem(ADMIN_PENDING)==='medical-dictionary'){
      const c=await config();
      if(!configured(c))throw callbackError('admin_restart','Google sign-in is temporarily unavailable.');
      return handleAdminCallback(fragment,c);
    }
    if(query.has('error')||fragment.has('error')){
      throw callbackError('cancelled','Google sign-in was interrupted. You can try again.');
    }

    const attempt=readAttempt(sessionStorage)||readAttempt(localStorage);
    if(!code||!attempt){
      throw callbackError('restart','Sign-in opened in a different tab or browser, or the previous attempt expired.');
    }
    const c=await config();
    if(!configured(c))throw new Error('Google sign-in is temporarily unavailable.');

    const response=await fetch(`${cleanBase(c.supabaseUrl)}/auth/v1/token?grant_type=pkce`,{
      method:'POST',
      headers:{apikey:c.publishableKey,'Content-Type':'application/json'},
      body:JSON.stringify({auth_code:code,code_verifier:attempt.verifier})
    });
    const result=await json(response);
    if(!response.ok||!result.access_token||!result.refresh_token){
      clearAttempt(attempt.verifier);
      throw callbackError('restart','The sign-in attempt could not be verified. Continue here to try again.');
    }
    const user=result.user||await requestUser(result.access_token,c);
    if(!user.id||!user.email)throw new Error('Google did not provide an account email.');

    const current=readAttempt(sessionStorage)||readAttempt(localStorage);
    if(current?.verifier!==attempt.verifier)throw callbackError('restart','This sign-in attempt has changed.');
    // This attempt was created only after the user agreed to Privacy and Terms.
    // Restore that consent even if its previous browser record was cleared.
    SMD21Auth.saveConsent();
    saveSession({
      access_token:result.access_token,refresh_token:result.refresh_token,
      expires_at:Date.now()+Math.max(60,Number(result.expires_in||3600))*1000,
      user:{id:user.id,email:user.email,app_metadata:user.app_metadata||{}}
    },'persistent');
    SMD21Auth.saveAccount(user.email,'google',{id:user.id,cloud:true});
    clearAttempt(attempt.verifier);
    return {user,returnTo:attempt.returnTo,sessionOnly:false};
  }

  async function getVerifiedUser(){const c=await config(),source=sessionSource(),s=await getValidSession();if(!configured(c)||!s?.access_token)throw new Error('No verified cloud session is connected.');const user=await requestUser(s.access_token,c);if(session()?.access_token!==s.access_token)throw new Error('The account session changed.');saveSession({...s,user:{id:user.id,email:user.email,app_metadata:user.app_metadata||{}}},source||'persistent');return user}
  async function signOutRemote(){
    const s=session();
    clearSession();
    clearAttempt();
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