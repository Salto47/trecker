"use strict";

const STORAGE_KEY = "ritm_habits_v1";
const VIEW_KEY = "ritm_view_v1";
const COLORS = ["#ff4d4f","#ffa600","#ffd60a","#22c55e","#00c2d1","#1769d2","#e040fb","#7c3aed"];
const MONTHS = ["Январь","Февраль","Март","Апрель","Май","Июнь","Июль","Август","Сентябрь","Октябрь","Ноябрь","Декабрь"];
const DOW = ["Пн","Вт","Ср","Чт","Пт","Сб","Вс"];
const FILTERS = [["all","Все"],["active","В работе"],["done","Выполнены"],["neglected","Запущенные"]];

const $ = id => document.getElementById(id);
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

/* ---------- даты ---------- */
function dateKey(d){
  return d.getFullYear() + "-" + String(d.getMonth()+1).padStart(2,"0") + "-" + String(d.getDate()).padStart(2,"0");
}
function parseKey(k){
  const p = String(k).trim().split("-").map(Number);
  return new Date(p[0], p[1]-1, p[2]);
}
function validKey(k){ return /^\d{4}-\d{2}-\d{2}$/.test(String(k)) && !isNaN(parseKey(k)); }
function todayKey(){ return dateKey(new Date()); }
function shiftKey(k,n){ const d = parseKey(k); d.setDate(d.getDate()+n); return dateKey(d); }
function ruShort(k){ return parseKey(k).toLocaleDateString("ru-RU",{day:"numeric",month:"long"}); }
function ruFull(k){ return parseKey(k).toLocaleDateString("ru-RU",{day:"numeric",month:"long",year:"numeric"}); }
function dayDiff(a,b){ return Math.round((parseKey(a)-parseKey(b))/86400000); }
function uid(){ return (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : "h"+Date.now()+Math.random().toString(36).slice(2,7); }
function esc(s){
  return String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
function clamp(n,a,b){ return Math.min(b, Math.max(a, n)); }
function inkFor(hex){
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if(!m) return "#ffffff";
  const v = parseInt(m[1],16);
  const lum = 0.299*((v>>16)&255) + 0.587*((v>>8)&255) + 0.114*(v&255);
  return lum > 155 ? "#173d70" : "#ffffff";
}

/* ---------- состояние ---------- */
let habits = loadHabits();
let editingId = null;
let selectedColor = COLORS[0];
let selectedDate = todayKey();
let calDate = new Date(); calDate.setDate(1);
let mcalDate = new Date(); mcalDate.setDate(1);
let mcalSelected = todayKey();
let dragId = null;
let lastFocus = null;
const seenIds = new Set();
let view = loadView();

function loadView(){
  try{
    const v = JSON.parse(localStorage.getItem(VIEW_KEY));
    if(v && typeof v === "object"){
      return {
        q: String(v.q || ""),
        sort: ["manual","name","progress","streak"].includes(v.sort) ? v.sort : "manual",
        filter: ["all","active","done","neglected"].includes(v.filter) ? v.filter : "all"
      };
    }
  }catch(e){}
  return { q:"", sort:"manual", filter:"all" };
}
function saveView(){ localStorage.setItem(VIEW_KEY, JSON.stringify(view)); }

function cleanRecords(rec){
  const out = {};
  if(rec && typeof rec === "object"){
    for(const k in rec){
      const n = Number(rec[k]);
      const key = String(k).trim();
      if(Number.isFinite(n) && n > 0 && validKey(key)) out[key] = Math.floor(n);
    }
  }
  return out;
}
function loadHabits(){
  const raw = localStorage.getItem(STORAGE_KEY);
  if(raw === null){
    const seeded = seedHabits();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded));
    return seeded;
  }
  try{
    const arr = JSON.parse(raw);
    if(!Array.isArray(arr)) return [];
    return arr.map(h => ({
      id: String(h.id || uid()),
      name: String(h.name || "Без названия").trim().slice(0,60) || "Без названия",
      target: clamp(parseInt(h.target,10) || 1, 1, 999),
      color: /^#[0-9a-f]{6}$/i.test(String(h.color||"").trim()) ? String(h.color).trim() : COLORS[0],
      createdAt: validKey(h.createdAt) ? String(h.createdAt).trim() : todayKey(),
      records: cleanRecords(h.records)
    }));
  }catch(e){ return []; }
}
function seedHabits(){
  const t = todayKey();
  const rel = n => shiftKey(t,-n);
  const mk = (name,target,color,ago,fn,todayCount) => {
    const records = {};
    for(let i = ago; i >= 1; i--){
      const v = fn(i);
      if(v > 0) records[rel(i)] = Math.min(v,target);
    }
    if(todayCount > 0) records[t] = Math.min(todayCount,target);
    return { id: uid(), name, target, color, createdAt: rel(ago), records };
  };
  return [
    mk("Зарядка 10 минут", 1, "#22c55e", 24, i => i <= 6 ? 1 : (i % 4 === 0 ? 0 : 1), 0),
    mk("Читать 20 страниц", 1, "#7c3aed", 18, i => i <= 3 ? 1 : (i % 3 === 0 ? 0 : 1), 0),
    mk("Пить воду", 8, "#00c2d1", 12, i => 8 - (i % 3) * 2, 3),
    mk("Английский 15 минут", 1, "#ffa600", 9, i => i >= 5 ? 1 : 0, 0)
  ];
}
function save(){ localStorage.setItem(STORAGE_KEY, JSON.stringify(habits)); }

