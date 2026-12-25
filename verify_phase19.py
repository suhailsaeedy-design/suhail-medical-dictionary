#!/usr/bin/env python3
from pathlib import Path
import json,re,subprocess,sys
R=Path(__file__).resolve().parent; E=[]
def read(p): return (R/p).read_text(encoding='utf-8')
def load(p): return json.loads(read(p))
V=load('version.json'); A=load('data/auth-config.json'); P=load('data/offline-packs.json')
try:
    vv=tuple(int(x) for x in str(V.get('version','0.0.0')).split('.')[:3])
    if vv < (21,21,0): E.append('version must be 21.21.0 or newer')
except Exception: E.append('version is not valid semantic version')
if not (A.get('enabled') and A.get('sync',{}).get('enabled')): E.append('live auth/sync must be enabled')
if A.get('supabaseUrl')!='https://qdfylefkkkyjwtqqiuye.supabase.co': E.append('wrong Supabase project URL')
if not str(A.get('publishableKey','')).startswith('sb_publishable_'): E.append('modern publishable key missing')
if A.get('security',{}).get('allowServiceRoleInBrowser') is not False: E.append('service role browser flag unsafe')
if re.search(r'(service_role|sb_secret_)\s*[:=]\s*["\'][A-Za-z0-9_-]{12,}',read('data/auth-config.json'),re.I): E.append('privileged key leaked')
ca=read('assets/js/cloud-auth.js'); lg=read('assets/js/login.js'); sh=read('assets/js/shell-navigation.js'); off=read('assets/js/offline-packs.js'); about=read('about.html')
for m in ['chooseAnother','prompt','select_account','clearSession']:
    if m not in ca:E.append('account-switch marker missing '+m)
login=read('index.html')
if len(re.findall(r'<button\b[^>]*type="submit"',login))!=1 or 'chooseAnother: true' not in lg:
    E.append('login must offer one action and open the account chooser')
if not all(marker in lg for marker in ('SMD21Auth.isReady()', 'location.replace(returnTarget)')):
    E.append('existing accounts must enter without signing in again')
if 'data-shell-signout' not in sh or 'SMD21Auth?.signOut' not in sh:
    E.append('shared menu logout wiring missing')
taxonomy=load('data/anatomy/skeleton-mesh-labels.json')['parts']
catalog={b['id'] for b in load('data/anatomy/catalog.json')['bones']}
if len(taxonomy)!=258 or not {item.get('entryId') for item in taxonomy.values()}-{None} <= catalog:
    E.append('skeleton mesh coverage or study reference mismatch')
for key,item in taxonomy.items():
    name=item.get('name','')
    if not re.fullmatch(r'FJ\d+',key) or not name or name.startswith(('STR-', 'SYS-', 'FJ')):
        E.append('skeleton has missing or code-only anatomy data: '+key)
    if (not item.get('entryId') or item.get('location')) and not item.get('description'):
        E.append('missing skeleton mesh description: '+key)
if not any('./data/anatomy/skeleton-mesh-labels.json' in pack['urls'] for pack in P['packs']):
    E.append('skeleton metadata missing from offline anatomy pack')
for m in ['requestPersistentStorage','verifyAll','Full offline library is ready']:
    if m not in off:E.append('full offline marker missing '+m)
if 'suhail-about-2026-10.webp' not in about:E.append('creator portrait not wired')
for m in ['Software &amp; Web Developer','Business Software','Database Systems','AI Integration','Building Smart Digital Systems']:
    if m not in about:E.append('creator bio marker missing '+m)
if not (R/'assets/images/suhail-about-2026-10.webp').is_file():E.append('creator portrait file missing')
if P.get('version')!=V.get('version'):E.append('offline version mismatch')
sw_text=read('sw.js')
m=re.search(r"const VERSION='smd-v21-phase(\d+)'",sw_text)
if not m or int(m.group(1))<23:E.append('service worker cache must be phase23 or newer')
else:
    expected_prefix=f"smd-v21-phase{m.group(1)}-pack-"
    if P.get('cache_prefix')!=expected_prefix:E.append('offline prefix mismatch with service worker cache')
if './assets/images/suhail-about-2026-10.webp' not in P['core']['urls']:E.append('portrait missing from core offline shell')
if f"const CURRENT_VERSION='{V.get('version')}'" not in read('assets/js/update-manager.js'):E.append('update manager version mismatch')
# offline byte/file integrity
for sec in [P['core']]+P['packs']:
    total=0
    for u in sec['urls']:
        q=u.split('?',1)[0].split('#',1)[0]
        if q in ('','./'):continue
        f=R/(q[2:] if q.startswith('./') else q)
        if not f.is_file():E.append('offline file missing '+u)
        else:total+=f.stat().st_size
    if sec.get('files')!=len(sec['urls']):E.append('offline file count mismatch '+sec.get('id','core'))
    if sec.get('bytes')!=total:E.append(f"offline bytes mismatch {sec.get('id','core')}: {sec.get('bytes')} != {total}")
for f in ['assets/js/cloud-auth.js','assets/js/login.js','assets/js/shell-navigation.js','assets/js/offline-packs.js','sw.js']:
    r=subprocess.run(['node','--check',f],cwd=R,capture_output=True,text=True)
    if r.returncode:E.append('JS syntax failed '+f)
oauth_result=subprocess.run(['node','tools/verify_google_sign_in.cjs'],cwd=R,capture_output=True,text=True)
if oauth_result.returncode:
    E.append('Google sign-in regression failed: '+(oauth_result.stderr or oauth_result.stdout).strip())
r=subprocess.run([sys.executable,'tools/build_release.py'],cwd=R,capture_output=True,text=True,timeout=120)
if r.returncode:E.append('production build failed '+(r.stderr or r.stdout).strip())
else:
    site=R/'_site'
    for f in ['data/auth-config.json','assets/images/suhail-about-2026-10.webp','assets/js/offline-packs.js']:
        if not (site/f).is_file():E.append('production missing '+f)
wf=read('.github/workflows/deploy-pages.yml')
if 'python verify_phase19.py' not in wf:E.append('workflow missing Phase19 verifier')
if E:
    print('PHASE19_FAIL'); [print('-',x) for x in E]; raise SystemExit(1)
print('PHASE19_PASS account switching + logout + full offline + creator profile + live cloud sync activation')
