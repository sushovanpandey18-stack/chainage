/* Council road importer: parse -> filter -> chain by Road Name + LGA -> cumulative chainage -> 0.05 deg tiles */
const rad=Math.PI/180,R=6371008.8,TS=.05,PAD=.0004;
const hav=(a,b,c,d)=>{const u=Math.sin((c-a)*rad/2),v=Math.sin((d-b)*rad/2);return 2*R*Math.asin(Math.sqrt(u*u+Math.cos(a*rad)*Math.cos(c*rad)*v*v))};
const NAME=['road_name','roadname','name','street_name','streetname','street','full_name','rd_name','road'],
LGA=['lga','lga_name','lganame','council','council_name','local_government','lga_name_','lga_namea'],
CLS=['road_type','roadtype','class','road_class','roadclass','road_hierarchy','hierarchy','function','type','category','feat_type','rd_type','road_func','road_use'],
BADC=/track|trail|walk|path|4wd|4x4|driveway|bikeway|cycle|ferry|beach|pedestrian|footway|stair|unformed/i,
BADN=/\b(track|trail|footpath|walkway|bikeway)\b/i,NONAME=/^(unnamed|unknown|no name|null|n\/a|-|none)$/i;
const low=p=>{const q={};for(const k in p)q[k.toLowerCase()]=p[k];return q};
const pick=(q,l)=>{for(const k of l){const v=q[k];if(v!=null){const s=String(v).trim();if(s&&s!=='null')return s}}return''};
const csvSplit=l=>{const o=[];let c='',q=false;for(let i=0;i<l.length;i++){const ch=l[i];if(q){if(ch==='"'&&l[i+1]==='"'){c+='"';i++}else if(ch==='"')q=false;else c+=ch}else if(ch==='"')q=true;else if(ch===','){o.push(c);c=''}else c+=ch}o.push(c);return o};
const wktLines=w=>{const m=w.indexOf('(');if(m<0)return[];const multi=/^\s*MULTI/i.test(w),inner=multi?w.slice(w.indexOf('((')+2,w.lastIndexOf('))')).split(/\)\s*,\s*\(/):[w.slice(m+1,w.lastIndexOf(')'))];return inner.map(s=>s.split(',').map(t=>t.trim().split(/\s+/).slice(0,2).map(Number)))};
let ITEMS=[];
function* rows(txt,fname){
 if(/\.(geo)?json$/i.test(fname)||txt.trimStart()[0]==='{'){const o=JSON.parse(txt);for(const f of o.features||[o]){const g=f.geometry;if(!g)continue;const L=g.type==='LineString'?[g.coordinates]:g.type==='MultiLineString'?g.coordinates:[];yield[f.properties||{},L]}}
 else{const ls=txt.split(/\r?\n/).filter(x=>x.trim()),h=csvSplit(ls[0]).map(x=>x.trim().toLowerCase()),gi=h.findIndex(x=>['wkt','geometry','the_geom','shape','geom'].includes(x));
  if(gi<0)throw Error('CSV needs a geometry column holding WKT LINESTRING / MULTILINESTRING (or use GeoJSON).');
  for(const l of ls.slice(1)){const c=csvSplit(l),p={};h.forEach((k,i)=>p[k]=c[i]);if(c[gi])yield[p,wktLines(c[gi])]}}}
function scan(txt,fname){ITEMS=[];const lg={};let skipped=0,fields=null;
 for(const[p,L]of rows(txt,fname)){const q=low(p);fields=fields||Object.keys(q);const name=pick(q,NAME),cls=pick(q,CLS);
  if(!name||NONAME.test(name)||BADN.test(name)||BADC.test(cls)||!L.length){skipped++;continue}
  const lga=pick(q,LGA)||'Unknown LGA';
  for(const ln of L){if(ln.length<2)continue;if(ln.some(c=>Math.abs(c[0])>180||Math.abs(c[1])>90))throw Error('Coordinates are not longitude/latitude. Export as GDA94/GDA2020 or WGS84 geographic.');ITEMS.push({name,lga,ln})}
  lg[lga]=(lg[lga]||0)+1}
 return{scan:true,lgas:lg,total:ITEMS.length,skipped,fields:fields||[]}}
function chain(group){const out=[],near=(a,b)=>hav(a[1],a[0],b[1],b[0])<8;let un=group.slice();
 while(un.length){let si=0,found=false;
  for(let i=0;i<un.length&&!found;i++){const L=un[i];for(const e of[L[0],L[L.length-1]])if(!un.some((M,j)=>j!==i&&(near(e,M[0])||near(e,M[M.length-1])))){si=i;found=true;if(e!==L[0])un[i]=L.slice().reverse();break}}
  let path=un.splice(si,1)[0].slice();
  for(;;){const end=path[path.length-1];let bi=-1,bd=8,rev=false;
   un.forEach((M,j)=>{const a=hav(end[1],end[0],M[0][1],M[0][0]),b=hav(end[1],end[0],M[M.length-1][1],M[M.length-1][0]);if(a<bd){bd=a;bi=j;rev=false}if(b<bd){bd=b;bi=j;rev=true}});
   if(bi<0)break;let M=un.splice(bi,1)[0];if(rev)M=M.slice().reverse();path=path.concat(M)}
  out.push(path)}return out}
function run(lgas,base){const want=lgas&&new Set(lgas),G=new Map;
 for(const it of ITEMS){if(want&&!want.has(it.lga))continue;const k=it.lga+'\u0001'+it.name;(G.get(k)||G.set(k,[]).get(k)).push(it.ln)}
 const roads=[],tiles={};let id=base,n=0;
 for(const[k,g]of G){const[lga,name]=k.split('\u0001'),parts=chain(g).map(p=>{let c=0;const cum=[0];for(let i=1;i<p.length;i++){c+=hav(p[i-1][1],p[i-1][0],p[i][1],p[i][0]);cum.push(c)}return{p,cum,len:c}}).filter(x=>x.len>1).sort((a,b)=>b.len-a.len);
  parts.forEach((x,pi)=>{const rid=id++;roads.push({id:rid,name,lga,part:parts.length>1?pi+1:0,len:Math.round(x.len)});
   for(let i=0;i<x.p.length-1;i++){const a=x.p[i],b=x.p[i+1];if(x.cum[i+1]-x.cum[i]<.05)continue;
    const s=[rid,+x.cum[i].toFixed(1),+a[1].toFixed(6),+a[0].toFixed(6),+b[1].toFixed(6),+b[0].toFixed(6)],
    x0=Math.floor((Math.min(a[0],b[0])-PAD)/TS),x1=Math.floor((Math.max(a[0],b[0])+PAD)/TS),y0=Math.floor((Math.min(a[1],b[1])-PAD)/TS),y1=Math.floor((Math.max(a[1],b[1])+PAD)/TS);
    for(let X=x0;X<=x1;X++)for(let Y=y0;Y<=y1;Y++){const t=lga+'|'+X+','+Y;(tiles[t]||(tiles[t]=[])).push(s)}}});
  if(++n%100===0)postMessage({p:n/G.size,msg:'Chaining roads '+n+' / '+G.size})}
 return{done:true,roads,tiles}}
onmessage=async e=>{const m=e.data;try{
 if(m.cmd==='scan'){postMessage({p:.02,msg:'Reading file…'});const t=await m.file.text();postMessage({p:.2,msg:'Filtering roads…'});postMessage(scan(t,m.file.name))}
 else if(m.cmd==='run')postMessage(run(m.lgas,m.base))}
 catch(x){postMessage({err:x.message})}};