/* ---------- статистика ---------- */
function countFor(h,key){ return Number((h.records || {})[key] || 0); }
function isComplete(h,key){ return countFor(h,key) >= h.target; }
function pctOf(h,key){ return Math.min(100, Math.round(countFor(h,key) / h.target * 100)); }
function totalMarks(h){ return Object.values(h.records || {}).reduce((a,n) => a + n, 0); }
function lastActivity(h){
  const keys = Object.keys(h.records || {}).filter(k => countFor(h,k) > 0).sort();
  return keys.length ? keys[keys.length-1] : null;
}
function streak(h){
  const today = todayKey();
  if(h.createdAt > today) return 0;
  let cursor = parseKey(today);
  if(!isComplete(h, dateKey(cursor))) cursor.setDate(cursor.getDate()-1);
  let n = 0;
  while(dateKey(cursor) >= h.createdAt && isComplete(h, dateKey(cursor))){
    n++;
    cursor.setDate(cursor.getDate()-1);
  }
  return n;
}
function weekRate(h){
  const now = new Date();
  const dow = (now.getDay()+6) % 7;
  const monday = new Date(now); monday.setDate(now.getDate()-dow);
  const start = parseKey(h.createdAt);
  const eff = start > monday ? start : monday;
  const today = parseKey(todayKey());
  if(eff > today) return 0;
  const passed = Math.round((today - eff)/86400000) + 1;
  let completed = 0;
  for(let i = 0; i < passed; i++){
    const d = new Date(eff); d.setDate(eff.getDate()+i);
    if(isComplete(h, dateKey(d))) completed++;
  }
  return Math.round(completed / passed * 100);
}
function neglected(h){
  const today = todayKey();
  if(h.createdAt > today) return false;
  const ref = lastActivity(h) || h.createdAt;
  return dayDiff(today, ref) >= 3;
}

/* ---------- выбор дня ---------- */
function selectDate(key){
  if(!validKey(key)) return;
  selectedDate = key;
  const d = parseKey(key);
  calDate = new Date(d.getFullYear(), d.getMonth(), 1);
  render();
}

/* ---------- фильтрация / сортировка ---------- */
function visibleHabits(){
  let arr = habits.filter(h => h.name.toLowerCase().includes(view.q.trim().toLowerCase()));
  if(view.filter === "active") arr = arr.filter(h => !isComplete(h, selectedDate));
  else if(view.filter === "done") arr = arr.filter(h => isComplete(h, selectedDate));
  else if(view.filter === "neglected") arr = arr.filter(h => neglected(h));
  if(view.sort === "name") arr = [...arr].sort((a,b) => a.name.localeCompare(b.name,"ru"));
  else if(view.sort === "progress") arr = [...arr].sort((a,b) => pctOf(b,selectedDate) - pctOf(a,selectedDate));
  else if(view.sort === "streak") arr = [...arr].sort((a,b) => streak(b) - streak(a));
  return arr;
}

/* ---------- анимация чисел ---------- */
function tween(el,to){
  const from = el._v || 0;
  el._v = to;
  if(reduced || from === to){ el.textContent = to; return; }
  cancelAnimationFrame(el._raf);
  const t0 = performance.now(), dur = 420;
  const step = t => {
    const p = Math.min(1,(t-t0)/dur);
    const e = 1 - Math.pow(1-p,3);
    el.textContent = Math.round(from + (to-from)*e);
    if(p < 1) el._raf = requestAnimationFrame(step);
  };
  el._raf = requestAnimationFrame(step);
}

