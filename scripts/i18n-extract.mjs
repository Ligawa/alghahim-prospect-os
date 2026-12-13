// Phase-2 extraction: every user-visible string in app/ + components/ TSX
// (JSX text, rendered string literals/ternaries, placeholder/title/aria
// attributes, label/title/description props, toast/error messages) ->
// messages/phase2/en.json. Translators fill messages/phase2/<locale>.json
// as {english: translation}; components/site-translator.tsx applies them
// site-wide at runtime. Re-run after adding UI text: node scripts/i18n-extract.mjs
// then add the new keys to every locale (tests/i18n.test.ts enforces parity).
import ts from 'typescript'
import {readdirSync,statSync,readFileSync,writeFileSync} from 'node:fs'; import {join} from 'node:path'
const root=process.cwd()
const walk=d=>readdirSync(join(root,d)).flatMap(f=>{const p=join(d,f);return statSync(join(root,p)).isDirectory()?walk(p):p.endsWith('.tsx')?[p]:[]})
const LIB_FILES=['lib/billing-plans.ts','lib/shell-navigation.ts','lib/dashboard-widgets.ts','lib/onboarding-checklist.ts','lib/marketing.ts','lib/currency.ts','lib/deals.ts','lib/lead-outcomes.ts','lib/entitlements.ts','lib/meetings.ts','lib/forms.ts','lib/workflows.ts']
const files=[...walk('app'),...walk('components'),...LIB_FILES]
const strings=new Map() // text -> Set files
const add=(raw,file)=>{ if(!raw) return; const t=raw.replace(/\s+/g,' ').trim(); if(t.length<2||t.length>600) return; if(!/[A-Za-z]/.test(t)) return; if(/^(https?:|mailto:|tel:|\/|#|[\w.-]+@)/.test(t)) return; if(/^[a-z0-9_.\/-]+$/.test(t)&&!t.includes(' ')) return; // ids/classes/keys
 if(/(^|\s)(bg-|text-|border|rounded|px-|py-|flex|grid|w-|h-|mt-|mb-|gap-|items-|justify-|font-|hover:|dark:|sm:|md:|lg:|shadow|opacity-|ring-|space-|col-|row-)/.test(t)&&!/[.!?]$/.test(t)) return;
 if(/^[&?=%]/.test(t)||t==='Acme Outreach') return;
 if(!strings.has(t)) strings.set(t,new Set()); strings.get(t).add(file)}
const ATTRS=new Set(['placeholder','title','aria-label','alt','label','heading','description','subtitle','emptyMessage','helperText','tooltip'])
const PROPS=new Set(['label','title','description','heading','subtitle','placeholder','name','text','message','emptyMessage','helperText','question','answer','feature','plan','cta','badge','caption','tagline','detail','hint','unit'])
for(const file of files){
 const src=readFileSync(join(root,file),'utf8')
 const sf=ts.createSourceFile(file,src,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX)
 const visit=(node,parent)=>{
  if(ts.isJsxText(node)) add(node.text,file)
  else if((ts.isStringLiteral(node)||ts.isNoSubstitutionTemplateLiteral(node))){
    const p=parent
    if(p&&ts.isJsxAttribute(p)&&ATTRS.has(p.name.text)) add(node.text,file)
    else if(p&&ts.isPropertyAssignment(p)&&PROPS.has(p.name.getText(sf).replace(/['"]/g,''))) add(node.text,file)
    else if(p&&ts.isJsxExpression(p)) add(node.text,file) // {'...'} rendered
    else if(p&&(ts.isConditionalExpression(p)||ts.isBinaryExpression(p))){ /* check ancestor jsx handled below via flag */ }
    else if(p&&ts.isCallExpression(p)&&/setError|setMessage|setNotice|toast|alert|confirm/.test(p.expression.getText(sf))) add(node.text,file)
    else if(p&&ts.isArrayLiteralExpression(p)) add(node.text,file) // option/label arrays - filtered by add()
  }
  // template literals with expressions: collect static chunks as fragments
  else if(ts.isTemplateExpression(node)&&parent&&ts.isJsxExpression(parent)){
    add(node.head.text,file); node.templateSpans.forEach(s=>add(s.literal.text,file))
  }
  node.forEachChild(c=>visit(c,node))
 }
 visit(sf,null)
 // second pass: string literals anywhere inside a JsxExpression (ternaries etc)
 const visit2=(node,inJsx)=>{
   if(ts.isJsxAttribute(node)&&!ATTRS.has(node.name.text)) return
   const now=inJsx||ts.isJsxExpression(node)
   if(now&&(ts.isStringLiteral(node)||ts.isNoSubstitutionTemplateLiteral(node))) add(node.text,file)
   node.forEachChild(c=>visit2(c,now))
 }
 visit2(sf,false)
}
const arr=[...strings.entries()].map(([text,fs])=>({text,files:[...fs]})).sort((a,b)=>a.text.localeCompare(b.text))
import {mkdirSync} from 'node:fs'; mkdirSync('messages/phase2',{recursive:true}); writeFileSync('messages/phase2/en.json',JSON.stringify(arr.map(x=>x.text),null,1)+'\n')
console.log('files',files.length,'unique strings',arr.length,'total occurrences files',arr.reduce((n,x)=>n+x.files.length,0))
console.log(arr.slice(0,40).map(x=>x.text).join('\n'))
