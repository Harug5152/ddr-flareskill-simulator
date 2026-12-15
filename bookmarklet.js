function ddrImportBookmarklet(SIMULATOR_URL) {
  try {
  var LS_KEY = 'ddr_flare_uuid_' + new URL(SIMULATOR_URL).origin;
  function getLastUuid() { try { return localStorage.getItem(LS_KEY) || ''; } catch (_) { return ''; } }

  // ---- Extract data ----
  // 2026年公式ページリニューアル対応:
  //   旧: <tr class="flareskill_{classic|white|gold}_table"> の td[0..4]
  //   新: <table class="table-ui compact theme-{classic|white|gold}"> 内の
  //       <tr class="data"> に td.chart / td.skill-value / td.flare-rank
  //   曲名は .music-name、難易度は .diff の class 属性、レベルは .level に格納
  //   日付カラムは廃止 → skillData 互換のため '0000-00-00' 固定
  var CATS = [
    {theme:'theme-classic', name:'CLASSIC'},
    {theme:'theme-white',   name:'WHITE'},
    {theme:'theme-gold',    name:'GOLD'},
  ];
  var DIFFS = ['BEGINNER','BASIC','DIFFICULT','EXPERT','CHALLENGE'];
  function imgToRankIdx(src) {
    if (!src) return 0;
    if (src.indexOf('flare_ex') >= 0) return 10;
    var m = src.match(/flare_(\d+)/);
    return m ? parseInt(m[1]) : 0;
  }
  var style = location.href.indexOf('flare_data_double') >= 0 ? 'DP' : 'SP';

  var result = {CLASSIC:[], WHITE:[], GOLD:[]};
  for (var i=0; i<CATS.length; i++) {
    var cat = CATS[i];
    var table = document.querySelector('table.' + cat.theme);
    if (!table) continue;
    var rows = table.querySelectorAll('tbody tr.data');
    for (var j=0; j<rows.length; j++) {
      var row = rows[j];
      var nameEl = row.querySelector('td.chart .music-name');
      var name = nameEl ? (nameEl.textContent||'').trim() : '';
      if (!name) continue;
      if (name.indexOf('Steps to the Star') >= 0) continue;
      var diffEl = row.querySelector('td.chart .diff');
      if (!diffEl) continue;
      var diff = '';
      for (var k=0; k<DIFFS.length; k++) {
        if (diffEl.classList.contains(DIFFS[k])) { diff = DIFFS[k]; break; }
      }
      if (!diff) continue;
      var levelEl = diffEl.querySelector('.level');
      var lm = levelEl ? (levelEl.textContent||'').match(/Lv\.?(\d+)/i) : null;
      var level = lm ? parseInt(lm[1]) : 1;
      var img = row.querySelector('td.flare-rank img');
      var rankIdx = imgToRankIdx(img ? img.src : '');
      var fsEl = row.querySelector('td.skill-value');
      var fs = parseInt((fsEl ? fsEl.textContent : '0')||'0') || 0;
      result[cat.name].push({name:name, diff:diff, style:style, level:level, rankIdx:rankIdx, fs:fs, date:'0000-00-00'});
    }
  }

  var total = result.CLASSIC.length + result.WHITE.length + result.GOLD.length;
  if (total === 0) {
    alert('フレアスキルデータが見つかりません。\nDDR公式のフレアスキル対象楽曲ページで実行してください。');
    return;
  }

  // ---- Transfer to simulator UI ----
  // 保存・親指定・省略曲の対応付けは、すべてシミュレータ画面で行う。
  var simulatorOrigin = new URL(SIMULATOR_URL).origin;
  var child = window.open(SIMULATOR_URL + '?import=actual', '_blank');
  if (!child) {
    alert('シミュレータ画面を開けませんでした。ポップアップを許可してください。');
    return;
  }
  var payload = {
    type: 'ddr-flare-actual-import',
    data: result,
    suggestedParentUuid: getLastUuid()
  };
  var attempts = 0;
  var timer = setInterval(function() {
    if (child.closed || ++attempts > 120) { clearInterval(timer); window.removeEventListener('message', onMessage); return; }
    child.postMessage(payload, simulatorOrigin);
  }, 500);
  function onMessage(ev) {
    if (ev.origin !== simulatorOrigin || ev.source !== child || !ev.data) return;
    if (ev.data.type === 'ddr-flare-actual-import-ready') {
      clearInterval(timer);
      setTimeout(function() { window.removeEventListener('message', onMessage); }, 30 * 60 * 1000);
    } else if (ev.data.type === 'ddr-flare-actual-import-saved' && ev.data.uuid) {
      try { localStorage.setItem(LS_KEY, ev.data.uuid); } catch (_) {}
      window.removeEventListener('message', onMessage);
    }
  }
  window.addEventListener('message', onMessage);
  } catch (error) {
    alert('取り込みを開始できませんでした: ' + error.message);
  }
}

function bookmarkletCode() {
  const source=ddrImportBookmarklet.toString().replace(/^\s*\/\/.*$/gm,'').replace(/[\r\n]+/g,' ');
  return 'javascript:void((' + source + ')(' + JSON.stringify(location.origin + location.pathname) + '))';
}