/* ---------- рендер ---------- */
function render(){
  const today = todayKey();
  const targetSum = habits.reduce((a,h) => a + h.target, 0);
  const doneSum = habits.reduce((a,h) => a + Math.min(countFor(h,today), h.target), 0);
  tween($("totalHabits"), habits.length);
  tween($("doneToday"), targetSum ? Math.round(doneSum/targetSum*100) : 0);
  tween($("checksToday"), doneSum);
  $("dayPicker").value = selectedDate;
  $("listTitle").textContent = selectedDate === today ? "На сегодня" : "За " + ruShort(selectedDate);
  $("calSelectedLabel").textContent = ruFull(selectedDate) + (selectedDate === today ? " (сегодня)" : "");
  if($("searchInput").value !== view.q) $("searchInput").value = view.q;
  $("sortSelect").value = view.sort;
  renderChips();

  const openIds = new Set(
    Array.from(document.querySelectorAll("#habitList details[open]")).map(d => d.dataset.id)
  );
  const list = visibleHabits();
  $("habitList").innerHTML = list.map((h,i) => cardHTML(h, openIds, i)).join("");
  $("emptyState").classList.toggle("hidden", habits.length !== 0);
  $("noResults").classList.toggle("hidden", !(habits.length > 0 && list.length === 0));
  $("habitList").classList.toggle("hidden", list.length === 0);
  list.forEach(h => seenIds.add(h.id));
  if(!$("calendarView").classList.contains("hidden")) renderCalendar();
}

function renderChips(){
  const counts = {
    all: habits.length,
    active: habits.filter(h => !isComplete(h, selectedDate)).length,
    done: habits.filter(h => isComplete(h, selectedDate)).length,
    neglected: habits.filter(h => neglected(h)).length
  };
  $("filterChips").innerHTML = FILTERS.map(([k,l]) =>
    `<button type="button" class="chip ${view.filter === k ? "active" : ""}" data-filter="${k}">${l}<span class="chip-count">${counts[k]}</span></button>`
  ).join("");
}

function cardHTML(h, openIds, i){
  const today = todayKey();
  const count = countFor(h, selectedDate);
  const pct = pctOf(h, selectedDate);
  const s = streak(h);
  const full = count >= h.target;
  const future = h.createdAt > today;
  const dateLabel = selectedDate === today ? "сегодня" : ruShort(selectedDate);
  const enter = seenIds.has(h.id) ? "" : " enter";
  const draggable = view.sort === "manual";
  const startLabel = h.createdAt === today ? "сегодня" : ruShort(h.createdAt);
  return `
  <article class="habit-card${enter}" style="--i:${i}" data-id="${esc(h.id)}" ${draggable ? 'draggable="true"' : ""}>
    <div class="habit-top">
      ${draggable ? '<span class="drag-grip" title="Перетащи, чтобы изменить порядок">⠿</span>' : ""}
      <div class="habit-color" style="background:${h.color}"></div>
      <div class="habit-main">
        <div class="habit-name">${esc(h.name)}</div>
        <div class="habit-target">Цель: ${h.target} в день · Старт: ${startLabel}</div>
        ${future ? `<span class="future-badge">СТАРТУЕТ ${ruShort(h.createdAt).toUpperCase()}</span>` : (neglected(h) ? '<span class="neglected">ЗАПУЩЕНА</span>' : "")}
      </div>
      <div class="habit-actions">
        <button class="icon-btn" type="button" title="Редактировать" data-edit="${esc(h.id)}">✎</button>
        <button class="icon-btn" type="button" title="Удалить" data-delete="${esc(h.id)}">×</button>
      </div>
    </div>
    <div class="progress-line">
      <span>Прогресс за ${dateLabel}</span>
      <strong>${count} / ${h.target}</strong>
    </div>
    <div class="progress-track"><div class="progress-fill${full ? " full" : ""}" style="width:${pct}%;background:${h.color}"></div></div>
    <div class="card-bottom">
      <span class="streak">Серия: <strong>${s} дн.</strong> · Неделя: <strong>${weekRate(h)}%</strong></span>
      <div class="mark-group">
        <button class="minus-btn" type="button" data-minus="${esc(h.id)}" ${count <= 0 ? "disabled" : ""} title="Убрать одну отметку">−1</button>
        <button class="plus-btn" type="button" data-plus="${esc(h.id)}" ${full ? "disabled" : ""}>${full ? "✓ Выполнено" : "＋1 Отметить"}</button>
      </div>
    </div>
    <details class="details" data-id="${esc(h.id)}" ${openIds.has(h.id) ? "open" : ""}>
      <summary>Статистика и календарь</summary>
      <div class="detail-grid">
        <div class="stat-mini"><span>Серия дней</span><strong>${s} дн.</strong></div>
        <div class="stat-mini"><span>Выполнение за неделю</span><strong>${weekRate(h)}%</strong></div>
        <div class="stat-mini"><span>Дата старта</span><strong>${startLabel}</strong></div>
        <div class="stat-mini"><span>Всего отметок</span><strong>${totalMarks(h)}</strong></div>
      </div>
      <div class="week-note">Процент за неделю: полностью выполненные дни с понедельника (или с даты старта) по сегодня ÷ количество прошедших дней × 100%.</div>
      <div class="calendar-title">Календарь — ${MONTHS[calDate.getMonth()]} ${calDate.getFullYear()}</div>
      ${miniCalendarHTML(h)}
      <div class="detail-actions">
        <button class="secondary-btn" type="button" data-reset="${esc(h.id)}">Сбросить ${dateLabel}</button>
      </div>
    </details>
  </article>`;
}

