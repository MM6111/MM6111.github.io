/* Runs the unchanged Prolog submission away from the page's UI thread. */
// swipl-wasm 8.1.4 from jsDelivr (fast, cached a year), run only if it is byte for byte the npm release.
const ENGINE='https://cdn.jsdelivr.net/npm/swipl-wasm@8.1.4/dist/swipl/swipl-bundle.js';
const ENGINE_INTEGRITY='sha256-WRZ5LEY71Xul0oaYieUx0BpL+MBnoQlZDWrO/0dnvMA='; // the browser refuses any other bytes
async function loadEngine(){
 const response=await fetch(ENGINE,{integrity:ENGINE_INTEGRITY}).catch(()=>({ok:false}));
 if(!response.ok)throw Error('The Prolog engine could not load. Check your connection and retry.');
 const url=URL.createObjectURL(new Blob([await response.arrayBuffer()],{type:'text/javascript'}));
 try{importScripts(url);}finally{URL.revokeObjectURL(url);}
}
let enginePromise;
async function engine(){
 if(!enginePromise)enginePromise=(async()=>{
  await loadEngine();
  const swipl=await SWIPL({arguments:['-q'],print:()=>{},printErr:()=>{}});
  const response=await fetch(new URL('original/48.pl',self.location.href));
  if(!response.ok)throw Error('The original Prolog source could not be loaded.');
  swipl.FS.writeFile('/project.pl',await response.text());
  const result=swipl.prolog.query("consult('/project.pl').").once();
  if(result?.error)throw Error(result.message);
  return swipl;
 })();
 return enginePromise;
}
self.onmessage=async event=>{
 const {id,config}=event.data;
 try{const [{runPlanner},swipl]=await Promise.all([import('./prolog.mjs'),engine()]);self.postMessage({id,result:runPlanner(swipl,config)});}
 catch(error){self.postMessage({id,error:error.message||'The Prolog engine could not load. Check your connection and retry.'});}
};
