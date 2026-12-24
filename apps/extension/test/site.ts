import { readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import type { AddressInfo } from 'node:net';

const look = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>
:root{color-scheme:light dark;font:15px/1.5 system-ui,sans-serif}body{margin:0;display:grid;justify-items:center;padding-top:72px}
form,.form{display:grid;gap:14px;width:320px}h1{font-size:22px;margin:0 0 6px}label{display:grid;gap:4px;font-size:13px}
input{font:inherit;padding:10px 12px;border:1px solid #8888;border-radius:8px}button{font:inherit;padding:10px;border:0;border-radius:8px;background:#0f766e;color:#fff}</style>`;

const login = (action: string, name = 'Sign in'): string => `<form method="post" action="${action}"><h1>${name}</h1><label>Email<input name="email" type="email" autocomplete="username"></label><label>Password<input name="password" type="password" autocomplete="current-password"></label><button>Sign in</button></form>`;

const passkeyPage = `<div class="form"><h1>Passkeys</h1><label>Email<input name="email" autocomplete="username webauthn"></label><button id="create">Create a passkey</button><button id="use">Sign in with a passkey</button></div><script>
const user=new TextEncoder().encode('ext-user-1');
const params={rp:{id:'ext-shop.test',name:'Ext passkey shop'},user:{id:user,name:'ext-passkey@ext-shop.test',displayName:'Ext'},pubKeyCredParams:[{type:'public-key',alg:-7},{type:'public-key',alg:-257}],authenticatorSelection:{residentKey:'required',userVerification:'required'},extensions:{credProps:true}};
const same=(a,b)=>a.byteLength===b.byteLength&&new Uint8Array(a).every((v,i)=>v===new Uint8Array(b)[i]);
const text=(b)=>new TextDecoder().decode(b);
async function create(extra={}){
  const challenge=crypto.getRandomValues(new Uint8Array(32));
  const made=await navigator.credentials.create({publicKey:{...params,challenge,...extra}});
  const data=JSON.parse(text(made.response.clientDataJSON));
  window.saved={id:made.rawId,key:made.response.getPublicKey()};
  return {isCredential:made instanceof PublicKeyCredential,isAttestation:made.response instanceof AuthenticatorAttestationResponse,json:typeof made.toJSON().response.attestationObject,rk:made.getClientExtensionResults().credProps.rk,transports:made.response.getTransports(),origin:data.origin,type:data.type,challenge:same(Uint8Array.fromBase64(data.challenge,{alphabet:'base64url'}),challenge),algorithm:made.response.getPublicKeyAlgorithm()};
}
function raw(der){const out=new Uint8Array(64);let at=3;for(const end of [32,64]){let n=der[at];let start=at+1;while(n>32){start++;n--}out.set(der.subarray(start,start+n),end-n);at=start+n+1}return out}
async function verify(got,challenge){
  const r=got.response;const key=await crypto.subtle.importKey('spki',window.saved.key,{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',r.clientDataJSON));const auth=new Uint8Array(r.authenticatorData);
  const signed=new Uint8Array(auth.length+32);signed.set(auth);signed.set(hash,auth.length);
  const rp=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('ext-shop.test')));
  const data=JSON.parse(text(r.clientDataJSON));
  return {isCredential:got instanceof PublicKeyCredential,isAssertion:r instanceof AuthenticatorAssertionResponse,signature:await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,raw(new Uint8Array(r.signature)),signed),rpHash:same(auth.slice(0,32),rp),flags:auth[32],challenge:same(Uint8Array.fromBase64(data.challenge,{alphabet:'base64url'}),challenge),user:text(r.userHandle)};
}
async function use(extra={},options={}){const challenge=crypto.getRandomValues(new Uint8Array(32));const got=await navigator.credentials.get({publicKey:{challenge,rpId:'ext-shop.test',userVerification:'required',...extra},...options});return verify(got,challenge)}
const run=(name,work)=>{window[name]='waiting';work().then(v=>window[name]=v,e=>window[name]={error:e.name})};
document.getElementById('create').onclick=()=>run('created',create);document.getElementById('use').onclick=()=>run('used',use);</script>`;

export async function startSite(tls: { key: string; cert: string }): Promise<{ port: number; posts: Record<string, string>[]; close(): void }> {
  const built = await Bun.build({ entrypoints: [`${import.meta.dir}/pages/react.ts`, `${import.meta.dir}/pages/vue.ts`], target: 'browser', define: { 'process.env.NODE_ENV': '"production"', __VUE_OPTIONS_API__: 'true', __VUE_PROD_DEVTOOLS__: 'false', __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false' } });
  const scripts = await Promise.all(built.outputs.map((output) => output.text()));
  const posts: Record<string, string>[] = [];
  let listRequests = 0;
  const port = (): number => (server.address() as AddressInfo).port;
  const pages: Record<string, () => string> = {
    '/login': () => login('/welcome'),
    '/other-login': () => login('/welcome', 'Another sign in'),
    '/refuses': () => login('/refuses', 'Wrong password'),
    '/welcome': () => '<h1>Welcome back</h1>',
    '/react': () => '<div id="root"></div><script src="/react.js"></script>',
    '/vue': () => '<div id="root"></div><script src="/vue.js"></script>',
    '/split': () => '<form method="post" action="/split-password"><h1>Sign in</h1><label>Email<input name="identifier" type="email" autocomplete="username"></label><button>Next</button></form>',
    '/split-password': () => '<form method="post" action="/code"><h1>Enter your password</h1><label>Password<input name="password" type="password" autofocus></label><button>Sign in</button></form>',
    '/code': () => '<form method="post" action="/welcome"><h1>Two-step verification</h1><label>Verification code<input name="code" inputmode="numeric" autocomplete="one-time-code" autofocus></label><button>Verify</button></form>',
    '/boxes': () => `<form><h1>Enter the code</h1><div>${'<input maxlength="1" inputmode="numeric" style="width:18px">'.repeat(6)}</div></form>`,
    '/frame': () => `<h1>Same owner</h1><iframe width="420" height="420" src="https://accounts.ext-shop.test:${port()}/login"></iframe>`,
    '/foreign': () => `<h1>Another site</h1><iframe width="420" height="420" src="https://ext-shop.test:${port()}/login"></iframe>`,
    '/shadow': () => '<div id="host"></div><script>setTimeout(()=>{document.getElementById("host").attachShadow({mode:"closed"}).innerHTML=`<div><label>Username<input id="u"></label><label>Password<input id="p" type="password"></label></div>`},400)</script>',
    '/dialog': () => `<dialog>${login('/welcome')}</dialog><script>document.querySelector("dialog").showModal()</script>`,
    '/sign-up': () => '<form method="post" action="/welcome"><h1>Create an account</h1><label>Email<input name="email" type="email" autocomplete="email"></label><label>Password<input name="password" type="password" autocomplete="new-password"></label><label>Confirm password<input name="again" type="password" autocomplete="new-password"></label><button>Create account</button></form>',
    '/change': () => '<form method="post" action="/welcome"><h1>Change password</h1><label>Current password<input name="old" type="password"></label><label>New password<input name="new" type="password"></label><label>Repeat new password<input name="again" type="password"></label><button>Change password</button></form>',
    '/newsletter': () => '<form><h1>Our news</h1><label>Email<input name="email" type="email"></label><button>Subscribe</button></form><form><input type="search" name="q" placeholder="Search"></form>',
    '/passkey': () => passkeyPage,
  };
  const server = createServer({ key: readFileSync(tls.key), cert: readFileSync(tls.cert) }, async (request, response) => {
    const path = new URL(request.url ?? '/', 'https://ext-shop.test').pathname;
    if (request.method === 'POST') {
      let body = '';
      for await (const chunk of request) body += chunk;
      posts.push({ path, ...Object.fromEntries(new URLSearchParams(body)) });
    }
    if (path === '/react.js' || path === '/vue.js') return void response.setHeader('content-type', 'text/javascript').end(scripts[path === '/react.js' ? 0 : 1]);
    if (path === '/.well-known/webauthn' && request.headers.host === 'ext-slow.test') return;
    if (path === '/.well-known/webauthn' && request.headers.host === 'ext-shop.test') {
      response.statusCode = listRequests++ === 0 ? 503 : 200;
      return void response.setHeader('content-type', 'application/json').end(JSON.stringify({ origins: [`https://ext-related.test:${port()}`] }));
    }
    const page = pages[path];
    response.statusCode = page ? 200 : 404;
    response.setHeader('content-type', 'text/html').end(page ? look + page() : '');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { port: port(), posts, close: () => server.close() };
}