function miniCalendarHTML(h){
  const y = calDate.getFullYear(), m = calDate.getMonth();
  const days = new Date(y, m+1, 0).getDate();
  const offset = (new Date(y,m,1).getDay()+6) % 7;
  const today = todayKey();
  let html = DOW.map(x => `<div class="cal-head">${x}</div>`).join("");
  for(let i = 0; i < offset; i++) html += '<div class="cal-day blank"></div>';
  for(let d = 1; d <= days; d++){
    const key = dateKey(new Date(y,m,d));
    const c = countFor(h,key);
    const pre = key < h.createdAt;
    let cls = "cal-day";
    if(c > 0) cls += " marked";
    if(pre) cls += " pre-start";
    if(key === today) cls += " today";
    if(key === selectedDate) cls += " picked";
    const style = c > 0 ? `background:${h.color};color:${inkFor(h.color)};${isComplete(h,key) ? "" : "opacity:.55;"}` : "";
    const tip = pre ? `${d} — до даты старта` : `${c} из ${h.target}`;
    html += `<div class="${cls}" style="${style}" data-day="${key}" title="${tip}">${d}</div>`;
  }
  return `<div class="calendar">${html}</div>`;
}

/* ---------- большой календарь ---------- */
function toggleCalendar(){
  const v = $("calendarView");
  v.classList.toggle("hidden");
  const open = !v.classList.contains("hidden");
  $("toggleCalendarBtn").innerHTML = open ? "✕ Скрыть календарь" : "🗓 Календарь";
  if(open){ renderCalendar(); v.scrollIntoView({behavior: reduced ? "auto" : "smooth", block: "start"}); }
}
function changeCalMonth(n){ calDate.setMonth(calDate.getMonth()+n); render(); }
function goCalToday(){ const n = new Date(); calDate = new Date(n.getFullYear(), n.getMonth(), 1); render(); }

