/* A small Supabase-compatible store for the isolated UI preview. */
function createPreviewClient() {
  const key = 'ddr-preview-records-v1';
  function read() {
    const records = JSON.parse(localStorage.getItem(key) || '{}');
    if (!records || Array.isArray(records) || typeof records !== 'object') throw new Error('テスト保存データを読めません');
    return records;
  }
  function write(records) { localStorage.setItem(key, JSON.stringify(records)); }
  return {
    from(table) {
      if (table !== 'skill_data') throw new Error('Unknown preview table');
      let payload, uuid;
      const query = {
        insert(value) { payload = value; return query; },
        select() { return query; },
        eq(field, value) { if (field === 'uuid') uuid = value; return query; },
        async single() {
          try {
            const records = read();
            if (payload) {
              uuid = crypto.randomUUID();
              const now = new Date().toISOString();
              records[uuid] = { uuid, data: payload.data, updated_at: now, last_accessed: now };
              write(records);
            }
            return records[uuid]
              ? { data: JSON.parse(JSON.stringify(records[uuid])), error: null }
              : { data: null, error: { message: 'このブラウザに保存されていません' } };
          } catch (error) { return { data: null, error: { message: error.message } }; }
        },
      };
      return query;
    },
    async rpc(name, { record_uuid }) {
      try {
        const records = read();
        if (records[record_uuid]) {
          records[record_uuid].last_accessed = new Date().toISOString();
          write(records);
        }
        return { error: null };
      } catch (error) { return { error: { message: error.message } }; }
    },
  };
}

function trySample() {
  const data={
    CLASSIC: [{ name: "I'm so Happy", diff: 'EXPERT', style: 'SP', level: 16, rankIdx: 8, fs: 917, date: '0000-00-00' }],
    WHITE: [{ name: 'サンプル WHITE', diff: 'CHALLENGE', style: 'SP', level: 17, rankIdx: 9, fs: 977, date: '0000-00-00' }],
    GOLD: [{ name: 'サンプル GOLD', diff: 'EXPERT', style: 'SP', level: 18, rankIdx: 8, fs: 962, date: '0000-00-00' }],
  };
  for(const cat of ['CLASSIC','WHITE','GOLD']){
    const seed=data[cat][0];
    for(let i=1;i<30;i++){
      const level=15+i%4,rankIdx=7+i%3;
      data[cat].push({name:`サンプル ${cat} ${String(i+1).padStart(2,'0')}`,diff:'EXPERT',style:'SP',level,rankIdx,fs:FLARE_TABLE[level][rankIdx],date:'0000-00-00'});
    }
  }
  return receiveActualImport(data,null,'','');
}
