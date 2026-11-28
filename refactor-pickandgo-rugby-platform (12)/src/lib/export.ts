import { zipSync, strToU8 } from "fflate";
import type { AppState } from "./types";

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function stateToJson(state: AppState): string {
  return JSON.stringify(state, null, 2);
}

export function downloadJsonBackup(state: AppState): void {
  downloadBlob(new Blob([stateToJson(state)], { type: "application/json" }), "Respaldo-PickandGo.json");
}

function safeJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026");
}

export function buildStandaloneHtml(state: AppState): string {
  const logo = state.settings.logo;
  const e = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] ?? c));
  const fixtureDate = (raw: string) => {
    const parsed = new Date(`${raw}T00:00:00`);
    return Number.isNaN(parsed.getTime()) ? raw : parsed.toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" });
  };
  const weeklyHtml = state.settings.weeklyTitle.trim()
    ? `<div class="wrap" style="padding-top:18px"><div class="panel" style="border-left:4px solid var(--gold);margin-bottom:0"><p class="section-kicker" style="margin-bottom:6px">Destacado de la semana</p><h3 style="margin:0 0 6px;color:var(--blue)">${e(state.settings.weeklyTitle)}</h3>${state.settings.weeklyText.trim() ? `<p class="muted" style="margin:0">${e(state.settings.weeklyText)}</p>` : ""}</div></div>`
    : "";
  const agendaHtml = state.agenda.length
    ? `<div class="wrap" style="padding-top:18px"><section class="panel" style="margin-bottom:0"><h2 style="margin-top:0">Agenda · Próxima fecha</h2>${[...state.agenda].sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`)).slice(0, 8).map((fixture) => `<p style="margin:10px 0;border-bottom:1px solid #e9eef5;padding-bottom:10px"><strong>${e(fixtureDate(fixture.date))}${fixture.time ? ` · ${e(fixture.time)}` : ""}</strong><br>${e(fixture.competition)}${fixture.round ? ` · ${e(fixture.round)}` : ""}${fixture.description ? `<br>${e(fixture.description)}` : ""}${fixture.venue ? `<br><span class="muted">Cancha: ${e(fixture.venue)}</span>` : ""}</p>`).join("")}</section></div>`
    : "";
  const igHandle = state.settings.instagramUrl
    ? `@${state.settings.instagramUrl.replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/\/.*$/, "") || "pickandgosantafe"}`
    : "@pickandgosantafe";
  const instagramHtml = state.settings.instagramUrl ? ` · <a href="${e(state.settings.instagramUrl)}" style="color:#d6ad48">Instagram (${e(igHandle)})</a>` : "";
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>PICKANDGO · Rugby, tablas, clubes y comunidad</title>
<style>
:root{--navy:#071a36;--blue:#102b52;--gold:#d6ad48;--light:#f6f8fb;--ink:#17243a;--muted:#687790;--line:#dce3ed}
*{box-sizing:border-box}body{margin:0;background:var(--light);color:var(--ink);font-family:Inter,"Plus Jakarta Sans",Arial,sans-serif;font-variant-numeric:tabular-nums;overflow-x:hidden}
h1,h2,h3,.display{font-family:Oswald,"Barlow Condensed","Arial Narrow",sans-serif;text-transform:uppercase;letter-spacing:.02em}
header{background:var(--navy);color:#fff;border-bottom:3px solid var(--gold)}.wrap{max-width:1180px;margin:auto;padding:0 24px}.top{display:flex;align-items:center;justify-content:space-between;gap:20px;padding:20px 0}.brand{display:flex;align-items:center;gap:14px;min-width:0}.brand img{width:64px;height:64px;object-fit:contain;background:#fff;border-radius:14px;padding:6px;border:2px solid var(--gold)}.brand strong{display:block;font-family:Oswald,"Arial Narrow",sans-serif;font-size:28px;letter-spacing:.08em}.brand small{display:block;color:#aebdd2;font-size:10px;letter-spacing:.18em;margin-top:3px}
.hero{background:linear-gradient(135deg,#071a36,#102b52);color:#fff;padding:64px 0 70px;position:relative;overflow:hidden}.hero:before{content:"";position:absolute;inset:0;opacity:.12;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120'%3E%3Cpath d='M0 120L120 0M-30 30L30 -30M90 150L150 90' stroke='%23d6ad48' stroke-width='2'/%3E%3Ccircle cx='60' cy='60' r='26' fill='none' stroke='%23ffffff' stroke-width='1'/%3E%3C/svg%3E")}.hero .wrap{position:relative}.hero h1{font-size:clamp(42px,8vw,80px);line-height:.98;margin:0 0 18px}.hero p{max-width:690px;color:#d7e1ee;font-size:18px;line-height:1.6}.badge{display:inline-block;border:1px solid var(--gold);color:var(--gold);padding:9px 16px;font-size:12px;letter-spacing:.18em;font-weight:700;margin-bottom:20px}
nav{background:#fff;border-bottom:1px solid var(--line);position:sticky;top:0;z-index:2}.tabs{display:flex;gap:4px;overflow-x:auto}.tab{border:0;background:transparent;padding:18px 20px;font:inherit;font-weight:700;color:var(--muted);cursor:pointer;border-bottom:3px solid transparent;white-space:nowrap}.tab.active{color:var(--blue);border-color:var(--gold)}
main{padding:40px 0 70px}.panel{background:#fff;border:1px solid var(--line);border-radius:16px;box-shadow:0 10px 30px rgba(7,26,54,.05);padding:24px;margin-bottom:24px}.panel h2{margin:0 0 8px;color:var(--blue)}.muted{color:var(--muted)}select,button{font:inherit}select{padding:10px 12px;border:1px solid var(--line);border-radius:9px;background:#fff;color:var(--ink);max-width:100%}.scroll{overflow-x:auto}table{width:100%;border-collapse:collapse;min-width:660px}th,td{padding:12px 10px;text-align:left;border-bottom:1px solid #e9eef5;font-size:14px}th{background:#f1f5fa;color:var(--blue);font-size:11px;letter-spacing:.08em;text-transform:uppercase}.num{text-align:center;font-variant-numeric:tabular-nums}.club{font-weight:700}.pos{font-family:Oswald,"Arial Narrow",sans-serif;font-size:18px;color:var(--blue)}.mark{display:inline-block;width:5px;height:22px;border-radius:3px;vertical-align:middle;margin-right:9px}.crest{width:38px;height:38px;object-fit:contain;vertical-align:middle;margin-right:10px}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:16px}.card{border:1px solid var(--line);border-radius:14px;padding:18px;background:#fff}.card img{width:100%;height:90px;object-fit:contain}.tag{display:inline-block;background:#eef3fa;color:var(--blue);border-radius:99px;padding:5px 10px;font-size:11px;font-weight:700;margin:3px}.empty{padding:24px;border:1px dashed var(--line);border-radius:12px;color:var(--muted);text-align:center}.sources a{color:var(--blue);word-break:break-word}.notice{background:#fff8e8;border:1px solid #ead8a5;border-radius:12px;padding:16px;color:#6b531d}footer{background:var(--navy);color:#fff;text-align:center;padding:32px 20px;border-top:3px solid var(--gold)}footer small{display:block;color:#aebdd2;margin-top:8px;letter-spacing:.1em}
@media(max-width:640px){.wrap{padding:0 16px}.top{align-items:flex-start}.brand strong{font-size:22px}.hero{padding:44px 0}.panel{padding:16px}.tab{padding:15px 14px}}
</style>
</head>
<body>
<header><div class="wrap top"><div class="brand">${logo ? `<img src="${logo}" alt="Logo PickandGo">` : ""}<div><strong>PICKANDGO</strong><small>RUGBY · TABLAS · CLUBES · COMUNIDAD</small></div></div></div></header>
<section class="hero"><div class="wrap"><span class="badge">JUVENILES + SUPERIOR</span><h1>El deporte se vive acá.</h1><p>Las posiciones, los clubes y quienes acompañan al rugby regional. Toda la comunidad PickandGo en un solo lugar.</p></div></section>
<nav><div class="wrap tabs"><button class="tab active" data-tab="tablas">Tablas</button><button class="tab" data-tab="clubes">Clubes</button><button class="tab" data-tab="auspiciantes">Auspiciantes</button><button class="tab" data-tab="comercial">Propuesta comercial</button></div></nav>
<main class="wrap">${weeklyHtml}${agendaHtml}<div id="content"></div></main>
<footer><div>PICKANDGO · Una comunidad que vive el deporte.${instagramHtml}</div><small>Juveniles y Superior</small></footer>
<script id="pgo-data" type="application/json">${safeJson(state)}</script>
<script>
(function(){
  var state=JSON.parse(document.getElementById('pgo-data').textContent);
  var content=document.getElementById('content');
  var esc=function(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})};
  var dash=function(v){return v==null?'—':String(v)};
  var color=function(pos,comp){var r=(comp.ranges||[]).find(function(x){return pos>=x.from&&pos<=x.to});if(r)return r.color;return pos<=comp.qualificationSpots?comp.qualificationColor:null};
  var sorted=function(rows,clubs,criteria){var names={};clubs.forEach(function(c){names[c.id]=c.name});return rows.slice().sort(function(a,b){var ar=a.manualRank>0?a.manualRank:1e9,br=b.manualRank>0?b.manualRank:1e9;if(ar!==br)return ar-br;for(var i=0;i<criteria.length;i++){var k=criteria[i],av=k==='name'?(names[a.clubId]||'').toLowerCase():k==='losses'?(a[k]==null?9999:-a[k]):(a[k]==null?-1:a[k]);var bv=k==='name'?(names[b.clubId]||'').toLowerCase():k==='losses'?(b[k]==null?9999:-b[k]):(b[k]==null?-1:b[k]);if(typeof av==='string'||typeof bv==='string'){var r=String(av).localeCompare(String(bv),'es');if(r)return r}else if(av!==bv)return bv-av}return (names[a.clubId]||'').localeCompare(names[b.clubId]||'','es')})};
  var clubName=function(id){var c=state.clubs.find(function(x){return x.id===id});return c?c.name:'Club pendiente'};
  var clubCrest=function(id){var c=state.clubs.find(function(x){return x.id===id});return c&&c.crest?'<img class="crest" src="'+c.crest+'" alt="">':''};
  function tablas(){var html='<section class="panel"><h2>Tablas de posiciones</h2><p class="muted">Datos oficiales pendientes de carga aparecen como “—”. No se muestran PF, PC ni diferencia.</p><select id="comp">'+state.competitions.map(function(c,i){return '<option value="'+i+'">'+esc(c.name)+'</option>'}).join('')+'</select><div id="tablas"></div></section><section class="panel sources"><h2>Fuentes y estado de datos</h2><div id="fuentes"></div></section>';content.innerHTML=html;document.getElementById('comp').onchange=draw;draw();function draw(){var c=state.competitions[Number(document.getElementById('comp').value)]||state.competitions[0];if(!c){document.getElementById('tablas').innerHTML='<div class="empty">No hay competiciones cargadas.</div>';return}var catOf=function(g){return (c.categories||[]).find(function(x){return x.id===g.categoryId})};var byCat={},catOrder=[];(c.groups||[]).forEach(function(g){var k=g.categoryId||'__none';if(!byCat[k]){byCat[k]=[];catOrder.push(k)}byCat[k].push(g)});catOrder.sort(function(a,b){var ca=(c.categories||[]).find(function(x){return x.id===a}),cb=(c.categories||[]).find(function(x){return x.id===b});return (ca?ca.order:9999)-(cb?cb.order:9999)});var tables=catOrder.map(function(k){var cat=(c.categories||[]).find(function(x){return x.id===k});var label=cat?('<h2 style="color:var(--blue);font-size:20px;letter-spacing:.12em;text-transform:uppercase;border-bottom:2px solid var(--gold);padding-bottom:8px;margin:26px 0 4px">'+esc(cat.name)+'</h2>'):'';return label+byCat[k].map(function(g){var rows=sorted(g.standings,state.clubs,c.tiebreakers||['points','wins','draws','name']);var body=rows.length?rows.map(function(r,i){var p=i+1,col=color(p,c);return '<tr><td class="club">'+clubCrest(r.clubId)+esc(clubName(r.clubId))+'<br><small class="muted">'+esc(r.category)+'</small></td><td class="pos">'+(col?'<span class="mark" style="background:'+col+'"></span>':'')+p+'</td><td class="num">'+dash(r.played)+'</td><td class="num">'+dash(r.wins)+'</td><td class="num">'+dash(r.draws)+'</td><td class="num">'+dash(r.losses)+'</td><td class="num"><strong>'+dash(r.points)+'</strong></td></tr>'}).join(''):'<tr><td colspan="7" class="muted">Pendiente de tabla oficial.</td></tr>';return '<h3>'+esc(g.name)+'</h3><div class="scroll"><table><thead><tr><th>Club</th><th>Posición</th><th class="num">PJ</th><th class="num">G</th><th class="num">E</th><th class="num">P</th><th class="num">PTOS</th></tr></thead><tbody>'+body+'</tbody></table></div><p class="muted">'+esc(c.dataStatus)+'</p>'}).join('')}).join('');document.getElementById('tablas').innerHTML=tables||'<div class="empty">Esta competición aún no tiene grupos.</div>';document.getElementById('fuentes').innerHTML='<p class="muted">'+esc(c.description)+'</p>'+(c.sources||[]).map(function(s){return '<p><a href="'+esc(s)+'" target="_blank" rel="noreferrer">'+esc(s)+'</a></p>'}).join('')}}
  function participations(id){var out=[];state.competitions.forEach(function(c){c.groups.forEach(function(g){g.standings.forEach(function(r){if(r.clubId===id)out.push({competition:c.name,category:r.category,group:g.name})})})});return out}
  function clubes(){var rows=state.clubs.map(function(c){var parts=participations(c.id),comps=[...new Set(parts.map(function(x){return x.competition}))],cats=[...new Set([].concat(c.categories||[],parts.map(function(x){return x.category})))].filter(Boolean);return '<tr><td class="club">'+esc(c.name)+'</td><td>'+(c.crest?'<img class="crest" src="'+c.crest+'" alt="">':'<span class="muted">Pendiente</span>')+'</td><td>'+(comps.length?comps.map(function(x){return '<span class="tag">'+esc(x)+'</span>'}).join(''):'<span class="muted">Pendiente</span>')+'</td><td>'+(cats.length?cats.map(function(x){return '<span class="tag">'+esc(x)+'</span>'}).join(''):'<span class="muted">Pendiente</span>')+'</td><td>'+(esc(c.city)||'<span class="muted">Pendiente</span>')+'</td><td>'+(esc(c.venue)||'<span class="muted">Pendiente</span>')+'</td></tr>'}).join('');content.innerHTML='<section class="panel"><h2>Clubes</h2><div class="scroll"><table><thead><tr><th>Club</th><th>Escudo</th><th>Competición o competiciones</th><th>Categoría</th><th>Ciudad</th><th>Cancha</th></tr></thead><tbody>'+rows+'</tbody></table></div></section>'}
  function auspiciantes(){var list=state.sponsors.filter(function(s){return s.active!==false});content.innerHTML='<section class="panel"><h2>Auspiciantes</h2>'+(list.length?'<div class="grid">'+list.map(function(s){return '<article class="card">'+(s.logo?'<img src="'+s.logo+'" alt="Logo de '+esc(s.name)+'">':'')+'<h3>'+esc(s.name)+'</h3><p class="muted">'+esc(s.description)+'</p><p><span class="tag">'+esc(s.plan||'Información pendiente')+'</span></p>'+(s.website?'<a href="'+esc(s.website)+'" target="_blank" rel="noreferrer">Visitar sitio</a>':'')+'</article>'}).join('')+'</div>':'<div class="empty">Todavía no hay marcas cargadas.</div>')+'</section>'}
  function comercial(){var co=state.commercial;var plans=(co.plans||[]).map(function(p){var price=function(v){return v==null?'Importe pendiente de validación':new Intl.NumberFormat('es-AR',{style:'currency',currency:p.currency||'ARS',maximumFractionDigits:0}).format(v)};return '<article class="card"><h3>'+esc(p.name)+'</h3><p><strong>Valor de lista:</strong> '+price(p.listPrice)+'</p><p><strong>Valor promocional:</strong> '+price(p.promoPrice)+'</p><p><strong>Duración:</strong> '+esc(p.durationMonths)+' meses corridos como mínimo</p><p><strong>Frecuencia de historias:</strong> '+(p.publicationFrequencyDays?('cada '+esc(p.publicationFrequencyDays)+' días'):'Pendiente')+'</p><p class="muted">La frecuencia de publicaciones es independiente de la duración del contrato.</p>'+(p.benefits||[]).map(function(b){return '<span class="tag">'+esc(b)+'</span>'}).join('')+'</article>'}).join('');content.innerHTML='<section class="panel"><h2>Sumá tu marca a PickandGo</h2><p>Propuesta abierta a cualquier marca. Descuento promocional: <strong>'+esc(co.discountPercent)+'%</strong>. Mínimo de contratación: <strong>'+esc(co.minimumMonths)+' meses corridos</strong>.</p><div class="notice">'+esc(co.priceStatus)+'</div><div class="grid" style="margin-top:18px">'+plans+'</div><h3 style="margin-top:24px">Condiciones comerciales</h3><ul>'+(co.conditions||[]).map(function(c){return '<li>'+esc(c)+'</li>'}).join('')+'</ul><p class="muted">'+esc(co.contact)+'</p></section>'}
  var render={tablas:tablas,clubes:clubes,auspiciantes:auspiciantes,comercial:comercial};document.querySelectorAll('.tab').forEach(function(btn){btn.onclick=function(){document.querySelectorAll('.tab').forEach(function(b){b.classList.remove('active')});btn.classList.add('active');render[btn.dataset.tab]()}});render.tabla=tablas;tablas();
})();
</script>
</body>
</html>`;
}

export function downloadStandaloneHtml(state: AppState): void {
  downloadBlob(new Blob([buildStandaloneHtml(state)], { type: "text/html;charset=utf-8" }), "PickandGo.html");
}

export function downloadZip(state: AppState): void {
  const html = buildStandaloneHtml(state);
  const readme = [
    "PICKANDGO — Entrega autocontenida",
    "",
    "PickandGo.html: resumen público completo con datos incrustados y sin dependencias externas.",
    "Respaldo-PickandGo.json: estadoEditable para importar en la plataforma.",
    "",
    "Nota: el archivo de logo y el documento de la propuesta comercial no estaban disponibles en el material recibido.",
    "Los importes y beneficios no verificados se muestran como pendientes; no se inventaron cifras.",
  ].join("\n");
  const zipped = zipSync({
    "PickandGo.html": strToU8(html),
    "Respaldo-PickandGo.json": strToU8(stateToJson(state)),
    "LEEME.txt": strToU8(readme),
  });
  const bytes = new Uint8Array(zipped);
  downloadBlob(new Blob([bytes], { type: "application/zip" }), "PickandGo-Entrega.zip");
}