function renderCalendar(){
  const y = calDate.getFullYear(), m = calDate.getMonth();
  const days = new Date(y, m+1, 0).getDate();
  const offset = (new Date(y,m,1).getDay()+6) % 7;
  const today = todayKey();
  $("calMonthTitle").textContent = MONTHS[m] + " " + y;
  $("calLegend").innerHTML = habits.length
    ? habits.map(h => `<span class="cal-legend-item"><span class="cal-legend-dot" style="background:${h.color}"></span>${esc(h.name)}</span>`).join("")
    : '<span>Добавь привычки — здесь появится цветовая легенда.</span>';
  let html = "";
  for(let i = 0; i < offset; i++) html += '<div class="cal-big-day blank"></div>';
  for(let d = 1; d <= days; d++){
    const key = dateKey(new Date(y,m,d));
    const marked = habits.filter(h => countFor(h,key) > 0);
    const full = habits.filter(h => isComplete(h,key));
    let cls = "cal-big-day";
    if(key === today) cls += " today";
    if(key === selectedDate) cls += " picked";
    let style = "", dots = "";
    if(marked.length){
      cls += " has-habits";
      const main = full[0] || marked[0];
      style = `background:${main.color};border-color:${main.color};color:${inkFor(main.color)};`;
      dots = '<div class="dots">' + marked.map(h =>
        `<span class="dot" style="background:${h.color}" title="${esc(h.name)}"></span>`).join("") + '</div>';
    }
    const tip = marked.length ? marked.map(h => h.name + ": " + countFor(h,key) + "/" + h.target).join(" · ") : "нет отметок";
    html += `<div class="${cls}" style="${style}" data-day="${key}" title="${key} — ${esc(tip)}"><span>${d}</span>${dots}</div>`;
  }
  $("calBigGrid").innerHTML = html;
  $("calStatsList").innerHTML = habits.length ? habits.map(h => `
    <div class="cal-stat-row" style="--row-color:${h.color}">
      <div class="cal-stat-top">
        <div class="cal-stat-name">${esc(h.name)}</div>
        ${neglected(h) ? '<span class="cal-stat-badge">ЗАПУЩЕНА</span>' : `<span class="cal-stat-start">с ${ruShort(h.createdAt)}</span>`}
      </div>
      <div class="cal-stat-grid">
        <div class="cal-stat-mini"><span>Серия дней</span><strong>${streak(h)} дн.</strong></div>
        <div class="cal-stat-mini"><span>Неделя</span><strong>${weekRate(h)}%</strong></div>
        <div class="cal-stat-mini"><span>За выбранный день</span><strong>${countFor(h,selectedDate)} / ${h.target}</strong></div>
        <div class="cal-stat-mini"><span>Цель в день</span><strong>${h.target}</strong></div>
      </div>
    </div>`).join("")
    : '<div class="week-note">Пока нет привычек для статистики.</div>';
}

/* ---------- отметки ---------- */
function focusMark(id){
  const plus = document.querySelector(`[data-plus="${id}"]`);
  const minus = document.querySelector(`[data-minus="${id}"]`);
  const el = plus && !plus.disabled ? plus : minus;
  if(el && !el.disabled) el.focus({preventScroll:true});
}
function celebrate(id){
  if(reduced) return;
  const card = document.querySelector(`.habit-card[data-id="${id}"]`);
  if(!card) return;
  const b = document.createElement("div");
  b.className = "confetti";
  for(let i = 0; i < 12; i++){
    const s = document.createElement("span");
    s.style.setProperty("--dx", (Math.random()*130-65).toFixed(0) + "px");
    s.style.setProperty("--dy", (-(Math.random()*70+35)).toFixed(0) + "px");
    s.style.setProperty("--c", COLORS[Math.floor(Math.random()*COLORS.length)]);
    s.style.animationDelay = (Math.random()*0.08).toFixed(2) + "s";
    b.appendChild(s);
  }
  card.appendChild(b);
  setTimeout(() => b.remove(), 1000);
}
function addOne(id){
  const h = habits.find(x => x.id === id);
  if(!h) return;
  const n = countFor(h, selectedDate);
  if(n >= h.target){ toast("Дневная цель уже выполнена"); return; }
  h.records[selectedDate] = n + 1;
  const nowFull = n + 1 >= h.target;
  save(); render();
  const label = selectedDate === todayKey() ? "сегодня" : ruShort(selectedDate);
  if(nowFull){ celebrate(id); toast("🎉 «" + h.name + "» — цель за " + label + " выполнена!"); }
  else toast("Отметка за " + ruShort(selectedDate) + " сохранена");
  focusMark(id);
}
function minusOne(id){
  const h = habits.find(x => x.id === id);
  if(!h) return;
  const n = countFor(h, selectedDate);
  if(n <= 0) return;
  if(n-1 === 0) delete h.records[selectedDate];
  else h.records[selectedDate] = n-1;
  save(); render(); focusMark(id);
}
function resetDay(id){
  const h = habits.find(x => x.id === id);
  if(!h) return;
  const key = selectedDate;
  const old = h.records[key];
  const label = key === todayKey() ? "сегодня" : ruShort(key);
  if(old === undefined){ toast("За " + label + " отметок нет"); return; }
  delete h.records[key];
  save(); render();
  toast("Отметки за " + label + " сброшены", { label:"Вернуть", fn: () => {
    const hh = habits.find(x => x.id === id);
    if(hh){ hh.records[key] = old; save(); render(); toast("Отметки восстановлены"); }
  }});
}
function deleteHabit(id){
  const idx = habits.findIndex(x => x.id === id);
  if(idx < 0) return;
  const h = habits[idx];
  habits.splice(idx,1);
  save(); render();
  toast("Привычка «" + h.name + "» удалена", { label:"Вернуть", fn: () => {
    habits.splice(Math.min(idx, habits.length), 0, h);
    save(); render(); toast("Привычка восстановлена");
  }});
}

