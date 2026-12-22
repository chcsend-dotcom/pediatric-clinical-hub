(function () {
  const DATA = window.PEDS_DATA;
  if (!DATA) {
    document.body.innerHTML = "<h2 style='padding:24px;color:red'>無法載入 data.js，請確認檔案位於同一資料夾。</h2>";
    return;
  }

  // --- Global App State ---
  let weightKg = 15;
  let ageValue = 3;
  let ageUnit = "y"; // 'y', 'm', 'd'
  let activeDrugCat = "全部";
  let activeAtcFilter = null;
  let drugSortMode = "name"; // 'name' | 'atc'
  let activeTopicCat = "全部";
  let activePadviewCat = "全部";
  let vitalsMode = "table"; // 'table' | 'checker'
  let vaxMode = "table"; // 'table' | 'text' | 'gantt' | 'age'

  // Active floating detail modal state
  let modalItem = null; // { type: 'drug'|'topic', data: obj }
  let modalLang = "zh"; // 'zh' | 'en'
  let topicStage = "all"; // 'all' | '1' | '2' | '3' | '4'
  const sopCheckedMap = {}; // { [topicKey]: Set of checked indices }

  // Vital signs input state
  let vitalInputs = { hr: "", rr: "", sbp: "", temp: "", spo2: "" };

  const $ = (id) => document.getElementById(id);
  const fmt = (n, d = 1) => Number(n).toFixed(d).replace(/\.0+$/, "").replace(/(\.\d*[1-9])0+$/, "$1");

  function getAgeMonths() {
    if (ageUnit === "y") return ageValue * 12;
    if (ageUnit === "m") return ageValue;
    return ageValue / 30;
  }
  function getAgeDays() {
    if (ageUnit === "y") return ageValue * 365;
    if (ageUnit === "m") return ageValue * 30;
    return ageValue;
  }
  function getAgeYears() {
    return getAgeMonths() / 12;
  }

  function escapeHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  // Clean residual PDF print fragments & highlight clinical doses/frequencies
  function cleanDisplayBullet(raw) {
    let t = String(raw || "");
    // Remove UpToDate wrapped URL query remnants or print UI icons
    t = t.replace(/drug information&[^\s]+/gi, "");
    t = t.replace(/https?:\/\/\S+/gi, "");
    t = t.replace(/Collapse All[^.]*/gi, "");
    t = t.replace(/[\uE000-\uF8FF]/g, "");
    t = t.replace(/\s+/g, " ").trim();
    return t;
  }

  function highlightClinicalText(raw) {
    const cleaned = cleanDisplayBullet(raw);
    if (!cleaned || cleaned.length < 4) return "";
    // Filter out pure reference / editorial metadata lines
    if (/^(?:【[^】]+】\s*)?(?:參考文獻|編輯群?|全體編輯|疾病主題\s*[•・]|疾病總覽\s*[•・]|Reference|Editors?:)/i.test(cleaned) && cleaned.length < 130) {
      return "";
    }
    let h = escapeHtml(cleaned);
    // Strip inline editorial prefixes like "疾病主題・更新日期...｜兒童癲癇...｜編輯群：...｜"
    h = h.replace(/疾病(?:主題|總覽)\s*[•・].*?(?:全體編輯與利益揭露）?|利益揭露）?)\s*[｜|]?\s*/g, "");
    h = h.replace(/編輯群?[：:].*?(?:全體編輯與利益揭露）?|利益揭露）?)\s*[｜|]?\s*/g, "");
    h = h.replace(/參考文獻\s*[—–-]\s*[^。；\n]{4,120}。?/g, "");
    h = h.trim();
    if (!h || h.length < 4) return "";

    // 1. Convert bracketed Chinese tags like 【核心重點】 into neat colored pill badges
    h = h.replace(/【([^】]+)】\s*/g, '<span class="tag-pill">$1</span>');

    // 2. Bold lead-in topic phrases before Chinese/English colon (e.g. "國際抗癲癇聯盟...分類：" or "Loading dose:")
    h = h.replace(/(<span class="tag-pill">[^<]+<\/span>)?([^。；\n<>]{2,36}[：:])(\s*)/, (m, pill, lead, sp) => {
      return `${pill || ""}<span class="lead-term">${lead}</span>${sp}`;
    });

    // 3. Highlight strong recommendations / first-line (Green bold badge)
    h = h.replace(
      /(\[\s*強烈建議\s*\]|強烈建議|首選檢查|首選治療|首選藥物|首選|第一線|黃金標準|核心治療|核心原則|\b(?:Strong recommendation|first-line|drug of choice|preferred|gold standard)\b)/gi,
      '<span class="hl-strong">$1</span>'
    );

    // 4. Highlight conditional recommendations / second-third line (Blue bold badge)
    h = h.replace(
      /(\[\s*條件性建議\s*\]|條件性建議|第二線|第三線|二線|三線|替代方案|\b(?:Conditional recommendation|Weak recommendation|second-line|third-line)\b)/gi,
      '<span class="hl-cond">$1</span>'
    );

    // 5. Highlight critical safety / contraindications / red flags (Red bold badge)
    h = h.replace(
      /(絕對禁忌|禁忌症?|禁用|不可互換使用|不可使用|切勿給藥|切勿|紅旗警訊|危及生命|組織壞死|壞死|外滲|惡性高熱|心跳停止|心搏停止|呼吸抑制|呼吸衰竭|低血壓|低血氧|休克|高血鉀|腦疝脫|立即啟動|緊急|\b(?:contraindicat\w*|black box|life-threatening|fatal|extravasation|necrosis|red flag\w*|anaphylaxis)\b)/gi,
      '<span class="hl-danger">$1</span>'
    );

    // 6. Highlight dosing numbers + clinical units & vital thresholds (Teal bold chip)
    h = h.replace(
      /(\b\d+(?:\.\d+)?(?:\s*(?:to|–|-)\s*\d+(?:\.\d+)?)?\s*(?:mg\/kg(?:\/(?:day|dose|hr|hour|min|minute))?|mcg\/kg(?:\/(?:min|minute|hr|hour|dose))?|mL\/kg(?:\/(?:hr|hour|dose))?|units?\/kg|mEq\/kg|mg(?:\/(?:day|dose|mL|min))?|mcg(?:\/(?:dose|min))?|g\/day|grams?|J\/kg|mmHg|°C|%|bpm|mEq\/L|mOsmol\/mL)\b|\b\d+(?:–|-)\d+\s*(?:歲|個月|天|小時|分鐘|次\/分)|\b\d+\s*(?:小時內|分鐘內|次\/分))/gi,
      '<span class="dose-chip">$1</span>'
    );

    // 7. Highlight frequencies & max caps
    h = h.replace(
      /(\b(?:Q\d+(?:–|-)\d+H|Q\d+H|BID|TID|QID|PRN|every\s+\d+(?:\s*(?:to|–|-)\s*\d+)?\s*(?:hours?|minutes?|mins?|days?)|max(?:imum)?(?:\s+(?:single|daily|total))?\s*(?:dose)?:?\s*\d+(?:,\d+)?(?:\.\d+)?\s*(?:mg|mcg|g|mL|units?)?(?:\/(?:day|dose))?)\b)/gi,
      '<span class="dose-chip">$1</span>'
    );

    // 8. Highlight key diagnostic exams & clinical abbreviations (Indigo bold chip)
    h = h.replace(
      /(腦部磁振造影|電腦斷層|常規腦電圖|連續腦波|腦電圖|心電圖|腰椎穿刺|血液培養|全血球計數|全基因體檢測|抗癲癇藥物|\b(?:MRI|CT|EEG|cEEG|ECG|EKG|CBC|CRP|ESR|PCT|ABG|VBG|SpO2|ETCO2|GCS|AVPU|PALS|RSI|CPR|ROSC|ILAE|ASMs?|SBP|MAP|ICP|CPP|DKA|SVT|VF|pVT|PEA|CVC|PICU|NICU)\b)/g,
      '<span class="hl-diag">$1</span>'
    );

    // 9. Highlight routes
    h = h.replace(
      /(\b(?:IV|IM|PO|IO|SubQ|SUBQ|Intranasal|Oral|Intravenous|Intramuscular|Endotracheal)\b)/g,
      '<span class="route-chip">$1</span>'
    );

    return h;
  }

  // --- Theme (Light / Dark) ---
  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem("peds_theme", theme); } catch (_) {}
    $("btnTheme").textContent = theme === "dark" ? "☀️ 明亮模式" : "🌙 深色模式";
  }
  function initTheme() {
    let saved = "light";
    try { saved = localStorage.getItem("peds_theme") || "light"; } catch (_) {}
    applyTheme(saved);
    $("btnTheme").addEventListener("click", () => {
      const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      applyTheme(next);
    });
  }

  // --- Collapsible Cards & One-Click Expand / Collapse All ---
  function initCollapsibleCards() {
    document.querySelectorAll(".collapsible-head").forEach((head) => {
      head.addEventListener("click", (e) => {
        if (e.target.closest(".seg-group") || e.target.closest("button")) return;
        head.closest(".collapsible-card").classList.toggle("collapsed");
      });
    });

    function wireGroupToggle(btnId, wrapId, expandLabel, collapseLabel) {
      const btn = $(btnId);
      const wrap = $(wrapId);
      if (!btn || !wrap) return;
      btn.addEventListener("click", () => {
        const cards = [...wrap.querySelectorAll(".collapsible-card")];
        const anyExpanded = cards.some((c) => !c.classList.contains("collapsed"));
        cards.forEach((c) => c.classList.toggle("collapsed", anyExpanded));
        btn.textContent = anyExpanded ? expandLabel : collapseLabel;
      });
    }
    wireGroupToggle("btnToggleCalcCards", "calcCardsWrap", "📂 全部展開", "📁 全部收合");
    wireGroupToggle("btnToggleTopicRefCards", "topicRefCardsWrap", "📂 展開生命徵象／疫苗", "📁 收合生命徵象／疫苗");
  }

  // --- Age & Weight Safety Alerts ---
  function renderAgeAlerts() {
    const mo = getAgeMonths();
    const days = getAgeDays();
    const alerts = [];
    if (days < 28) alerts.push({ cls: "danger", text: "新生兒 (<28d)：禁用 Ceftriaxone！" });
    if (mo < 3) alerts.push({ cls: "danger", text: "<3個月：禁用 Diazepam (Valium)！" });
    if (mo < 6) alerts.push({ cls: "danger", text: "<6個月：禁用 Ibuprofen / NSAID！" });
    if (weightKg < 5) alerts.push({ cls: "warn", text: "<5kg：RSI Atropine 勿強制給 0.1 mg！" });
    if (mo < 12) alerts.push({ cls: "warn", text: "<1歲：RSI 建議考慮 Atropine 前置" });
    if (weightKg >= 40) alerts.push({ cls: "info", text: "≥40kg：接近成人劑量，注意單次上限" });

    $("ageAlerts").innerHTML = alerts
      .map((a) => `<span class="alert-pill ${a.cls}">${a.text}</span>`)
      .join("");
  }

  // --- Calculator 1: Pediatric RSI ---
  function renderRsiCalc() {
    const w = weightKg;
    const mo = getAgeMonths();
    const atroCalc = Math.min(w * 0.02, 0.5);
    const lidoMg = w * 1.5;
    const propLow = w * 1.0, propHigh = w * 2.5;
    const midazMg = w * 0.3;
    const rocStd = w * 0.6;
    const rocUtdLow = w * 1.0, rocUtdHigh = w * 1.2;
    const ketLow = w * 1.0, ketHigh = w * 2.0;
    const etomMg = w * 0.3;

    $("rsiCalcBody").innerHTML = `
      <table class="data-table">
        <thead>
          <tr><th>階段 / 藥物 (規格)</th><th>計算劑量 (mg)</th><th>抽藥體積 (mL)</th><th>實證備註</th></tr>
        </thead>
        <tbody>
          <tr>
            <td><b>Atropine</b> (1mg/1mL)<br><small>前置期 0.02 mg/kg</small></td>
            <td><span class="dose-highlight">${fmt(atroCalc, 2)} mg</span></td>
            <td><span class="vol-highlight">${fmt(atroCalc, 2)} mL</span></td>
            <td><small>${mo < 12 ? "≤1歲/休克建議考慮" : "非必要常規前置"}；已取消 0.1mg 最低劑量，上限 0.5–1mg</small></td>
          </tr>
          <tr>
            <td><b>Lidocaine</b> (100mg/5mL)<br><small>前置期 1.5 mg/kg</small></td>
            <td><span class="dose-highlight">${fmt(lidoMg, 1)} mg</span></td>
            <td><span class="vol-highlight">${fmt(lidoMg / 20, 2)} mL</span></td>
            <td><small>IICP 已非常規必須，可視臨床情境選用</small></td>
          </tr>
          <tr>
            <td><b>Propofol</b> (200mg/20mL)<br><small>誘導期 1–2.5 mg/kg</small></td>
            <td><span class="dose-highlight">${fmt(propLow, 1)}–${fmt(propHigh, 1)} mg</span></td>
            <td><span class="vol-highlight">${fmt(propLow / 10, 2)}–${fmt(propHigh / 10, 2)} mL</span></td>
            <td><small>血流動力不穩避免；蛋豆過敏非禁忌</small></td>
          </tr>
          <tr>
            <td><b>Midazolam</b> (15mg/3mL)<br><small>誘導期 0.3 mg/kg</small></td>
            <td><span class="dose-highlight">${fmt(midazMg, 2)} mg</span></td>
            <td><span class="vol-highlight">${fmt(midazMg / 5, 2)} mL</span></td>
            <td><small>起效較慢，血流動力不穩避免</small></td>
          </tr>
          <tr>
            <td><b>Ketamine</b> (50mg/mL)<br><small>休克/氣喘首選 1–2 mg/kg</small></td>
            <td><span class="dose-highlight">${fmt(ketLow, 1)}–${fmt(ketHigh, 1)} mg</span></td>
            <td><span class="vol-highlight">${fmt(ketLow / 50, 2)}–${fmt(ketHigh / 50, 2)} mL</span></td>
            <td><small>休克／氣喘首選誘導劑</small></td>
          </tr>
          <tr>
            <td><b>Etomidate</b> (2mg/mL)<br><small>誘導期 0.3 mg/kg</small></td>
            <td><span class="dose-highlight">${fmt(etomMg, 1)} mg</span></td>
            <td><span class="vol-highlight">${fmt(etomMg / 2, 2)} mL</span></td>
            <td><small>血流動力穩定，敗血性休克慎用</small></td>
          </tr>
          <tr>
            <td><b>Rocuronium</b> (50mg/5mL)<br><small>癱瘓期</small></td>
            <td>
              <span class="dose-highlight">${fmt(rocUtdLow, 1)}–${fmt(rocUtdHigh, 1)} mg</span> <small>(RSI 1–1.2)</small><br>
              <small style="color:var(--text-muted)">一般插管 0.6 mg/kg: ${fmt(rocStd, 1)} mg</small>
            </td>
            <td>
              <span class="vol-highlight">${fmt(rocUtdLow / 10, 2)}–${fmt(rocUtdHigh / 10, 2)} mL</span><br>
              <small style="color:var(--text-muted)">一般: ${fmt(rocStd / 10, 2)} mL</small>
            </td>
            <td><small>RSI 建議 1–1.2 mg/kg 以 45–60s 達最佳插管條件</small></td>
          </tr>
        </tbody>
      </table>
    `;
  }

  // --- Calculator 2: 4-2-1 Maintenance Fluid ---
  function renderFluidCalc() {
    const w = weightKg;
    let hr = 0;
    if (w <= 10) hr = w * 4;
    else if (w <= 20) hr = 40 + (w - 10) * 2;
    else hr = 60 + (w - 20) * 1;
    const day = hr * 24;
    const bags500 = day / 500;
    const bolus20 = Math.min(w * 20, 1000);

    $("fluidCalcBody").innerHTML = `
      <div class="grid-3" style="margin-bottom:12px;">
        <div class="stat-card teal">
          <div style="font-size:12px;color:var(--text-muted)">每小時維持速率 (4-2-1)</div>
          <div style="font-size:21px;font-weight:800;color:var(--primary-dark)">${fmt(hr, 1)} mL/hr</div>
        </div>
        <div class="stat-card blue">
          <div style="font-size:12px;color:var(--text-muted)">每日總維持液量</div>
          <div style="font-size:21px;font-weight:800;color:var(--info)">${fmt(day, 0)} mL/day</div>
          <div style="font-size:11.5px;color:var(--text-muted)">約 ${fmt(bags500, 1)} 包 (500 mL/包)</div>
        </div>
        <div class="stat-card red">
          <div style="font-size:12px;color:var(--text-muted)">休克/脫水 Bolus (20 mL/kg)</div>
          <div style="font-size:21px;font-weight:800;color:var(--danger)">${fmt(bolus20, 0)} mL</div>
          <div style="font-size:11.5px;color:var(--text-muted)">0.9% NS 或 LR</div>
        </div>
      </div>
      <table class="data-table">
        <thead><tr><th>品名</th><th>Na</th><th>K</th><th>Cl</th><th>Acetate</th><th>Glucose</th><th>mOsm/L</th></tr></thead>
        <tbody>
          <tr><td><b>TAITA 1</b></td><td>25</td><td>18</td><td>20</td><td>20</td><td>3.8%</td><td>300</td></tr>
          <tr><td><b>TAITA 2</b></td><td>40</td><td>12</td><td>26</td><td>20</td><td>3.3%</td><td>287</td></tr>
          <tr><td><b>TAITA 3</b></td><td>75</td><td>12</td><td>61</td><td>20</td><td>2%</td><td>285</td></tr>
          <tr><td><b>TAITA 4</b></td><td>110</td><td>20</td><td>102</td><td>16</td><td>0.8%</td><td>300</td></tr>
          <tr><td><b>TAITA 5</b></td><td>36</td><td>18</td><td>17</td><td>28</td><td>10%</td><td>669</td></tr>
        </tbody>
      </table>
    `;
  }

  // --- Calculator 3: Fever & Tamiflu ---
  function renderFeverCalc() {
    const w = weightKg;
    const mo = getAgeMonths();
    const acetLow = Math.min(w * 10, 650), acetHigh = Math.min(w * 15, 650);
    const antiphenLow = acetLow / 24, antiphenHigh = acetHigh / 24;
    const ibuLow = Math.min(w * 5, 400), ibuHigh = Math.min(w * 10, 400);
    const ibuLocked = mo < 6;
    const voltarenSupp = w / 18;

    let tamifluText = "";
    if (mo < 12) {
      const mg = w * 3;
      tamifluText = `<b>${fmt(mg, 1)} mg BID × 5天</b>（6 mg/mL 懸浮液：<b>${fmt(mg / 6, 1)} mL BID</b>）<br><small>未滿 1 歲依 3 mg/kg/dose BID</small>`;
    } else if (w <= 15) {
      tamifluText = `<b>30 mg BID × 5天</b>（6 mg/mL：<b>5.0 mL BID</b>）`;
    } else if (w <= 23) {
      tamifluText = `<b>45 mg BID × 5天</b>（6 mg/mL：<b>7.5 mL BID</b>）`;
    } else if (w <= 40) {
      tamifluText = `<b>60 mg BID × 5天</b>（6 mg/mL：<b>10.0 mL BID</b>）`;
    } else {
      tamifluText = `<b>75 mg BID × 5天</b>（6 mg/mL：<b>12.5 mL BID</b>）`;
    }

    $("feverCalcBody").innerHTML = `
      <table class="data-table">
        <thead><tr><th>藥品</th><th>單次建議劑量</th><th>水劑 / 劑型換算</th><th>安全警訊</th></tr></thead>
        <tbody>
          <tr>
            <td><b>Acetaminophen</b><br><small>Antiphen 24mg/mL / Acetal 500mg</small></td>
            <td><span class="dose-highlight">${fmt(acetLow, 0)}–${fmt(acetHigh, 0)} mg</span> Q4–6H</td>
            <td><span class="vol-highlight">${fmt(antiphenLow, 1)}–${fmt(antiphenHigh, 1)} mL</span><br><small>Acetal: ${fmt(acetHigh / 500, 2)} #</small></td>
            <td><small>Max 75 mg/kg/day (不超過 2.6–4 g/day)；新生兒 Q6–8H</small></td>
          </tr>
          <tr class="${ibuLocked ? "locked-row" : ""}">
            <td><b>Ibuprofen</b><br><small>20 mg/mL 糖漿</small></td>
            <td>${ibuLocked ? "<b>⛔ 禁止使用 (&lt;6個月)</b>" : `<span class="dose-highlight">${fmt(ibuLow, 0)}–${fmt(ibuHigh, 0)} mg</span> Q6–8H`}</td>
            <td>${ibuLocked ? "—" : `<span class="vol-highlight">${fmt(ibuLow / 20, 1)}–${fmt(ibuHigh / 20, 1)} mL</span>`}</td>
            <td><small>&lt;6m 禁用；肝炎/CKD/心衰/脫水勿用；Max 40 mg/kg/day</small></td>
          </tr>
          <tr>
            <td><b>Diclofenac supp</b><br><small>Voltaren 12.5mg/supp</small></td>
            <td><span class="dose-highlight">${fmt(Math.min(voltarenSupp, 2), 2)} 顆</span> Q8H PRN</td>
            <td><small>速算: 1#/18kg，40kg→2#</small></td>
            <td><small>僅供抽筋需緊急退燒等情境；勿用 Voren SR</small></td>
          </tr>
          <tr>
            <td><b>Oseltamivir (Tamiflu)</b><br><small>流感抗病毒治療</small></td>
            <td colspan="2">${tamifluText}</td>
            <td><small>症狀出現 48 小時內投藥最佳</small></td>
          </tr>
        </tbody>
      </table>
      <div class="note-box danger"><strong>⛔ 絕對禁忌：</strong>兒童退燒禁止使用 <b>Aspirin</b>（Reye syndrome 風險）。</div>
    `;
  }

  // --- Calculator 4: Status Epilepticus ---
  function renderSeizureCalc() {
    const w = weightKg;
    const mo = getAgeMonths();
    const valiumLocked = mo < 3;
    const valLow = Math.min(w * 0.1, 10), valHigh = Math.min(w * 0.3, 10);
    const midLow = Math.min(w * 0.15, 10), midHigh = Math.min(w * 0.3, 10);
    const lorLow = Math.min(w * 0.05, 4), lorHigh = Math.min(w * 0.1, 4);
    const kepUtd = Math.min(w * 60, 4500);
    const vpaUtd = Math.min(w * 40, 3000);
    const phtMg = Math.min(w * 20, 1500);
    const pbMg = Math.min(w * 20, 1000);

    $("seizureCalcBody").innerHTML = `
      <table class="data-table">
        <thead><tr><th>線別 / 藥物</th><th>實證負荷劑量 (UpToDate / ESETT)</th><th>注意事項</th></tr></thead>
        <tbody>
          <tr class="${valiumLocked ? "locked-row" : ""}">
            <td><span class="badge badge-info">1st</span> <b>Diazepam (Valium)</b></td>
            <td>${valiumLocked ? "<b>⛔ &lt;3個月禁用</b>" : `<span class="dose-highlight">${fmt(valLow, 2)}–${fmt(valHigh, 2)} mg</span> IV (0.1–0.3 mg/kg)`}</td>
            <td><small>緩推 ≤5 mg/min，可每 3–5 min 重複</small></td>
          </tr>
          <tr>
            <td><span class="badge badge-info">1st</span> <b>Midazolam (Dormicum)</b></td>
            <td><span class="dose-highlight">${fmt(midLow, 2)}–${fmt(midHigh, 2)} mg</span> IV/IM (0.15–0.3 mg/kg)</td>
            <td><small>無靜脈時 IM 0.2 mg/kg (max 10 mg) 首選</small></td>
          </tr>
          <tr>
            <td><span class="badge badge-info">1st</span> <b>Lorazepam (Ativan)</b></td>
            <td><span class="dose-highlight">${fmt(lorLow, 2)}–${fmt(lorHigh, 2)} mg</span> IV (0.05–0.1 mg/kg, max 4mg)</td>
            <td><small>有靜脈通路時一線首選</small></td>
          </tr>
          <tr>
            <td><span class="badge badge-warning">2nd</span> <b>Levetiracetam (Keppra)</b></td>
            <td><span class="dose-highlight">${fmt(kepUtd, 0)} mg</span> IV <small>(60 mg/kg, max 4,500 mg)</small></td>
            <td><small>ESETT 首選二線，輸注快、低血壓風險低</small></td>
          </tr>
          <tr>
            <td><span class="badge badge-warning">2nd</span> <b>Valproate (Depakin)</b></td>
            <td><span class="dose-highlight">${fmt(vpaUtd, 0)} mg</span> IV <small>(40 mg/kg, max 3,000 mg)</small></td>
            <td><small>粒線體疾病 / &lt;2歲不明原因代謝異常避用</small></td>
          </tr>
          <tr>
            <td><span class="badge badge-warning">2nd</span> <b>Phenytoin (Dilantin)</b></td>
            <td><span class="dose-highlight">${fmt(phtMg, 0)} mg</span> IV <small>(20 mg/kg, max 1,500 mg)</small></td>
            <td><small>配 NS 慢速 IVD (&gt;20 min)，監測心電圖與血壓</small></td>
          </tr>
          <tr>
            <td><span class="badge badge-warning">2nd</span> <b>Phenobarbital (Luminal)</b></td>
            <td><span class="dose-highlight">${fmt(pbMg, 0)} mg</span> IV/IM <small>(20 mg/kg, max 1,000 mg)</small></td>
            <td><small>新生兒抽筋首選（注意呼吸抑制）</small></td>
          </tr>
        </tbody>
      </table>
    `;
  }

  // --- Calculator 5: Emergency Orders ---
  function renderEmergCalc() {
    const w = weightKg;
    const epiImMax = w < 30 ? 0.3 : 0.5;
    const epiIm = Math.min(w * 0.01, epiImMax);
    const epiPals = Math.min(w * 0.01, 1.0);
    const amioPals = Math.min(w * 5, 300);
    const lidoPals = Math.min(w * 1, 100);
    const defib1 = w * 2, defib2 = w * 4;
    const venaIv = Math.min(w * 1.25, 50);
    const dexaCroup = Math.min(w * 0.6, 16);
    const cacl2 = Math.min(w * 20, 1000);
    const caglucLow = Math.min(w * 50, 3000), caglucHigh = Math.min(w * 100, 3000);
    const insU = w * 0.1, gluG = w * 0.5;
    const kayexG = w * 1.0;
    const rbcLow = w * 10, rbcHigh = w * 15;

    $("emergCalcBody").innerHTML = `
      <div class="grid-3">
        <div class="stat-card red">
          <h3 style="margin:0 0 8px;font-size:14.5px;color:var(--danger);">🐝 Anaphylaxis 過敏性休克</h3>
          <div style="font-size:13px;line-height:1.65;">
            • <b>Epinephrine (1:1000) IM：</b><span class="dose-highlight">${fmt(epiIm, 2)} mg (${fmt(epiIm, 2)} mL)</span><br>
            <small>每 <b>5–15 min</b> 可重複（&lt;30kg 上限 0.3mg；≥30kg 上限 0.5mg）</small><br>
            • <b>Diphenhydramine：</b>${fmt(venaIv, 1)} mg IV/IM/PO Q6H (max 50mg)<br>
            • <b>Hydrocortisone：</b>${fmt(Math.min(w * 5, 100), 0)} mg IV Q6H (max 100mg)<br>
            • <b>低血壓輸液：</b>等張晶體液 <b>${fmt(Math.min(w * 20, 1000), 0)} mL</b> IV
          </div>
        </div>

        <div class="stat-card amber">
          <h3 style="margin:0 0 8px;font-size:14.5px;color:var(--warn);">⚡ Hyperkalemia 高血鉀急救</h3>
          <div style="font-size:13px;line-height:1.65;">
            • <b>周邊靜脈首選 Ca gluconate 10%：</b><span class="dose-highlight">${fmt(caglucLow, 0)}–${fmt(caglucHigh, 0)} mg</span> (${fmt(caglucLow / 100, 1)}–${fmt(caglucHigh / 100, 1)} mL) IV<br>
            • <b>中心靜脈 CaCl₂ 10%：</b>${fmt(cacl2, 0)} mg (${fmt(cacl2 / 100, 1)} mL) IV 慢推 3–5 min<br>
            • <b>Insulin + Glucose：</b>RI <b>${fmt(insU, 2)} U</b> + Glucose <b>${fmt(gluG, 1)} g</b> IV<br>
            • <b>Kayexalate enema：</b><b>${fmt(kayexG, 1)} g</b>（新生兒慎防腸壞死）
          </div>
        </div>

        <div class="stat-card teal">
          <h3 style="margin:0 0 8px;font-size:14.5px;color:var(--primary-dark);">❤️ PALS 急救 / Croup / 輸血</h3>
          <div style="font-size:13px;line-height:1.65;">
            • <b>PALS Epinephrine IV/IO：</b><span class="dose-highlight">${fmt(epiPals, 2)} mg</span> (1:10000: <b>${fmt(epiPals * 10, 2)} mL</b>) Q3–5m<br>
            • <b>PALS Amiodarone：</b><b>${fmt(amioPals, 0)} mg</b> IV/IO（或 Lidocaine <b>${fmt(lidoPals, 0)} mg</b>）<br>
            • <b>PALS 電擊：</b>首次 <b>${fmt(defib1, 0)} J</b> → 第二次 <b>${fmt(defib2, 0)} J</b><br>
            • <b>Croup Dexamethasone：</b><b>${fmt(dexaCroup, 1)} mg</b> PO/IV/IM + Epinephrine 霧化<br>
            • <b>貧血輸血 PRBC：</b><b>${fmt(rbcLow, 0)}–${fmt(rbcHigh, 0)} mL</b> over 2 hr
          </div>
        </div>
      </div>
    `;
  }

  function updateAllCalcs() {
    renderAgeAlerts();
    renderRsiCalc();
    renderFluidCalc();
    renderFeverCalc();
    renderSeizureCalc();
    renderEmergCalc();
    renderVitalsSection();
    renderVaxSection();
    renderPadviewTable();
  }

  function renderPdfLinksBar(links) {
    if (!links || !links.length) return "";
    return `
      <div class="pdf-bar">
        <span class="pdf-bar-label">📄 對內容有疑慮？直接開啟原檔 PDF 核對：</span>
        ${links
          .map(
            (l) => `<a href="${l.url}" target="_blank" rel="noopener" class="pdf-link-btn ${l.kind || ""}">📄 ${escapeHtml(l.label)} ↗</a>`
          )
          .join("")}
      </div>
    `;
  }

  function renderPadviewModalCard(pv, isDrug) {
    if (!pv) return "";
    const conflictHtml = pv.has_conflict
      ? `<div class="conflict-banner">⚠️ 衝突警示（引用來自台灣《乖乖手冊》padview2022May25 第 ${pv.page} 頁，與現有 DynaMed／UpToDate 實證有差異）：<br>${escapeHtml(pv.conflict_note)}</div>`
      : "";
    return `
      <div class="padview-card ${pv.has_conflict ? "conflict" : ""}">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px;">
          <h3 class="modal-section-title" style="margin:0;">📙 台灣兒科《乖乖手冊》參考對照（padview2022May25 第 ${pv.page} 頁）</h3>
          <a href="${pv.pdf_url}" target="_blank" rel="noopener" class="pdf-link-btn padview">📄 跳轉乖乖手冊第 ${pv.page} 頁 PDF ↗</a>
        </div>
        ${
          isDrug
            ? `<div style="font-size:13.2px;line-height:1.6;">
                <div><b>台灣常見品項：</b>${escapeHtml(pv.brand)}</div>
                <div><b>乖乖手冊用法：</b>${highlightClinicalText(pv.dose)}</div>
              </div>`
            : `<div style="font-size:13.2px;line-height:1.6;">${highlightClinicalText(pv.summary)}</div>`
        }
        ${conflictHtml}
      </div>
    `;
  }

  // --- FLOATING DETAIL MODAL (DRUG & TOPIC, CN/EN TOGGLE) ---
  function openDetailModal(type, data) {
    modalItem = { type, data };
    if (type === "topic") topicStage = "all";
    renderDetailModal();
    $("detailModal").classList.add("open");
  }

  function closeDetailModal() {
    $("detailModal").classList.remove("open");
    modalItem = null;
  }

  function renderBulletsHtml(arr) {
    const items = (arr || [])
      .map((x) => highlightClinicalText(x))
      .filter((x) => x && x.length > 3);
    if (!items.length) return `<p style="margin:0;color:var(--text-muted);font-size:13px;">（此段落無額外資料）</p>`;
    return `<ul class="bullet-list">${items.map((x) => `<li>${x}</li>`).join("")}</ul>`;
  }

  function renderDetailModal() {
    if (!modalItem) return;
    $("modalLangToggle").querySelectorAll(".seg-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.lang === modalLang);
    });

    if (modalItem.type === "drug") {
      const d = modalItem.data;
      $("detailModalTitle").textContent = d.name;
      $("detailModalSub").textContent = `${d.category}${d.drug_classes ? " · " + d.drug_classes : ""}`;

      const atcBtns = d.atc_codes.length
        ? d.atc_codes
            .map((c) => {
              const c4 = c.slice(0, 5);
              const lbl = DATA.atc4_labels[c4] || c4;
              return `<button class="badge badge-atc" data-modal-atc="${c4}" data-modal-atclbl="${escapeHtml(lbl)}" title="點擊反查 ${c4} 同類相似藥物">${c} (${escapeHtml(lbl)})</button>`;
            })
            .join(" ")
        : '<span class="badge badge-cat">無 ATC 碼</span>';

      const routesHtml = d.routes.length
        ? d.routes.map((r) => `<span class="badge badge-cat">${escapeHtml(r)}</span>`).join(" ")
        : '<span class="badge badge-cat">見劑量說明</span>';

      let bodyHtml = `
        <div class="meta-strip">
          <span><b>🧬 ATC 反查：</b> ${atcBtns}</span>
          <span style="margin-left:auto;"><b>💉 途徑：</b> ${routesHtml}</span>
        </div>
      `;

      const hasTables = (d.dosing_table && d.dosing_table.length) || (d.adj_table && d.adj_table.length);

      if (hasTables) {
        const isZh = modalLang === "zh";
        // 1. Clinical Note Banner
        if (d.note) {
          bodyHtml += `
            <div class="modal-section overview">
              <h3 class="modal-section-title">📋 ${isZh ? "常用規格與臨床重點" : "Clinical Quick Note"}</h3>
              <p style="margin:0;font-size:14px;font-weight:700;color:var(--text);">${highlightClinicalText(d.note)}</p>
            </div>
          `;
        }

        // 2. Structured Pediatric Dosing Table
        if (d.dosing_table && d.dosing_table.length) {
          bodyHtml += `
            <div class="modal-section eval">
              <h3 class="modal-section-title">💊 ${isZh ? "兒科實證劑量對照表（依適應症／年齡／途徑）" : "Pediatric Evidence-Based Dosing Table"}</h3>
              <div class="modal-table-wrap">
                <table class="modal-table">
                  <thead>
                    <tr>
                      <th>${isZh ? "適應症" : "Indication"}</th>
                      <th>${isZh ? "適用年齡／族群" : "Age / Population"}</th>
                      <th>${isZh ? "途徑" : "Route"}</th>
                      <th>${isZh ? "實證建議劑量、頻次與上限" : "Recommended Dose, Frequency & Max"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${d.dosing_table
                      .map(
                        (r) => `
                      <tr>
                        <td class="col-ind">${escapeHtml(isZh ? r.indication_zh : r.indication_en)}</td>
                        <td class="col-age">${highlightClinicalText(isZh ? r.age_zh : r.age_en)}</td>
                        <td class="col-route"><span class="badge badge-info">${escapeHtml(r.route)}</span></td>
                        <td>${highlightClinicalText(isZh ? r.dose_zh : r.dose_en)}</td>
                      </tr>
                    `
                      )
                      .join("")}
                  </tbody>
                </table>
              </div>
            </div>
          `;
        }

        // 3. Structured Renal / Hepatic / Dialysis Dose Adjustment Table
        if (d.adj_table && d.adj_table.length) {
          bodyHtml += `
            <div class="modal-section adj">
              <h3 class="modal-section-title">🧪 ${isZh ? "肝腎功能、透析與特殊族群劑量調整表" : "Renal, Hepatic & Special Population Dose Adjustments"}</h3>
              <div class="modal-table-wrap">
                <table class="modal-table">
                  <thead>
                    <tr>
                      <th>${isZh ? "腎／肝功能或特殊狀態" : "Condition / Impairment"}</th>
                      <th>${isZh ? "實證劑量調整建議" : "Recommended Adjustment"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${d.adj_table
                      .map(
                        (r) => `
                      <tr>
                        <td class="col-cond">${highlightClinicalText(isZh ? r.condition_zh : r.condition_en)}</td>
                        <td>${highlightClinicalText(isZh ? r.action_zh : r.action_en)}</td>
                      </tr>
                    `
                      )
                      .join("")}
                  </tbody>
                </table>
              </div>
            </div>
          `;
        }

        // 4. Contraindications & Pediatric Safety Alerts
        const safeArr = isZh ? d.safety_zh : d.safety_en;
        if (safeArr && safeArr.length) {
          bodyHtml += `
            <div class="modal-section safety">
              <h3 class="modal-section-title">⚠️ ${isZh ? "禁忌症與兒科安全警訊" : "Contraindications & Pediatric Safety Alerts"}</h3>
              ${renderBulletsHtml(safeArr)}
            </div>
          `;
        }
      } else if (modalLang === "zh") {
        const doseBullets = (d.zh_bullets || []).filter((b) => b.startsWith("【實證劑量重點】"));
        const adjBullets = (d.zh_bullets || []).filter((b) => b.startsWith("【肝腎功能調整】"));
        const safeBullets = (d.zh_bullets || []).filter((b) => b.startsWith("【安全／禁忌警訊】"));

        bodyHtml += `
          <div class="modal-section dynamed">
            <h3 class="modal-section-title">📋 常用規格與臨床重點</h3>
            <p style="margin:0;font-size:14px;font-weight:700;color:var(--text);">${highlightClinicalText(d.note)}</p>
          </div>
        `;
        if (doseBullets.length) {
          bodyHtml += `
            <div class="modal-section utd">
              <h3 class="modal-section-title">💊 實證劑量重點（劑量／頻次高亮）</h3>
              ${renderBulletsHtml(doseBullets.map((x) => x.replace("【實證劑量重點】", "")))}
            </div>
          `;
        }
        if (adjBullets.length) {
          bodyHtml += `
            <div class="modal-section adj">
              <h3 class="modal-section-title">🧪 肝腎功能與特殊族群調整</h3>
              ${renderBulletsHtml(adjBullets.map((x) => x.replace("【肝腎功能調整】", "")))}
            </div>
          `;
        }
        if (safeBullets.length) {
          bodyHtml += `
            <div class="modal-section safety">
              <h3 class="modal-section-title">⚠️ 禁忌與兒科安全警訊</h3>
              ${renderBulletsHtml(safeBullets.map((x) => x.replace("【安全／禁忌警訊】", "")))}
            </div>
          `;
        }
      } else {
        // English fallback
        if (d.en_uptodate_bullets && d.en_uptodate_bullets.length) {
          bodyHtml += `
            <div class="modal-section utd">
              <h3 class="modal-section-title">📘 UpToDate Pediatric Drug Information</h3>
              ${renderBulletsHtml(d.en_uptodate_bullets)}
            </div>
          `;
        }
        if (d.en_dynamed_bullets && d.en_dynamed_bullets.length) {
          bodyHtml += `
            <div class="modal-section dynamed">
              <h3 class="modal-section-title">📗 DynaMed Pediatric Dosing</h3>
              ${renderBulletsHtml(d.en_dynamed_bullets)}
            </div>
          `;
        }
        if (d.en_adj_bullets && d.en_adj_bullets.length) {
          bodyHtml += `
            <div class="modal-section adj">
              <h3 class="modal-section-title">🧪 Dose Adjustments (Renal / Hepatic / Special Populations)</h3>
              ${renderBulletsHtml(d.en_adj_bullets)}
            </div>
          `;
        }
        if (d.en_safety_bullets && d.en_safety_bullets.length) {
          bodyHtml += `
            <div class="modal-section safety">
              <h3 class="modal-section-title">⚠️ Contraindications &amp; Safety Alerts</h3>
              ${renderBulletsHtml(d.en_safety_bullets)}
            </div>
          `;
        }
      }

      bodyHtml += renderPadviewModalCard(d.padview, true);
      bodyHtml += renderPdfLinksBar(d.pdf_links);
      bodyHtml += `<div class="source-tag"><b>實證文獻來源：</b>${escapeHtml((d.sources || []).join(" ｜ ") || "兒科實證藥典")}</div>`;
      $("detailModalBody").innerHTML = bodyHtml;

      $("detailModalBody").querySelectorAll("[data-modal-atc]").forEach((btn) => {
        btn.addEventListener("click", () => {
          closeDetailModal();
          triggerAtcLookup(btn.dataset.modalAtc, btn.dataset.modalAtclbl);
        });
      });
    } else if (modalItem.type === "topic") {
      const t = modalItem.data;
      const isZh = modalLang === "zh";
      const rg = t.rich_guide;

      $("detailModalTitle").textContent = isZh && t.title_zh ? `${t.title_zh} (${t.title})` : t.title;
      $("detailModalSub").innerHTML = `<span class="badge ${t.source_badge === "UpToDate" ? "badge-info" : "badge-ok"}">${t.source_badge}</span> <span class="badge badge-cat">${escapeHtml(t.category)}</span>`;

      if (rg) {
        if (!sopCheckedMap[t.key]) sopCheckedMap[t.key] = new Set();
        const checkedSet = sopCheckedMap[t.key];
        const totalSop = (rg.stage4_checklist || []).length || 5;
        const sopDone = checkedSet.size >= totalSop && totalSop > 0;

        // Top Bottom-Line Banner
        const bottomLine = isZh ? rg.bottom_line_zh : rg.bottom_line_en;
        const bannerHtml = `
          <div class="cpa-banner">
            <span class="cpa-banner-label">🎯 ${isZh ? "核心臨床一句話・實證決策摘要" : "Clinical Bottom Line"}</span>
            <div style="font-weight:700;color:var(--text);">${highlightClinicalText(bottomLine)}</div>
          </div>
        `;

        // 4 KPI Cards
        const kpiHtml = `
          <div class="kpi-grid">
            ${(rg.kpi_cards || [])
              .map(
                (k) => `
              <div class="kpi-card ${k.tone || "blue"}">
                <div class="kpi-label">${escapeHtml(isZh ? k.label_zh : k.label_en)}</div>
                <div class="kpi-val">${highlightClinicalText(isZh ? k.value_zh : k.value_en)}</div>
              </div>
            `
              )
              .join("")}
          </div>
        `;

        // 4-Stage Pill Tabs + Show All toggle
        const stageTabsHtml = `
          <div class="stage-nav-bar">
            <div class="stage-pills" id="topicStagePills">
              <button class="stage-btn ${topicStage === "all" ? "active" : ""}" data-st="all">📄 ${isZh ? "完整總覽 (4階段)" : "All 4 Stages"}</button>
              <button class="stage-btn ${topicStage === "1" ? "active" : ""}" data-st="1">1. ${isZh ? "病理與核心概覽" : "Foundations"}</button>
              <button class="stage-btn ${topicStage === "2" ? "active" : ""}" data-st="2">2. ${isZh ? "診斷分級與警訊" : "Diagnosis & Red Flags"}</button>
              <button class="stage-btn ${topicStage === "3" ? "active" : ""}" data-st="3">3. ${isZh ? "治療與兒科劑量表" : "Management & Dosing"}</button>
              <button class="stage-btn ${topicStage === "4" ? "active" : ""} ${sopDone ? "done" : ""}" data-st="4">4. ${isZh ? "床邊檢核 SOP" : "Bedside SOP"} (${checkedSet.size}/${totalSop})</button>
            </div>
          </div>
        `;

        const showS = (n) => topicStage === "all" || topicStage === String(n);

        // Stage 1: Concept Grid + Pearls
        const s1Html = showS(1)
          ? `
          <div class="modal-section overview">
            <h3 class="modal-section-title">🧬 Stage 1｜${isZh ? "核心病理機轉、定義與臨床概覽" : "Pathophysiology, Definitions & Clinical Overview"}</h3>
            <div class="concept-grid">
              ${(rg.stage1_cards || [])
                .map(
                  (c) => `
                <div class="concept-card">
                  <h4>${escapeHtml(isZh ? c.title_zh : c.title_en)}</h4>
                  <p>${highlightClinicalText(isZh ? c.body_zh : c.body_en)}</p>
                </div>
              `
                )
                .join("")}
            </div>
            <div class="cpa-callout pearl">
              <div class="cpa-callout-title">🏆 ${isZh ? "臨床實證精髓 (Clinical Pearls)" : "High-Yield Clinical Pearls"}</div>
              ${renderBulletsHtml(isZh ? rg.stage1_pearls_zh : rg.stage1_pearls_en)}
            </div>
          </div>
        `
          : "";

        // Stage 2: Diagnostic / Stratification Table + Red Flags
        const s2Html = showS(2)
          ? `
          <div class="modal-section eval">
            <h3 class="modal-section-title">🔬 Stage 2｜${isZh ? "臨床表現、診斷評估與嚴重度分級表" : "Clinical Evaluation, Diagnosis & Stratification"}</h3>
            <div class="modal-table-wrap">
              <table class="modal-table">
                <thead>
                  <tr>
                    <th style="width:24%">${isZh ? "評估項目／分級" : "Parameter / Tier"}</th>
                    <th style="width:42%">${isZh ? "關鍵表現或檢驗標準" : "Key Findings / Criteria"}</th>
                    <th style="width:34%">${isZh ? "臨床意義與處置方向" : "Clinical Action"}</th>
                  </tr>
                </thead>
                <tbody>
                  ${(rg.stage2_table || [])
                    .map(
                      (r) => `
                    <tr>
                      <td class="col-ind">${escapeHtml(isZh ? r.item_zh : r.item_en)}</td>
                      <td>${highlightClinicalText(isZh ? r.criteria_zh : r.criteria_en)}</td>
                      <td>${highlightClinicalText(isZh ? r.action_zh : r.action_en)}</td>
                    </tr>
                  `
                    )
                    .join("")}
                </tbody>
              </table>
            </div>
            <div class="cpa-callout redflag">
              <div class="cpa-callout-title">🚨 ${isZh ? "紅旗警訊與收治／PICU 評估指標 (Red Flags)" : "Urgent Red Flags & Escalation Criteria"}</div>
              ${renderBulletsHtml(isZh ? rg.stage2_redflags_zh : rg.stage2_redflags_en)}
            </div>
          </div>
        `
          : "";

        // Stage 3: Treatment & Pediatric Dosing Table + Clinical Traps
        const s3Html = showS(3)
          ? `
          <div class="modal-section mgmt">
            <h3 class="modal-section-title">💊 Stage 3｜${isZh ? "實證治療處置與兒科劑量對照表" : "Evidence-Based Management & Pediatric Dosing Table"}</h3>
            <div class="modal-table-wrap">
              <table class="modal-table">
                <thead>
                  <tr>
                    <th style="width:18%">${isZh ? "線別／情境" : "Tier / Scenario"}</th>
                    <th style="width:22%">${isZh ? "建議藥物／處置" : "Regimen / Intervention"}</th>
                    <th style="width:32%">${isZh ? "兒科實證劑量與途徑" : "Pediatric Dose & Route"}</th>
                    <th style="width:28%">${isZh ? "上限與臨床注意事項" : "Max Cap & Key Notes"}</th>
                  </tr>
                </thead>
                <tbody>
                  ${(rg.stage3_table || [])
                    .map(
                      (r) => `
                    <tr>
                      <td class="col-ind"><span class="badge badge-info">${escapeHtml(isZh ? r.tier_zh : r.tier_en)}</span></td>
                      <td style="font-weight:800;">${escapeHtml(isZh ? r.regimen_zh : r.regimen_en)}</td>
                      <td class="mono-dose">${highlightClinicalText(isZh ? r.dose_zh : r.dose_en)}</td>
                      <td>${highlightClinicalText(isZh ? r.notes_zh : r.notes_en)}</td>
                    </tr>
                  `
                    )
                    .join("")}
                </tbody>
              </table>
            </div>
            <div class="cpa-callout trap">
              <div class="cpa-callout-title">⚠️ ${isZh ? "臨床陷阱、禁忌與常見用藥地雷 (Clinical Traps)" : "Clinical Pitfalls & Contraindications"}</div>
              ${renderBulletsHtml(isZh ? rg.stage3_traps_zh : rg.stage3_traps_en)}
            </div>
          </div>
        `
          : "";

        // Stage 4: Interactive Bedside Clinical Checklist SOP
        const s4Html = showS(4)
          ? `
          <div class="modal-section overview">
            <div class="sop-header">
              <h3 class="modal-section-title" style="margin:0;">📋 Stage 4｜${isZh ? "床邊照護與用藥安全檢核清單 (SOP)" : "Bedside Clinical Safety Checklist (SOP)"}</h3>
              <span class="badge ${sopDone ? "badge-ok" : "badge-info"}" id="sopCounterBadge">${isZh ? "已檢核" : "Checked"}：${checkedSet.size} / ${totalSop}</span>
            </div>
            <div>
              ${(rg.stage4_checklist || [])
                .map(
                  (c, idx) => `
                <label class="sop-item ${checkedSet.has(idx) ? "checked" : ""}" data-sop-idx="${idx}">
                  <input type="checkbox" ${checkedSet.has(idx) ? "checked" : ""} />
                  <div>
                    <div class="sop-title">${idx + 1}. ${escapeHtml((isZh ? c.title_zh : c.title_en).replace(/^\d+\.\s*/, ""))}</div>
                    <div class="sop-detail">${highlightClinicalText(isZh ? c.detail_zh : c.detail_en)}</div>
                  </div>
                </label>
              `
                )
                .join("")}
            </div>
          </div>
        `
          : "";

        $("detailModalBody").innerHTML = `
          ${bannerHtml}
          ${kpiHtml}
          ${stageTabsHtml}
          ${s1Html}
          ${s2Html}
          ${s3Html}
          ${s4Html}
          ${renderPadviewModalCard(t.padview, false)}
          ${renderPdfLinksBar(t.pdf_links)}
          <div class="source-tag"><b>實證來源：</b>${escapeHtml(t.source_label)}</div>
        `;

        // Wire stage tab clicks
        $("detailModalBody").querySelectorAll("#topicStagePills .stage-btn").forEach((btn) => {
          btn.addEventListener("click", () => {
            topicStage = btn.dataset.st;
            renderDetailModal();
          });
        });

        // Wire interactive SOP checkboxes
        $("detailModalBody").querySelectorAll(".sop-item").forEach((lbl) => {
          const idx = parseInt(lbl.dataset.sopIdx, 10);
          const cb = lbl.querySelector("input[type='checkbox']");
          cb.addEventListener("change", () => {
            if (cb.checked) checkedSet.add(idx);
            else checkedSet.delete(idx);
            lbl.classList.toggle("checked", cb.checked);
            const badge = $("sopCounterBadge");
            if (badge) {
              badge.textContent = `${isZh ? "已檢核" : "Checked"}：${checkedSet.size} / ${totalSop}`;
              badge.className = `badge ${checkedSet.size >= totalSop ? "badge-ok" : "badge-info"}`;
            }
            const st4Btn = $("detailModalBody").querySelector('.stage-btn[data-st="4"]');
            if (st4Btn) {
              st4Btn.textContent = `4. ${isZh ? "床邊檢核 SOP" : "Bedside SOP"} (${checkedSet.size}/${totalSop})`;
              st4Btn.classList.toggle("done", checkedSet.size >= totalSop);
            }
          });
        });
      } else {
        // Fallback to flat sections if rich_guide not yet generated
        const sections = t.sections || [];
        const sectionsHtml = sections
          .map((s) => {
            const bullets = isZh ? s.zh_bullets : s.en_bullets;
            const titleTxt = isZh ? s.title_zh : s.title_en;
            return `<div class="modal-section ${s.style}"><h3 class="modal-section-title">${s.icon} ${escapeHtml(titleTxt)}</h3>${renderBulletsHtml(bullets)}</div>`;
          })
          .join("");
        $("detailModalBody").innerHTML = `${sectionsHtml}<div class="source-tag"><b>實證來源：</b>${escapeHtml(t.source_label)}</div>`;
      }
    }
  }

  // --- TAB 2: Formulary + ATC Reverse Lookup + Sort ---
  function renderDrugCategories() {
    const cats = ["全部", ...new Set(DATA.drugs.map((d) => d.category))];
    $("drugCatBar").innerHTML = cats
      .map((c) => `<button class="filter-btn ${c === activeDrugCat ? "active" : ""}" data-cat="${c}">${c}</button>`)
      .join("");
    $("drugCatBar").querySelectorAll("button").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeDrugCat = btn.dataset.cat;
        activeAtcFilter = null;
        $("atcBanner").classList.remove("show");
        renderDrugCategories();
        renderDrugList();
      });
    });
  }

  function triggerAtcLookup(atcPrefix, label) {
    activeAtcFilter = atcPrefix;
    activeDrugCat = "全部";
    $("drugLocalFilter").value = "";
    renderDrugCategories();
    $("atcBannerText").innerHTML = `<span class="badge badge-atc">${atcPrefix}</span> ${escapeHtml(label || "")} — 顯示所有同類相似藥物（點擊任一藥品開啟懸浮實證藥典）`;
    $("atcBanner").classList.add("show");
    switchTab("formulary");
    renderDrugList();
  }

  function renderDrugList() {
    const q = ($("drugLocalFilter").value || "").trim().toLowerCase();
    let list = DATA.drugs.filter((d) => {
      if (activeAtcFilter) {
        return d.atc_codes.some((c) => c.toUpperCase().startsWith(activeAtcFilter.toUpperCase()));
      }
      if (activeDrugCat !== "全部" && d.category !== activeDrugCat) return false;
      if (!q) return true;
      return (
        d.name.toLowerCase().includes(q) ||
        (d.note || "").toLowerCase().includes(q) ||
        d.category.toLowerCase().includes(q) ||
        d.atc_codes.some((c) => c.toLowerCase().includes(q)) ||
        (d.drug_classes || "").toLowerCase().includes(q)
      );
    });

    // Sort by English name or ATC Code
    list = [...list].sort((a, b) => {
      if (drugSortMode === "atc") {
        const aa = a.primary_atc || "ZZZZZZZ";
        const bb = b.primary_atc || "ZZZZZZZ";
        return aa.localeCompare(bb) || a.name.localeCompare(b.name);
      }
      return a.name.localeCompare(b.name);
    });

    const sortLabel = drugSortMode === "atc" ? "依 ATC Code 排序" : "依英文成分名 (A–Z) 排序";
    $("drugCountLabel").textContent = `顯示 ${list.length} / ${DATA.drugs.length} 種藥品（${sortLabel}；點擊卡片開啟雙語懸浮視窗）`;

    $("drugListGrid").innerHTML = list
      .map((d) => {
        const atcHtml = d.atc_codes
          .slice(0, 3)
          .map((c) => {
            const c4 = c.slice(0, 5);
            const lbl = DATA.atc4_labels[c4] || c4;
            return `<span class="badge badge-atc" data-atc4="${c4}" data-atclbl="${escapeHtml(lbl)}" title="點擊反查 ${c4} (${escapeHtml(lbl)}) 同類相似藥物">${c}</span>`;
          })
          .join(" ");
        const routesHtml = d.routes.length ? `<span class="badge badge-cat">${escapeHtml(d.routes[0])}</span>` : "";
        const pvBadge = d.padview
          ? d.padview.has_conflict
            ? `<span class="badge badge-critical" title="與乖乖手冊有差異，點開檢視衝突說明">⚠️ 乖乖手冊衝突 (P.${d.padview.page})</span>`
            : `<span class="badge badge-warning">📙 乖乖 P.${d.padview.page}</span>`
          : "";
        return `
          <div class="drug-card" data-drug-key="${d.key}">
            <div class="drug-card-head">
              <div>
                <div class="drug-name">${escapeHtml(d.name)} ${pvBadge}</div>
                <p class="drug-note">${escapeHtml(d.note)}</p>
                <span class="card-open-hint">🔍 點擊開啟中／英實證表格與原檔 PDF 連結 →</span>
              </div>
              <div style="text-align:right;display:flex;flex-direction:column;gap:5px;align-items:flex-end;flex-shrink:0;">
                <div>${atcHtml || '<span class="badge badge-cat">無ATC</span>'}</div>
                <div><span class="badge badge-cat">${escapeHtml(d.category)}</span> ${routesHtml}</div>
              </div>
            </div>
          </div>
        `;
      })
      .join("");

    $("drugListGrid").querySelectorAll(".drug-card").forEach((card) => {
      card.addEventListener("click", (e) => {
        const atcEl = e.target.closest("[data-atc4]");
        if (atcEl) {
          e.stopPropagation();
          triggerAtcLookup(atcEl.dataset.atc4, atcEl.dataset.atclbl);
          return;
        }
        const drug = DATA.drugs.find((x) => x.key === card.dataset.drugKey);
        if (drug) openDetailModal("drug", drug);
      });
    });
  }

  // --- TAB 3A: Pediatric Vital Signs (Table + Interactive Checker) ---
  const PALS_VITALS = [
    { id: "neo", label: "新生兒 (<28天)", minMo: 0, maxMo: 1, hr: [100, 205], rr: [30, 53], sbp: [67, 84], hypoLabel: "<60", hypoFn: () => 60 },
    { id: "inf", label: "嬰兒 (1–12個月)", minMo: 1, maxMo: 12, hr: [100, 190], rr: [30, 53], sbp: [72, 104], hypoLabel: "<70", hypoFn: () => 70 },
    { id: "tod", label: "幼兒 (1–2歲)", minMo: 12, maxMo: 36, hr: [98, 140], rr: [22, 37], sbp: [86, 106], hypoLabel: "<70 + 2×歲", hypoFn: (yr) => Math.round(70 + 2 * yr) },
    { id: "pre", label: "學齡前 (3–5歲)", minMo: 36, maxMo: 72, hr: [80, 120], rr: [20, 28], sbp: [89, 112], hypoLabel: "<70 + 2×歲", hypoFn: (yr) => Math.round(70 + 2 * yr) },
    { id: "sch", label: "學齡兒童 (6–11歲)", minMo: 72, maxMo: 144, hr: [75, 118], rr: [18, 25], sbp: [97, 120], hypoLabel: "<70 + 2×歲 (≥10歲<90)", hypoFn: (yr) => (yr >= 10 ? 90 : Math.round(70 + 2 * yr)) },
    { id: "ado", label: "青少年 (≥12歲)", minMo: 144, maxMo: 300, hr: [60, 100], rr: [12, 20], sbp: [110, 131], hypoLabel: "<90", hypoFn: () => 90 },
  ];

  function getVitalBand() {
    const mo = getAgeMonths();
    return PALS_VITALS.find((b) => mo >= b.minMo && mo < b.maxMo) || PALS_VITALS[PALS_VITALS.length - 1];
  }

  function buildVitalsResultsHtml() {
    const band = getVitalBand();
    const yr = getAgeYears();
    const hypoCut = band.hypoFn(yr);

    const hrVal = parseFloat(vitalInputs.hr);
    const rrVal = parseFloat(vitalInputs.rr);
    const sbpVal = parseFloat(vitalInputs.sbp);
    const tempVal = parseFloat(vitalInputs.temp);
    const spo2Val = parseFloat(vitalInputs.spo2);

    const evalCard = (title, val, unit, evalFn, refText) => {
      if (isNaN(val)) {
        return `<div class="v-status-card"><div class="v-status-title">${title}</div><div class="v-status-val" style="color:var(--text-muted)">待輸入</div><div class="v-status-ref">正常：${refText}</div></div>`;
      }
      const res = evalFn(val);
      return `<div class="v-status-card ${res.cls}"><div class="v-status-title">${title} (${val} ${unit})</div><div class="v-status-val">${res.label}</div><div class="v-status-ref">參考：${refText}</div></div>`;
    };

    return [
      evalCard("心跳 HR", hrVal, "bpm", (v) => {
        if (v < band.hr[0]) return { cls: "danger", label: "🔴 心搏過緩 (Bradycardia)" };
        if (v > band.hr[1]) return { cls: "warn", label: "🟠 心搏過速 (Tachycardia)" };
        return { cls: "ok", label: "🟢 正常範圍" };
      }, `${band.hr[0]}–${band.hr[1]} /min`),
      evalCard("呼吸 RR", rrVal, "/min", (v) => {
        if (v < band.rr[0]) return { cls: "danger", label: "🔴 呼吸過緩 (Bradypnea)" };
        if (v > band.rr[1]) return { cls: "warn", label: "🟠 呼吸急促 (Tachypnea)" };
        return { cls: "ok", label: "🟢 正常範圍" };
      }, `${band.rr[0]}–${band.rr[1]} /min`),
      evalCard("收縮壓 SBP", sbpVal, "mmHg", (v) => {
        if (v < hypoCut) return { cls: "danger", label: `🔴 危急低血壓 (<${hypoCut})` };
        if (v < band.sbp[0]) return { cls: "warn", label: "🟠 收縮壓偏低" };
        if (v > band.sbp[1]) return { cls: "warn", label: "🟠 收縮壓偏高" };
        return { cls: "ok", label: "🟢 正常範圍" };
      }, `${band.sbp[0]}–${band.sbp[1]} (低血壓 <${hypoCut})`),
      evalCard("體溫 Temp", tempVal, "°C", (v) => {
        if (v >= 39.0) return { cls: "danger", label: "🔴 高燒 (≥39.0°C)" };
        if (v >= 38.0) return { cls: "warn", label: "🟠 發燒 (≥38.0°C)" };
        if (v < 36.0) return { cls: "danger", label: "🔴 低體溫 (<36.0°C)" };
        return { cls: "ok", label: "🟢 正常體溫" };
      }, "36.0–37.9 °C"),
      evalCard("血氧 SpO₂", spo2Val, "%", (v) => {
        if (v < 92) return { cls: "danger", label: "🔴 危急低血氧 (<92%)" };
        if (v < 95) return { cls: "warn", label: "🟠 血氧偏低 (92–94%)" };
        return { cls: "ok", label: "🟢 血氧正常 (≥95%)" };
      }, "≥95%"),
    ].join("");
  }

  function updateVitalsResultsOnly() {
    const band = getVitalBand();
    const lbl = $("vitalsBandLabel");
    if (lbl) lbl.textContent = band.label;
    if ($("inHR")) $("inHR").placeholder = `${band.hr[0]}-${band.hr[1]}`;
    if ($("inRR")) $("inRR").placeholder = `${band.rr[0]}-${band.rr[1]}`;
    if ($("inSBP")) $("inSBP").placeholder = `${band.sbp[0]}-${band.sbp[1]}`;
    const resEl = $("vitalsResults");
    if (resEl) resEl.innerHTML = buildVitalsResultsHtml();
  }

  function renderVitalsSection() {
    const band = getVitalBand();
    const yr = getAgeYears();
    const hypoCut = band.hypoFn(yr);

    if (vitalsMode === "table") {
      $("vitalsBody").innerHTML = `
        <div style="font-size:12px;color:var(--text-muted);margin-bottom:8px;">
          目前年齡對應區間（綠底標示）：<b>${band.label}</b>（PALS 低血壓標準：<b>&lt;${hypoCut} mmHg</b>）
        </div>
        <table class="data-table">
          <thead>
            <tr><th>年齡層</th><th>心跳 (醒/分)</th><th>呼吸 (/分)</th><th>收縮壓 (mmHg)</th><th>低血壓標準</th></tr>
          </thead>
          <tbody>
            ${PALS_VITALS.map(
              (b) => `
              <tr class="${b.id === band.id ? "active-age-row" : ""}">
                <td>${b.label}</td>
                <td>${b.hr[0]}–${b.hr[1]}</td>
                <td>${b.rr[0]}–${b.rr[1]}</td>
                <td>${b.sbp[0]}–${b.sbp[1]}</td>
                <td>${b.hypoLabel}</td>
              </tr>
            `
            ).join("")}
          </tbody>
        </table>
      `;
    } else {
      // If form is already rendered, NEVER destroy inputs — only refresh result cards!
      if ($("inHR") && $("vitalsResults")) {
        updateVitalsResultsOnly();
        return;
      }

      $("vitalsBody").innerHTML = `
        <div style="font-size:12.5px;color:var(--text-muted);margin-bottom:10px;">
          依目前病童年齡（<b id="vitalsBandLabel">${band.label}</b>）即時判定當下生命徵象狀態：
        </div>
        <div class="vitals-form">
          <div class="v-field"><label>心跳 HR (/min)</label><input id="inHR" type="text" inputmode="numeric" placeholder="${band.hr[0]}-${band.hr[1]}" value="${vitalInputs.hr}" /></div>
          <div class="v-field"><label>呼吸 RR (/min)</label><input id="inRR" type="text" inputmode="numeric" placeholder="${band.rr[0]}-${band.rr[1]}" value="${vitalInputs.rr}" /></div>
          <div class="v-field"><label>收縮壓 SBP</label><input id="inSBP" type="text" inputmode="numeric" placeholder="${band.sbp[0]}-${band.sbp[1]}" value="${vitalInputs.sbp}" /></div>
          <div class="v-field"><label>體溫 (°C)</label><input id="inTemp" type="text" inputmode="decimal" placeholder="36.8" value="${vitalInputs.temp}" /></div>
          <div class="v-field"><label>血氧 SpO₂ (%)</label><input id="inSpO2" type="text" inputmode="numeric" placeholder="98" value="${vitalInputs.spo2}" /></div>
        </div>
        <div class="v-result-grid" id="vitalsResults">${buildVitalsResultsHtml()}</div>
      `;

      const bindV = (id, key) => {
        const el = $(id);
        if (!el) return;
        el.addEventListener("input", () => {
          vitalInputs[key] = el.value;
          updateVitalsResultsOnly();
        });
      };
      bindV("inHR", "hr");
      bindV("inRR", "rr");
      bindV("inSBP", "sbp");
      bindV("inTemp", "temp");
      bindV("inSpO2", "spo2");
    }
  }

  // --- TAB 3B: Taiwan Pediatric Routine Vaccine Schedule (4 Views) ---
  const VAX_SCHEDULE = [
    { minMo: 0, maxMo: 0.9, ageLabel: "出生 <24h", routine: ["B型肝炎 (第1劑)"], extra: ["若母 HBsAg(+) 需於 24h 內加打 HBIG"] },
    { minMo: 1, maxMo: 1.9, ageLabel: "滿 1 個月", routine: ["B型肝炎 (第2劑)"], extra: [] },
    { minMo: 2, maxMo: 3.9, ageLabel: "滿 2 個月", routine: ["五合一 DTaP-Hib-IPV (第1劑)", "13價肺炎鏈球菌 PCV13 (第1劑)"], extra: ["自費：口服輪狀病毒 (第1劑)"] },
    { minMo: 4, maxMo: 4.9, ageLabel: "滿 4 個月", routine: ["五合一 DTaP-Hib-IPV (第2劑)", "13價肺炎鏈球菌 PCV13 (第2劑)"], extra: ["自費：口服輪狀病毒 (第2劑)"] },
    { minMo: 5, maxMo: 8.9, ageLabel: "5–8 個月", routine: ["卡介苗 BCG (1劑)"], extra: ["滿 6 個月起可接種公費流感疫苗 & COVID-19"] },
    { minMo: 6, maxMo: 11.9, ageLabel: "滿 6 個月", routine: ["五合一 DTaP-Hib-IPV (第3劑)", "B型肝炎 (第3劑)"], extra: ["自費：口服輪狀病毒 3劑型 (第3劑)"] },
    { minMo: 12, maxMo: 14.9, ageLabel: "滿 12 個月", routine: ["水痘 Varicella (第1劑)", "麻疹腮腺炎德國麻疹 MMR (第1劑)", "A型肝炎 HepA (第1劑)", "PCV13 (第3劑追加，12–15m)"], extra: [] },
    { minMo: 15, maxMo: 17.9, ageLabel: "滿 15 個月", routine: ["日本腦炎 JE 活性減毒 (第1劑)"], extra: [] },
    { minMo: 18, maxMo: 35.9, ageLabel: "18–27 個月", routine: ["五合一 DTaP-Hib-IPV (第4劑，18m)", "A型肝炎 HepA (第2劑，與第1劑隔6m)", "日本腦炎 JE (第2劑，27m)"], extra: [] },
    { minMo: 60, maxMo: 999, ageLabel: "滿 5 歲至入小學", routine: ["四合一 Tdap-IPV (追加)", "MMR (第2劑)", "日本腦炎追加 (依廠牌)"], extra: ["每年定期接種季節性流感疫苗"] },
  ];

  const GANTT_COLS = ["<24h", "1m", "2m", "4m", "5–8m", "6m", "12m", "15m", "18–27m", "5y+"];
  const GANTT_ROWS = [
    { name: "B型肝炎 (HepB)", cells: { 0: "1st", 1: "2nd", 5: "3rd" } },
    { name: "五合一 (DTaP-Hib-IPV)", cells: { 2: "1st", 3: "2nd", 5: "3rd", 8: "4th" } },
    { name: "肺炎鏈球菌 (PCV13)", cells: { 2: "1st", 3: "2nd", 6: "3rd" } },
    { name: "卡介苗 (BCG)", cells: { 4: "1劑" } },
    { name: "水痘 (Varicella)", cells: { 6: "1st" } },
    { name: "MMR 麻腮風", cells: { 6: "1st", 9: "2nd" } },
    { name: "A型肝炎 (HepA)", cells: { 6: "1st", 8: "2nd" } },
    { name: "日本腦炎 (JE)", cells: { 7: "1st", 8: "2nd" } },
    { name: "四合一 (Tdap-IPV)", cells: { 9: "追加" } },
    { name: "口服輪狀病毒 (自費)", type: "self", cells: { 2: "1st", 3: "2nd", 5: "3rd*" } },
    { name: "流感疫苗 (每年)", type: "opt", cells: { 5: "首劑", 6: "每年", 8: "每年", 9: "每年" } },
  ];

  function renderVaxSection() {
    if (vaxMode === "table") {
      $("vaxBody").innerHTML = `
        <table class="data-table">
          <thead><tr><th style="width:110px">建議年齡</th><th>公費常規疫苗</th><th>自費／臨床提醒</th></tr></thead>
          <tbody>
            ${VAX_SCHEDULE.map(
              (v) => `
              <tr>
                <td><b>${v.ageLabel}</b></td>
                <td>${v.routine.join("、")}</td>
                <td><small style="color:var(--text-muted)">${v.extra.join("；") || "—"}</small></td>
              </tr>
            `
            ).join("")}
          </tbody>
        </table>
      `;
    } else if (vaxMode === "text") {
      $("vaxBody").innerHTML = `
        <ul class="bullet-list">
          ${VAX_SCHEDULE.map(
            (v) => `<li><strong>${v.ageLabel}：</strong>${v.routine.join("、")}${v.extra.length ? ` <span style="color:var(--text-muted)">（${v.extra.join("；")}）</span>` : ""}</li>`
          ).join("")}
        </ul>
      `;
    } else if (vaxMode === "gantt") {
      $("vaxBody").innerHTML = `
        <div style="font-size:12px;color:var(--text-muted);margin-bottom:8px;">
          <span class="g-pill">公費常規</span> <span class="g-pill self">自費建議</span> <span class="g-pill opt">年度常規</span>
        </div>
        <div class="gantt-wrap">
          <table class="gantt-table">
            <thead>
              <tr><th>疫苗品項</th>${GANTT_COLS.map((c) => `<th>${c}</th>`).join("")}</tr>
            </thead>
            <tbody>
              ${GANTT_ROWS.map(
                (r) => `
                <tr>
                  <td class="vax-name">${r.name}</td>
                  ${GANTT_COLS.map((_, i) => {
                    const txt = r.cells[i];
                    return `<td>${txt ? `<span class="g-pill ${r.type || ""}">${txt}</span>` : ""}</td>`;
                  }).join("")}
                </tr>
              `
              ).join("")}
            </tbody>
          </table>
        </div>
      `;
    } else {
      // Age quick lookup synced with patient age
      const mo = getAgeMonths();
      const dueNow = VAX_SCHEDULE.filter((v) => mo >= v.minMo && mo <= v.maxMo);
      const completed = VAX_SCHEDULE.filter((v) => mo > v.maxMo);
      const upcoming = VAX_SCHEDULE.filter((v) => mo < v.minMo).slice(0, 3);

      $("vaxBody").innerHTML = `
        <div style="font-size:13px;margin-bottom:10px;">
          依目前病童年齡（<b>${ageValue} ${ageUnit === "y" ? "歲" : ageUnit === "m" ? "個月" : "天"}</b>，約 <b>${fmt(mo, 1)} 個月</b>）自動篩選：
        </div>
        <div class="stat-card teal" style="margin-bottom:10px;">
          <div style="font-weight:800;color:var(--ok);margin-bottom:4px;">🟢 本階段應接種疫苗</div>
          ${
            dueNow.length
              ? `<ul class="bullet-list">${dueNow.map((v) => `<li><b>${v.ageLabel}：</b>${v.routine.join("、")}${v.extra.length ? `（${v.extra.join("；")}）` : ""}</li>`).join("")}</ul>`
              : `<div style="font-size:13px;color:var(--text-muted)">目前月齡無強制新劑次，請核對是否有漏打或季節性流感疫苗。</div>`
          }
        </div>
        <div class="stat-card blue" style="margin-bottom:10px;">
          <div style="font-weight:800;color:var(--info);margin-bottom:4px;">⏭️ 下一階段預告</div>
          ${
            upcoming.length
              ? `<ul class="bullet-list">${upcoming.map((v) => `<li><b>${v.ageLabel}：</b>${v.routine.join("、")}</li>`).join("")}</ul>`
              : `<div style="font-size:13px;color:var(--text-muted)">已完成所有學齡前常規排程（建議每年接種流感疫苗）。</div>`
          }
        </div>
        <div class="stat-card">
          <div style="font-weight:700;color:var(--text-muted);margin-bottom:4px;">✅ 依年齡應已完成之階段（共 ${completed.length} 階段）</div>
          <div style="font-size:12px;color:var(--text-muted);">${completed.map((v) => v.ageLabel).join(" → ") || "尚未開始"}</div>
        </div>
      `;
    }
  }

  // --- TAB 3C: Pediatric Clinical Topics (100 topics, clean floating modal) ---
  function renderTopicCategories() {
    const cats = ["全部", ...new Set(DATA.topics.map((t) => t.category))];
    $("topicCatBar").innerHTML = cats
      .map((c) => `<button class="filter-btn ${c === activeTopicCat ? "active" : ""}" data-tcat="${c}">${c}</button>`)
      .join("");
    $("topicCatBar").querySelectorAll("button").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeTopicCat = btn.dataset.tcat;
        renderTopicCategories();
        renderTopicList();
      });
    });
  }

  function renderTopicList() {
    const q = ($("topicLocalFilter").value || "").trim().toLowerCase();
    const list = DATA.topics.filter((t) => {
      if (activeTopicCat !== "全部" && t.category !== activeTopicCat) return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        (t.title_zh || "").toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        (t.rich_guide && (t.rich_guide.bottom_line_zh || "").toLowerCase().includes(q)) ||
        (t.sections || []).some(
          (s) =>
            (s.zh_bullets || []).some((b) => b.toLowerCase().includes(q)) ||
            (s.en_bullets || []).some((b) => b.toLowerCase().includes(q))
        )
      );
    });

    $("topicListGrid").innerHTML = list
      .map((t) => {
        const zhName = t.title_zh ? `<div class="drug-name">${escapeHtml(t.title_zh)}</div><div style="font-size:12px;color:var(--text-muted);font-weight:600;margin-bottom:4px;">${escapeHtml(t.title)}</div>` : `<div class="drug-name">${escapeHtml(t.title)}</div>`;
        const bl = t.rich_guide && t.rich_guide.bottom_line_zh ? `<div style="font-size:12.5px;color:var(--text-muted);margin:4px 0 6px;line-height:1.45;">${escapeHtml(t.rich_guide.bottom_line_zh.slice(0, 78))}${t.rich_guide.bottom_line_zh.length > 78 ? "…" : ""}</div>` : "";
        return `
      <div class="drug-card" data-topic-key="${t.key}">
        <div class="drug-card-head">
          <div>
            ${zhName}
            <p class="drug-note">
              <span class="badge ${t.source_badge === "UpToDate" ? "badge-info" : "badge-ok"}">${t.source_badge}</span>
              <span class="badge badge-cat">${escapeHtml(t.category)}</span>
              <span class="badge badge-cat">4 階段互動專論・檢核 SOP</span>
            </p>
            ${bl}
            <span class="card-open-hint">📖 開啟 4 階段臨床決策模組 →</span>
          </div>
        </div>
      </div>
    `;
      })
      .join("");

    $("topicListGrid").querySelectorAll(".drug-card").forEach((card) => {
      card.addEventListener("click", () => {
        const topic = DATA.topics.find((x) => x.key === card.dataset.topicKey);
        if (topic) openDetailModal("topic", topic);
      });
    });
  }

  // --- TAB 3.5: Taiwan Padview Handbook (乖乖手冊對照) ---
  function renderPadviewCategories() {
    const hb = DATA.padview_handbook;
    if (!hb || !$("padviewCatBar")) return;
    const cats = ["全部", ...new Set(hb.items.map((x) => x.cat))];
    $("padviewCatBar").innerHTML = cats
      .map((c) => `<button class="filter-btn ${c === activePadviewCat ? "active" : ""}" data-pcat="${c}">${c}</button>`)
      .join("");
    $("padviewCatBar").querySelectorAll("button").forEach((btn) => {
      btn.addEventListener("click", () => {
        activePadviewCat = btn.dataset.pcat;
        renderPadviewCategories();
        renderPadviewTable();
      });
    });
  }

  function calcPadviewWeightHint(calcObj) {
    if (!calcObj) return "—";
    const w = weightKg;
    if (calcObj.type === "div") {
      const v = Math.min(w / calcObj.divisor, calcObj.max || 9999);
      return `<span class="dose-chip">${fmt(v, 2)} ${calcObj.unit}</span>`;
    }
    if (calcObj.type === "range_div") {
      const v1 = Math.min(w / calcObj.d1, calcObj.max || 9999);
      const v2 = Math.min(w / calcObj.d2, calcObj.max || 9999);
      return `<span class="dose-chip">${fmt(v1, 1)}–${fmt(v2, 1)} ${calcObj.unit}</span>`;
    }
    if (calcObj.type === "mul") {
      const v = Math.min(w * calcObj.factor, calcObj.max || 9999);
      return `<span class="dose-chip">${fmt(v, 2)} ${calcObj.unit}</span>`;
    }
    return "—";
  }

  function renderPadviewTable() {
    const hb = DATA.padview_handbook;
    if (!hb || !$("padviewTableWrap")) return;
    if ($("padviewWeightBadge")) $("padviewWeightBadge").textContent = `目前連動體重：${weightKg} kg`;
    const q = ($("padviewFilter") ? $("padviewFilter").value : "").trim().toLowerCase();
    const onlyConf = $("padviewConflictOnly") ? $("padviewConflictOnly").checked : false;

    const list = hb.items.filter((it) => {
      if (activePadviewCat !== "全部" && it.cat !== activePadviewCat) return false;
      if (onlyConf && !it.has_conflict) return false;
      if (!q) return true;
      return (
        it.name.toLowerCase().includes(q) ||
        it.brand.toLowerCase().includes(q) ||
        it.dose.toLowerCase().includes(q) ||
        it.cat.toLowerCase().includes(q)
      );
    });

    $("padviewTableWrap").innerHTML = `
      <table class="modal-table">
        <thead>
          <tr>
            <th style="width:15%">藥品成分 / 類別</th>
            <th style="width:20%">台灣常見品項</th>
            <th style="width:30%">乖乖手冊用法（原檔引用）</th>
            <th style="width:14%">依 ${weightKg} kg 速算</th>
            <th style="width:21%">與實證差異 / 原檔頁碼</th>
          </tr>
        </thead>
        <tbody>
          ${list
            .map(
              (it) => `
            <tr class="${it.has_conflict ? "locked-row" : ""}">
              <td>
                <div style="font-weight:800;">
                  ${it.drug_key ? `<a href="#" data-open-drug="${it.drug_key}" style="color:var(--primary-dark);text-decoration:underline;">${escapeHtml(it.name)}</a>` : escapeHtml(it.name)}
                </div>
                <span class="badge badge-cat">${escapeHtml(it.cat)}</span>
              </td>
              <td><small>${escapeHtml(it.brand)}</small></td>
              <td>${highlightClinicalText(it.dose)}</td>
              <td>${calcPadviewWeightHint(it.calc)}</td>
              <td>
                ${it.has_conflict ? `<div style="margin-bottom:5px;"><span class="badge badge-critical">⚠️ 與實證衝突</span><div style="font-size:12px;margin-top:3px;line-height:1.45;">${escapeHtml(it.conflict_note)}</div></div>` : '<span class="badge badge-ok">與實證方向一致</span> '}
                <a href="${it.pdf_url}" target="_blank" rel="noopener" class="pdf-link-btn padview" style="margin-top:4px;padding:3px 8px;font-size:11.5px;">📄 乖乖 P.${it.page} ↗</a>
              </td>
            </tr>
          `
            )
            .join("")}
        </tbody>
      </table>
    `;

    $("padviewTableWrap").querySelectorAll("[data-open-drug]").forEach((a) => {
      a.addEventListener("click", (e) => {
        e.preventDefault();
        const drug = DATA.drugs.find((x) => x.key === a.dataset.openDrug);
        if (drug) openDetailModal("drug", drug);
      });
    });

    // Reference cards (P.15 ETT & BP, P.16 GCS)
    if ($("padviewRefCards") && !$("padviewRefCards").dataset.rendered) {
      $("padviewRefCards").dataset.rendered = "1";
      $("padviewRefCards").innerHTML = `
        <div class="card">
          <div class="card-header">
            <h2 class="card-title">🫁 氣管內管 ETT 參考表（乖乖手冊 P.15）</h2>
            <a href="pdfs/padview2022May25.pdf#page=15" target="_blank" rel="noopener" class="pdf-link-btn padview">📄 原檔 P.15 ↗</a>
          </div>
          <div class="conflict-banner" style="margin-top:0;margin-bottom:10px;">
            ⚠️ 衝突提醒（引用來自乖乖手冊 P.15）：乖乖手冊公式為無氣囊（Uncuffed）<b>4 + Age/4</b>（Croup 減 0.5 mm）；現代 PALS 實證建議優先使用<strong>有氣囊（Cuffed）氣管內管，公式為 3.5 + Age/4</strong>。
          </div>
          <table class="data-table">
            <thead><tr><th>年齡</th><th>體重</th><th>內徑 (mm)</th><th>固定深度 (cm)</th></tr></thead>
            <tbody>
              ${hb.ett_table.map((r) => `<tr><td><b>${r.age}</b></td><td>${r.wt}</td><td>${r.id}</td><td>${r.depth}</td></tr>`).join("")}
            </tbody>
          </table>
        </div>
        <div class="card">
          <div class="card-header">
            <h2 class="card-title">🩺 兒科高血壓百分位速查（乖乖手冊 P.15）</h2>
            <a href="pdfs/padview2022May25.pdf#page=15" target="_blank" rel="noopener" class="pdf-link-btn padview">📄 原檔 P.15 ↗</a>
          </div>
          <table class="data-table">
            <thead><tr><th>年齡層</th><th>偏高 (90–94%)</th><th>高血壓 (95–99%)</th><th>嚴重 (≥99%)</th></tr></thead>
            <tbody>
              ${hb.bp_table.map((r) => `<tr><td><b>${r.age}</b></td><td>${r.p90}</td><td>${r.p95}</td><td><span class="hl-danger">${r.p99}</span></td></tr>`).join("")}
            </tbody>
          </table>
          <div class="note-box info" style="margin-top:10px;">
            📘 另有<strong>兒科昏迷指數 GCS（&lt;4 歲 vs &gt;4 歲對照）</strong>，可直接點此查閱：<a href="pdfs/padview2022May25.pdf#page=16" target="_blank" rel="noopener" style="font-weight:800;color:var(--primary-dark);">開啟乖乖手冊第 16 頁 ↗</a>
          </div>
        </div>
      `;
    }
  }

  // --- TAB 4: Audit Report ---
  function renderAudit() {
    const sevClass = { critical: "badge-critical", warning: "badge-warning", info: "badge-info", ok: "badge-ok" };
    $("auditList").innerHTML = `
      <table class="data-table">
        <thead>
          <tr><th style="width:96px">狀態</th><th style="width:110px">臨床領域</th><th style="width:185px">檢核項目</th><th>原參考劑量／記載</th><th>DynaMed / UpToDate 實證比對結果</th><th>實證來源</th></tr>
        </thead>
        <tbody>
          ${DATA.audit_findings
            .map(
              (a) => `
            <tr>
              <td><span class="badge ${sevClass[a.severity]}">${a.tag}</span></td>
              <td><b>${escapeHtml(a.area)}</b></td>
              <td><b>${escapeHtml(a.item)}</b></td>
              <td>${escapeHtml(a.current_ref)}</td>
              <td>${highlightClinicalText(a.evidence_text)}</td>
              <td><small style="color:var(--text-muted)">${escapeHtml(a.ref_pdf)}</small></td>
            </tr>
          `
            )
            .join("")}
        </tbody>
      </table>
    `;
  }

  // --- TAB 5: Sources Manifest ---
  function renderSources() {
    const c = DATA.meta.counts;
    const total = c.uptodate_pdfs + c.dynamed_drug_pdfs + c.dynamed_topics + (c.padview_pdf || 0);
    $("sourcesBody").innerHTML = `
      <div class="grid-3" style="margin-bottom:16px;">
        <div class="stat-card blue">
          <div style="font-size:12px;color:var(--text-muted)">UpToDate 兒科急重症與藥典</div>
          <div style="font-size:26px;font-weight:800;color:var(--info)">${c.uptodate_pdfs} 份 PDF</div>
        </div>
        <div class="stat-card teal">
          <div style="font-size:12px;color:var(--text-muted)">DynaMed 兒科藥品專論</div>
          <div style="font-size:26px;font-weight:800;color:var(--primary-dark)">${c.dynamed_drug_pdfs} 份 PDF</div>
        </div>
        <div class="stat-card teal">
          <div style="font-size:12px;color:var(--text-muted)">DynaMed 兒科疾病指引</div>
          <div style="font-size:26px;font-weight:800;color:var(--ok)">${c.dynamed_topics} 份 PDF</div>
        </div>
        <div class="stat-card amber">
          <div style="font-size:12px;color:var(--text-muted)">台灣兒科《乖乖手冊》補充對照</div>
          <div style="font-size:22px;font-weight:800;color:var(--warn);margin-bottom:6px;">padview2022May25.pdf (16 頁)</div>
          <a href="pdfs/padview2022May25.pdf" target="_blank" rel="noopener" class="pdf-link-btn padview">📄 開啟乖乖手冊原檔 PDF ↗</a>
        </div>
      </div>
      <div class="note-box info">
        本網站所有劑量計算、藥典內容、ATC 碼對照與實證覆核報告，均 100% 嚴格依據上述共 <b>${total} 份實證原檔 PDF</b> 彙整建置。每筆藥品與疾病專論懸浮視窗底部皆提供<strong>直連原檔 PDF 超連結</strong>，看診有疑慮時可一鍵開啟原檔核對。
      </div>
    `;
  }

  // --- Global Instant Search ---
  function initGlobalSearch() {
    const input = $("globalSearch");
    const dd = $("searchDropdown");
    const clearBtn = $("searchClear");

    input.addEventListener("input", () => {
      const q = input.value.trim().toLowerCase();
      clearBtn.style.display = q ? "block" : "none";
      if (!q) {
        dd.style.display = "none";
        return;
      }

      const drugHits = DATA.drugs
        .filter(
          (d) =>
            d.name.toLowerCase().includes(q) ||
            (d.note || "").toLowerCase().includes(q) ||
            d.atc_codes.some((c) => c.toLowerCase().includes(q))
        )
        .slice(0, 8);

      const atcHits = Object.entries(DATA.atc4_labels)
        .filter(([k, v]) => k.toLowerCase().includes(q) || v.toLowerCase().includes(q))
        .slice(0, 5);

      const topicHits = DATA.topics
        .filter((t) => t.title.toLowerCase().includes(q) || (t.title_zh || "").toLowerCase().includes(q) || t.category.toLowerCase().includes(q))
        .slice(0, 6);

      const auditHits = DATA.audit_findings
        .filter((a) => a.item.toLowerCase().includes(q) || a.evidence_text.toLowerCase().includes(q) || a.current_ref.toLowerCase().includes(q))
        .slice(0, 4);

      let html = "";
      if (drugHits.length) {
        html += `<div class="sr-group-title">📖 小兒藥典 (${drugHits.length})</div>`;
        html += drugHits
          .map(
            (d) => `<div class="sr-item" data-jump-drug="${d.key}">
              <div><div class="sr-item-title">${escapeHtml(d.name)}</div><div class="sr-item-sub">${escapeHtml(d.note)}</div></div>
              <span class="badge badge-atc">${d.primary_atc || d.category}</span>
            </div>`
          )
          .join("");
      }
      if (atcHits.length) {
        html += `<div class="sr-group-title">🧬 ATC 同類藥物反查 (${atcHits.length})</div>`;
        html += atcHits
          .map(
            ([k, v]) => `<div class="sr-item" data-jump-atc="${k}" data-jump-atclbl="${escapeHtml(v)}">
              <div><div class="sr-item-title">${k} — ${escapeHtml(v)}</div><div class="sr-item-sub">點擊反查此類別全部相似藥物</div></div>
              <span class="badge badge-atc">反查同類</span>
            </div>`
          )
          .join("");
      }
      if (topicHits.length) {
        html += `<div class="sr-group-title">🩺 兒科疾病指引 (${topicHits.length})</div>`;
        html += topicHits
          .map(
            (t) => `<div class="sr-item" data-jump-topic="${t.key}">
              <div><div class="sr-item-title">${escapeHtml(t.title)}</div><div class="sr-item-sub">${escapeHtml(t.category)}</div></div>
              <span class="badge ${t.source_badge === "UpToDate" ? "badge-info" : "badge-ok"}">${t.source_badge}</span>
            </div>`
          )
          .join("");
      }
      if (auditHits.length) {
        html += `<div class="sr-group-title">🔍 實證覆核警訊 (${auditHits.length})</div>`;
        html += auditHits
          .map(
            (a) => `<div class="sr-item" data-jump-audit="1">
              <div><div class="sr-item-title">${escapeHtml(a.item)}</div><div class="sr-item-sub">${escapeHtml(a.evidence_text.slice(0, 88))}...</div></div>
              <span class="badge badge-critical">${a.tag}</span>
            </div>`
          )
          .join("");
      }

      if (!html) html = `<div style="padding:14px;color:var(--text-muted);font-size:13px;">查無「${escapeHtml(q)}」相關項目</div>`;
      dd.innerHTML = html;
      dd.style.display = "block";

      dd.querySelectorAll("[data-jump-drug]").forEach((el) => {
        el.addEventListener("click", () => {
          dd.style.display = "none";
          const drug = DATA.drugs.find((x) => x.key === el.dataset.jumpDrug);
          if (drug) openDetailModal("drug", drug);
        });
      });
      dd.querySelectorAll("[data-jump-atc]").forEach((el) => {
        el.addEventListener("click", () => {
          dd.style.display = "none";
          triggerAtcLookup(el.dataset.jumpAtc, el.dataset.jumpAtclbl);
        });
      });
      dd.querySelectorAll("[data-jump-topic]").forEach((el) => {
        el.addEventListener("click", () => {
          dd.style.display = "none";
          const topic = DATA.topics.find((x) => x.key === el.dataset.jumpTopic);
          if (topic) openDetailModal("topic", topic);
        });
      });
      dd.querySelectorAll("[data-jump-audit]").forEach((el) => {
        el.addEventListener("click", () => {
          dd.style.display = "none";
          switchTab("audit");
        });
      });
    });

    clearBtn.addEventListener("click", () => {
      input.value = "";
      clearBtn.style.display = "none";
      dd.style.display = "none";
    });
    document.addEventListener("click", (e) => {
      if (!e.target.closest(".search-wrap")) dd.style.display = "none";
    });
  }

  // --- Version Changelog Modal & Detail Modal Events ---
  function initModals() {
    $("verPill").textContent = DATA.meta.version;
    $("versionModalBody").innerHTML = DATA.changelog
      .map(
        (c) => `
      <div style="margin-bottom:14px;padding:14px 16px;border-radius:10px;background:var(--surface-alt);border:1px solid var(--border);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;gap:8px;flex-wrap:wrap;">
          <span style="font-size:15px;font-weight:800;color:var(--primary-dark);">${c.version} — ${escapeHtml(c.title)}</span>
          <span class="badge badge-cat">${c.date}</span>
        </div>
        <ul class="bullet-list">
          ${c.items.map((it) => `<li>${escapeHtml(it)}</li>`).join("")}
        </ul>
      </div>
    `
      )
      .join("");

    $("btnVersion").addEventListener("click", () => $("versionModal").classList.add("open"));
    $("closeVersionModal").addEventListener("click", () => $("versionModal").classList.remove("open"));
    $("versionModal").addEventListener("click", (e) => {
      if (e.target === $("versionModal")) $("versionModal").classList.remove("open");
    });

    $("closeDetailModal").addEventListener("click", closeDetailModal);
    $("detailModal").addEventListener("click", (e) => {
      if (e.target === $("detailModal")) closeDetailModal();
    });
    $("modalLangToggle").querySelectorAll(".seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        modalLang = btn.dataset.lang;
        renderDetailModal();
      });
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closeDetailModal();
        $("versionModal").classList.remove("open");
      }
    });
  }

  // --- Tab Switching ---
  function switchTab(tabName) {
    $("navTabs").querySelectorAll(".nav-tab").forEach((t) => {
      t.classList.toggle("active", t.dataset.tab === tabName);
    });
    document.querySelectorAll(".tab-panel").forEach((p) => {
      p.classList.toggle("active", p.id === "tab-" + tabName);
    });
  }

  // --- Wire Events & Boot ---
  $("navTabs").querySelectorAll(".nav-tab").forEach((t) => {
    t.addEventListener("click", () => switchTab(t.dataset.tab));
  });

  $("ptWeight").addEventListener("input", () => {
    weightKg = Math.max(0.5, parseFloat($("ptWeight").value) || 15);
    updateAllCalcs();
  });
  $("ptAge").addEventListener("input", () => {
    ageValue = Math.max(0, parseFloat($("ptAge").value) || 0);
    updateAllCalcs();
  });
  $("ptAgeUnit").addEventListener("change", () => {
    ageUnit = $("ptAgeUnit").value;
    updateAllCalcs();
  });

  $("weightPresets").querySelectorAll(".preset-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      $("weightPresets").querySelectorAll(".preset-chip").forEach((c) => c.classList.remove("active"));
      chip.classList.add("active");
      weightKg = parseFloat(chip.dataset.w);
      ageValue = parseFloat(chip.dataset.a);
      ageUnit = chip.dataset.u;
      $("ptWeight").value = weightKg;
      $("ptAge").value = ageValue;
      $("ptAgeUnit").value = ageUnit;
      updateAllCalcs();
    });
  });

  $("drugLocalFilter").addEventListener("input", renderDrugList);
  $("topicLocalFilter").addEventListener("input", renderTopicList);
  if ($("padviewFilter")) $("padviewFilter").addEventListener("input", renderPadviewTable);
  if ($("padviewConflictOnly")) $("padviewConflictOnly").addEventListener("change", renderPadviewTable);
  $("btnClearAtc").addEventListener("click", () => {
    activeAtcFilter = null;
    $("atcBanner").classList.remove("show");
    renderDrugList();
  });

  // Sort mode toggle
  $("drugSortGroup").querySelectorAll(".seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      drugSortMode = btn.dataset.sort;
      $("drugSortGroup").querySelectorAll(".seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
      renderDrugList();
    });
  });

  // Vital signs mode toggle
  $("vitalsModeGroup").querySelectorAll(".seg-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      vitalsMode = btn.dataset.vmode;
      $("vitalsModeGroup").querySelectorAll(".seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
      renderVitalsSection();
    });
  });

  // Vaccine mode toggle
  $("vaxModeGroup").querySelectorAll(".seg-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      vaxMode = btn.dataset.xmode;
      $("vaxModeGroup").querySelectorAll(".seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
      renderVaxSection();
    });
  });

  $("badgeDrugs").textContent = DATA.drugs.length;
  $("badgeTopics").textContent = DATA.topics.length;
  if ($("badgePadview") && DATA.padview_handbook) $("badgePadview").textContent = DATA.padview_handbook.items.length;

  initTheme();
  initCollapsibleCards();
  updateAllCalcs();
  renderDrugCategories();
  renderDrugList();
  renderTopicCategories();
  renderTopicList();
  renderPadviewCategories();
  renderPadviewTable();
  renderAudit();
  renderSources();
  initGlobalSearch();
  initModals();
})();