/* ---------- модальное окно + календарь даты старта ---------- */
function openModal(id){
  editingId = id || null;
  const h = editingId ? habits.find(x => x.id === editingId) : null;
  lastFocus = document.activeElement;
  $("modalEyebrow").textContent = h ? "РЕДАКТИРОВАНИЕ" : "НОВАЯ ПРИВЫЧКА";
  $("modalTitle").textContent = h ? "Изменить привычку" : "Добавить привычку";
  $("habitName").value = h ? h.name : "";
  $("habitTarget").value = h ? h.target : 1;
  selectedColor = h ? h.color : COLORS[0];
  renderColors();
  mcalSelected = h && validKey(h.createdAt) ? h.createdAt : todayKey();
  const d = parseKey(mcalSelected);
  mcalDate = new Date(d.getFullYear(), d.getMonth(), 1);
  $("markStart").checked = false;
  $("markStartRow").classList.toggle("hidden", !!h);
  renderMCal();
  $("habitModal").classList.remove("hidden");
  document.body.classList.add("modal-open");
  setTimeout(() => $("habitName").focus(), 40);
}
function closeModal(){
  if($("habitModal").classList.contains("hidden")) return;
  $("habitModal").classList.add("hidden");
  document.body.classList.remove("modal-open");
  $("habitForm").reset();
  editingId = null;
  if(lastFocus && lastFocus.focus) lastFocus.focus({preventScroll:true});
}
function renderColors(){
  $("colorPicker").innerHTML = COLORS.map(c =>
    `<button type="button" class="color-choice ${c === selectedColor ? "selected" : ""}" style="background:${c}" data-color="${c}" title="${c}" aria-label="Цвет ${c}" aria-pressed="${c === selectedColor}"></button>`
  ).join("");
}
function renderMCal(){
  const y = mcalDate.getFullYear(), m = mcalDate.getMonth();
  $("mcalTitle").textContent = MONTHS[m] + " " + y;
  const days = new Date(y, m+1, 0).getDate();
  const offset = (new Date(y,m,1).getDay()+6) % 7;
  const today = todayKey();
  const editH = editingId ? habits.find(x => x.id === editingId) : null;
  let html = DOW.map(x => `<div class="mcal-head">${x}</div>`).join("");
  for(let i = 0; i < offset; i++) html += '<div class="mcal-day blank"></div>';
  for(let d = 1; d <= days; d++){
    const key = dateKey(new Date(y,m,d));
    let cls = "mcal-day";
    if(key === today) cls += " today";
    if(key === mcalSelected) cls += " selected";
    let dot = "";
    if(editH && countFor(editH,key) > 0){
      dot = `<span class="mcal-dot" style="background:${editH.color};opacity:${isComplete(editH,key) ? 1 : .5}"></span>`;
    }
    html += `<button type="button" class="${cls}" data-mday="${key}" aria-label="${ruFull(key)}" aria-pressed="${key === mcalSelected}"><span>${d}</span>${dot}</button>`;
  }
  $("mcalGrid").innerHTML = html;
  $("mcalSelected").textContent = ruFull(mcalSelected);
  $("mcalDate").value = mcalSelected;
}
function setMCalDate(key){
  if(!validKey(key)) return;
  mcalSelected = key;
  const d = parseKey(key);
  mcalDate = new Date(d.getFullYear(), d.getMonth(), 1);
  renderMCal();
}

/* ---------- тост ---------- */
function hideToast(){ $("toast").classList.remove("show"); }
function toast(msg, action){
  const t = $("toast");
  $("toastMsg").textContent = msg;
  const btn = $("toastAction");
  if(action){
    btn.textContent = action.label;
    btn.classList.remove("hidden");
    btn.onclick = () => { hideToast(); action.fn(); };
  }else{
    btn.classList.add("hidden");
    btn.onclick = null;
  }
  t.classList.add("show");
  clearTimeout(t._tm);
  t._tm = setTimeout(hideToast, action ? 5200 : 2100);
}

/* ---------- обработчики ---------- */
$("habitForm").addEventListener("submit", e => {
  e.preventDefault();
  const name = $("habitName").value.trim();
  const target = Number($("habitTarget").value);
  if(!name){ toast("Введите название привычки"); $("habitName").focus(); return; }
  if(!Number.isInteger(target) || target < 1 || target > 999){ toast("Цель — целое число от 1 до 999"); $("habitTarget").focus(); return; }
  const startKey = validKey(mcalSelected) ? mcalSelected : todayKey();
  const wasEdit = !!editingId;
  if(wasEdit){
    const h = habits.find(x => x.id === editingId);
    if(h){
      h.name = name; h.target = target; h.color = selectedColor; h.createdAt = startKey;
      for(const k in h.records) if(h.records[k] > target) h.records[k] = target;
    }
  }else{
    const records = {};
    if($("markStart").checked) records[startKey] = target;
    habits.push({ id: uid(), name, target, color: selectedColor, createdAt: startKey, records });
  }
  save(); closeModal();
  if(!wasEdit){
    selectedDate = startKey;
    const d = parseKey(startKey);
    calDate = new Date(d.getFullYear(), d.getMonth(), 1);
  }
  render();
  toast(wasEdit ? "Изменения сохранены" : "Привычка добавлена · старт " + ruShort(startKey));
  if(!wasEdit){
    const card = document.querySelector(`.habit-card[data-id="${habits[habits.length-1].id}"]`);
    if(card) card.scrollIntoView({behavior: reduced ? "auto" : "smooth", block: "nearest"});
  }
});

$("habitList").addEventListener("click", e => {
  const day = e.target.closest("[data-day]");
  if(day){ selectDate(day.dataset.day); return; }
  const b = e.target.closest("button");
  if(!b) return;
  if(b.dataset.plus) addOne(b.dataset.plus);
  else if(b.dataset.minus) minusOne(b.dataset.minus);
  else if(b.dataset.edit) openModal(b.dataset.edit);
  else if(b.dataset.reset) resetDay(b.dataset.reset);
  else if(b.dataset.delete) deleteHabit(b.dataset.delete);
});

/* перетаскивание для своего порядка */
$("habitList").addEventListener("dragstart", e => {
  const card = e.target.closest(".habit-card");
  if(!card || view.sort !== "manual"){ e.preventDefault(); return; }
  dragId = card.dataset.id;
  card.classList.add("dragging");
  e.dataTransfer.effectAllowed = "move";
  try{ e.dataTransfer.setData("text/plain", dragId); }catch(err){}
});
$("habitList").addEventListener("dragover", e => {
  if(!dragId) return;
  e.preventDefault();
  const card = e.target.closest(".habit-card");
  document.querySelectorAll(".habit-card.drag-over").forEach(c => c.classList.remove("drag-over"));
  if(card && card.dataset.id !== dragId) card.classList.add("drag-over");
});
$("habitList").addEventListener("drop", e => {
  e.preventDefault();
  const card = e.target.closest(".habit-card");
  if(card && dragId && card.dataset.id !== dragId){
    const from = habits.findIndex(h => h.id === dragId);
    const to = habits.findIndex(h => h.id === card.dataset.id);
    if(from >= 0 && to >= 0){
      const [m] = habits.splice(from,1);
      habits.splice(to,0,m);
      save(); render(); toast("Порядок привычек обновлён");
    }
  }
  dragId = null;
  document.querySelectorAll(".habit-card.drag-over,.habit-card.dragging").forEach(c => c.classList.remove("drag-over","dragging"));
});
$("habitList").addEventListener("dragend", () => {
  dragId = null;
  document.querySelectorAll(".habit-card.drag-over,.habit-card.dragging").forEach(c => c.classList.remove("drag-over","dragging"));
});

$("calBigGrid").addEventListener("click", e => {
  const day = e.target.closest("[data-day]");
  if(day){
    selectDate(day.dataset.day);
    $("listTitle").scrollIntoView({behavior: reduced ? "auto" : "smooth", block: "center"});
  }
});
$("colorPicker").addEventListener("click", e => {
  const b = e.target.closest("[data-color]");
  if(b){ selectedColor = b.dataset.color; renderColors(); }
});
$("mcalGrid").addEventListener("click", e => {
  const b = e.target.closest("[data-mday]");
  if(b) setMCalDate(b.dataset.mday);
});
$("mcalPrev").addEventListener("click", () => { mcalDate.setMonth(mcalDate.getMonth()-1); renderMCal(); });
$("mcalNext").addEventListener("click", () => { mcalDate.setMonth(mcalDate.getMonth()+1); renderMCal(); });
$("mcalQuick").addEventListener("click", e => {
  const b = e.target.closest("[data-quick]");
  if(b) setMCalDate(shiftKey(todayKey(), Number(b.dataset.quick)));
});
$("mcalDate").addEventListener("change", e => setMCalDate(e.target.value));
$("targetMinus").addEventListener("click", () => {
  $("habitTarget").value = clamp((parseInt($("habitTarget").value,10) || 1) - 1, 1, 999);
});
$("targetPlus").addEventListener("click", () => {
  $("habitTarget").value = clamp((parseInt($("habitTarget").value,10) || 1) + 1, 1, 999);
});

$("dayPicker").addEventListener("change", e => selectDate(e.target.value));
$("prevDay").addEventListener("click", () => selectDate(shiftKey(selectedDate,-1)));
$("nextDay").addEventListener("click", () => selectDate(shiftKey(selectedDate,1)));
$("todayBtn").addEventListener("click", () => selectDate(todayKey()));
$("toggleCalendarBtn").addEventListener("click", toggleCalendar);
$("calPrev").addEventListener("click", () => changeCalMonth(-1));
$("calNext").addEventListener("click", () => changeCalMonth(1));
$("calToday").addEventListener("click", goCalToday);
["addBtn","emptyAddBtn"].forEach(id => $(id).addEventListener("click", () => openModal()));
["closeModal","cancelModal"].forEach(id => $(id).addEventListener("click", closeModal));
$("habitModal").addEventListener("click", e => { if(e.target === $("habitModal")) closeModal(); });

$("searchInput").addEventListener("input", e => { view.q = e.target.value; saveView(); render(); });
$("sortSelect").addEventListener("change", e => { view.sort = e.target.value; saveView(); render(); });
$("filterChips").addEventListener("click", e => {
  const b = e.target.closest("[data-filter]");
  if(b){ view.filter = b.dataset.filter; saveView(); render(); }
});
$("resetFiltersBtn").addEventListener("click", () => {
  view = { q:"", sort:"manual", filter:"all" };
  saveView(); render();
});
$("exportBtn").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify({app:"ritm",version:1,exportedAt:new Date().toISOString(),habits}, null, 2)], {type:"application/json"});
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "ritm-backup-" + todayKey() + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast("Резервная копия сохранена");
});

document.addEventListener("keydown", e => {
  if(e.key === "Escape"){ closeModal(); return; }
  if(e.key === "Tab" && !$("habitModal").classList.contains("hidden")){
    const f = Array.from($("habitForm").querySelectorAll("button,input,select"))
      .filter(el => !el.disabled && el.offsetParent !== null);
    if(!f.length) return;
    const first = f[0], last = f[f.length-1];
    if(e.shiftKey && document.activeElement === first){ e.preventDefault(); last.focus(); }
    else if(!e.shiftKey && document.activeElement === last){ e.preventDefault(); first.focus(); }
  }
});

/* лёгкий параллакс в приветствии */
const hero = document.querySelector(".welcome-row");
if(hero && matchMedia("(hover:hover)").matches && !reduced){
  hero.addEventListener("pointermove", e => {
    const r = hero.getBoundingClientRect();
    const x = (e.clientX - r.left)/r.width - .5;
    const y = (e.clientY - r.top)/r.height - .5;
    hero.style.setProperty("--px", (x*14).toFixed(1) + "px");
    hero.style.setProperty("--py", (y*10).toFixed(1) + "px");
  });
  hero.addEventListener("pointerleave", () => {
    hero.style.setProperty("--px","0px");
    hero.style.setProperty("--py","0px");
  });
}

/* ---------- старт ---------- */
const now = new Date();
$("dateNow").textContent = now.toLocaleDateString("ru-RU",{weekday:"long",day:"numeric",month:"long"});
$("todayLabel").textContent = now.toLocaleDateString("ru-RU",{day:"numeric",month:"long"}).toUpperCase() + " · ТВОЙ ПРОГРЕСС";
render();