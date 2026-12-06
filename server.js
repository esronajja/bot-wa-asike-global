const express = require('express');
const fs = require('fs');
const path = require('path');
const pino = require('pino');
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion
} = require('@whiskeysockets/baileys');
const { GoogleGenAI } = require('@google/genai');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const DB_FILE = path.join(__dirname, 'database.json');
const ADMIN_PASSWORD = process.env.ADMIN_PASS || 'kapal123';

app.get('/health', (req, res) => {
  res.status(200).send('OK');
});

function getWIBRealTime(customDate = null) {
  const now = customDate ? new Date(customDate) : new Date();

  const tanggalISO = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(now);

  const hariTanggalTahun = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric'
  }).format(now);

  const waktu =
    new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    })
      .format(now)
      .replace('.', ':') + ' WIB';

  return {
    tanggalISO,
    hariTanggalTahun,
    waktu,
    timestamp: now.getTime()
  };
}

const defaultShipParticulars = {
  shipName: 'MV. ASIKE GLOBAL',
  nationality: 'INDONESIA',
  portOfRegistry: 'JAKARTA',
  callSign: 'POOT',
  officialNumber: 'No.21634-94-C',
  imoNumber: '9108582',
  mmsi: '525005105',
  owner: 'PT. MANDIRI SEJAHTERA ABADI LINE',
  classification: 'BKI',
  builder: 'HIGAKI ZOSEN SHIPBUILDING CO., LTD. JAPAN',
  shipType: 'GENERAL CARGO / BULK CARRIER',
  loa: 98.66,
  lbp: 89.95,
  registerLength: 99.211,
  breadthMould: 18.0,
  depthMould: '11.40 / 7.00',
  summerDraft: 6.654,
  deadweightTon: 6174.23,
  grossTonnage: 5284.0,
  netTonnage: 1771.0,
  grainCapacityM3: 10022.88,
  baleCapacityM3: 9124.52,
  displacementSummerTon: 8712.899,
  lightWeightTon: 2538.66,
  hatchNo1: '22.75 m x 12.40 m',
  hatchNo2: '24.50 m x 12.40 m',
  derrickBoom: 'No.1: 25 Ton x 19.5 m | No.2: 30 Ton x 19.5 m | No.3: 30 Ton x 19.5 m | No.4: 25 Ton x 19.5 m',
  mainEngine: 'HANSHIN LH41L (MCO 3,300 PS / NCO 2,805 PS)',
  serviceSpeedKnots: 11.5,
  bunkerAndConstantTon: 250,
  defaultRateTonPerHour: 125
};

const defaultDB = {
  settings: {
    botActive: true,
    geminiApiKey: process.env.GEMINI_API_KEY || '',
    shipName: 'MV. ASIKE GLOBAL',
    unit: 'Ton',
    privateChatMode: 'prefix',
    prefix: '.',
    humanTakeoverMinutes: 30,
    allowedNumbers: []
  },
  shipParticulars: defaultShipParticulars,
  templates: {
    headerLaporan: '*LAPORAN OPERASIONAL MUATAN - {kapal}*\nWaktu Laporan: {hari_tanggal_tahun} | {jam_sekarang}\n----------------------------------------',
    isiLaporan: '*RINGKASAN MUATAN HARI INI*\n- Muat (Masuk): {muat_hari_ini} {satuan}\n- Bongkar (Keluar): {bongkar_hari_ini} {satuan}\n- Balance Hari Ini: {balance_hari_ini} {satuan}\n- Total Muatan di Kapal: {total_di_kapal} {satuan}\n- Sisa Kapasitas Muat (DWCC): {sisa_kapasitas} {satuan}\n- Rata-Rata Kecepatan Kerja: {rate_per_jam} {satuan}/jam\n- Perkiraan Selesai (ETC): {perkiraan_selesai}\n\n*STATUS PALKA & DEREK HARI INI*\n- Buka Palka: {jml_buka_palka} kali\n- Tutup Palka: {jml_tutup_palka} kali\n- Main Derek: {jml_main_derek} kali\n- Tutup Palka (Hujan): {jml_tutup_hujan} kali ({durasi_hujan})\n- Istirahat Kerja: {jml_istirahat} kali ({durasi_istirahat})\n- Status Penyelesaian: {status_penyelesaian}\n\n*AKTIVITAS TERAKHIR*\n- Kegiatan: {last_kegiatan}\n- Lokasi: {last_tempat}\n- Waktu: {last_hari_tanggal} pukul {last_waktu}',
    footerLaporan: '----------------------------------------\nData operasional diperbarui secara real-time.',
    inputBerhasil: '*CATATAN OPERASIONAL TERSIMPAN*\n- Kegiatan: {kegiatan}\n- Lokasi: {tempat}\n- Waktu: {hari_tanggal_tahun} | {waktu}\n- Balance Hari Ini: {balance_hari_ini} {satuan}\n- Perkiraan Selesai: {perkiraan_selesai}',
    systemPromptAI: 'Kamu adalah Perwira Jaga Operasional (Duty Officer) di kapal MV. ASIKE GLOBAL yang menjawab pesan WhatsApp secara profesional, formal, tegas, dan akurat. ATURAN MUTLAK: (1) JANGAN PERNAH menggunakan ikon, simbol grafis, atau emotikon dalam bentuk apa pun. (2) JANGAN PERNAH menyebut kata AI, kecerdasan buatan, bot, asisten virtual, atau sistem otomatis; jawablah selayaknya laporan resmi perwira kapal. (3) Selalu gunakan satuan Ton (jangan pernah gunakan MT). (4) Gunakan data real-time muatan, log buka/tutup palka, main derek, istirahat, hujan, selesai bongkar/muat, serta hasil perhitungan perkiraan selesai (ETC) yang diberikan.'
  },
  cargoLogs: [],
  opsLogs: []
};

function loadDB() {
  if (!fs.existsSync(DB_FILE)) {
    fs.writeFileSync(DB_FILE, JSON.stringify(defaultDB, null, 2));
    return defaultDB;
  }
  const existing = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  const spExisting = existing.shipParticulars || {};
  return {
    ...defaultDB,
    ...existing,
    settings: { ...defaultDB.settings, ...(existing.settings || {}), unit: 'Ton' },
    shipParticulars: { ...defaultShipParticulars, ...spExisting },
    templates: { ...defaultDB.templates, ...(existing.templates || {}) },
    cargoLogs: (existing.cargoLogs || []).map((l) => ({ ...l, satuan: 'Ton' })),
    opsLogs: existing.opsLogs || []
  };
}

function saveDB(data) {
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
}

const manualReplyCooldown = new Map();
const botSentMessageIds = new Set();

function formatDurationMinutes(totalMins) {
  if (!totalMins || totalMins <= 0) return '0 menit';
  const jam = Math.floor(totalMins / 60);
  const menit = Math.round(totalMins % 60);
  if (jam > 0 && menit > 0) return `${jam} jam ${menit} menit`;
  if (jam > 0) return `${jam} jam`;
  return `${menit} menit`;
}

function getOperationalSummary(db) {
  const nowWIB = getWIBRealTime();
  const today = nowWIB.tanggalISO;
  const sp = db.shipParticulars || defaultShipParticulars;

  const logsToday = db.cargoLogs.filter((l) => (l.tanggalISO || l.tanggal) === today);
  const opsToday = db.opsLogs.filter((o) => o.tanggalISO === today);

  const muatHariIni = Number(
    logsToday.filter((l) => l.tipe === 'MUAT').reduce((sum, l) => sum + Number(l.jumlah), 0).toFixed(2)
  );
  const bongkarHariIni = Number(
    logsToday.filter((l) => l.tipe === 'BONGKAR').reduce((sum, l) => sum + Number(l.jumlah), 0).toFixed(2)
  );

  const totalMuatSemua = db.cargoLogs
    .filter((l) => l.tipe === 'MUAT')
    .reduce((sum, l) => sum + Number(l.jumlah), 0);
  const totalBongkarSemua = db.cargoLogs
    .filter((l) => l.tipe === 'BONGKAR')
    .reduce((sum, l) => sum + Number(l.jumlah), 0);

  const totalDiKapal = Number(Math.max(0, totalMuatSemua - totalBongkarSemua).toFixed(2));
  const balanceHariIni = Number((muatHariIni - bongkarHariIni).toFixed(2));

  const dwt = Number(sp.deadweightTon || 6174.23);
  const bunkerConst = Number(sp.bunkerAndConstantTon || 250);
  const dwcc = Number((dwt - bunkerConst).toFixed(2));
  const sisaKapasitas = Number(Math.max(0, dwcc - totalDiKapal).toFixed(2));

  const jmlBukaPalka = opsToday.filter((o) => o.jenis === 'BUKA_PALKA').length;
  const jmlTutupPalka = opsToday.filter((o) => o.jenis === 'TUTUP_PALKA').length;
  const jmlMainDerek = opsToday.filter((o) => o.jenis === 'MAIN_DEREK').length;
  const jmlTutupHujan = opsToday.filter((o) => o.jenis === 'TUTUP_HUJAN').length;
  const jmlIstirahat = opsToday.filter((o) => o.jenis === 'ISTIRAHAT').length;

  const sortedOps = [...opsToday].sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
  let menitHujan = 0;
  let menitIstirahat = 0;

  for (let i = 0; i < sortedOps.length; i++) {
    const curr = sortedOps[i];
    const nextTs = sortedOps[i + 1]?.timestamp || nowWIB.timestamp;
    const diffMins = Math.max(0, (nextTs - (curr.timestamp || nextTs)) / 60000);
    if (curr.jenis === 'TUTUP_HUJAN') menitHujan += diffMins;
    if (curr.jenis === 'ISTIRAHAT') menitIstirahat += diffMins;
  }

  const lastSelesai = [...opsToday]
    .reverse()
    .find((o) => o.jenis === 'SELESAI_MUAT' || o.jenis === 'SELESAI_BONGKAR');

  const statusPenyelesaian = lastSelesai
    ? `${lastSelesai.label} (${lastSelesai.tempat} - ${lastSelesai.waktu})`
    : 'Masih Berjalan / Belum Selesai';

  const lastCargo = db.cargoLogs[db.cargoLogs.length - 1] || null;
  const lastOps = db.opsLogs[db.opsLogs.length - 1] || null;
  let lastActivity = null;

  if (lastCargo && lastOps) {
    lastActivity =
      (lastCargo.timestamp || 0) >= (lastOps.timestamp || 0)
        ? {
            kegiatan: `${lastCargo.tipe} ${Number(lastCargo.jumlah).toLocaleString('id-ID')} Ton`,
            tempat: lastCargo.tempat,
            hariTanggal: lastCargo.hariTanggal || lastCargo.tanggal,
            waktu: lastCargo.waktu
          }
        : {
            kegiatan: lastOps.label,
            tempat: lastOps.tempat,
            hariTanggal: lastOps.hariTanggal,
            waktu: lastOps.waktu
          };
  } else if (lastCargo) {
    lastActivity = {
      kegiatan: `${lastCargo.tipe} ${Number(lastCargo.jumlah).toLocaleString('id-ID')} Ton`,
      tempat: lastCargo.tempat,
      hariTanggal: lastCargo.hariTanggal || lastCargo.tanggal,
      waktu: lastCargo.waktu
    };
  } else if (lastOps) {
    lastActivity = {
      kegiatan: lastOps.label,
      tempat: lastOps.tempat,
      hariTanggal: lastOps.hariTanggal,
      waktu: lastOps.waktu
    };
  }

  const activeMode = lastCargo ? lastCargo.tipe : 'MUAT';
  let ratePerJam = Number(sp.defaultRateTonPerHour || 125);

  const cargoTimestamps = logsToday.map((l) => l.timestamp).filter(Boolean);
  const startWorkTs =
    sortedOps.find((o) => o.jenis === 'BUKA_PALKA' || o.jenis === 'MAIN_DEREK')?.timestamp ||
    (cargoTimestamps.length > 0 ? Math.min(...cargoTimestamps) : null);

  const tonHariIniAktif = activeMode === 'MUAT' ? muatHariIni : bongkarHariIni;
  if (startWorkTs && tonHariIniAktif > 0) {
    const grossHours = (nowWIB.timestamp - startWorkTs) / 3600000;
    const delayHours = (menitHujan + menitIstirahat) / 60;
    const netWorkingHours = Math.max(0.25, grossHours - delayHours);
    if (grossHours >= 0.2) {
      ratePerJam = Number((tonHariIniAktif / netWorkingHours).toFixed(1));
    }
  }

  let perkiraanSelesai = 'Menunggu data muatan awal';
  if (lastSelesai) {
    perkiraanSelesai = `Telah Selesai pada ${lastSelesai.hariTanggal} pukul ${lastSelesai.waktu}`;
  } else if (activeMode === 'MUAT') {
    if (sisaKapasitas <= 0) {
      perkiraanSelesai = 'Kapasitas maksimal DWCC telah tercapai';
    } else if (ratePerJam > 0) {
      const jamTersisa = sisaKapasitas / ratePerJam;
      const etcDate = new Date(nowWIB.timestamp + jamTersisa * 3600000);
      const etcWIB = getWIBRealTime(etcDate);
      perkiraanSelesai = `${etcWIB.hariTanggalTahun} pukul ${etcWIB.waktu} (sisa ${sisaKapasitas.toLocaleString('id-ID')} Ton, estimasi ${jamTersisa.toFixed(1)} jam)`;
    }
  } else if (activeMode === 'BONGKAR') {
    if (totalDiKapal <= 0) {
      perkiraanSelesai = 'Seluruh muatan di kapal telah selesai dibongkar';
    } else if (ratePerJam > 0) {
      const jamTersisa = totalDiKapal / ratePerJam;
      const etcDate = new Date(nowWIB.timestamp + jamTersisa * 3600000);
      const etcWIB = getWIBRealTime(etcDate);
      perkiraanSelesai = `${etcWIB.hariTanggalTahun} pukul ${etcWIB.waktu} (sisa ${totalDiKapal.toLocaleString('id-ID')} Ton, estimasi ${jamTersisa.toFixed(1)} jam)`;
    }
  }

  return {
    nowWIB,
    muatHariIni,
    bongkarHariIni,
    balanceHariIni,
    totalDiKapal,
    dwt,
    dwcc,
    sisaKapasitas,
    jmlBukaPalka,
    jmlTutupPalka,
    jmlMainDerek,
    jmlTutupHujan,
    jmlIstirahat,
    durasiHujan: formatDurationMinutes(menitHujan),
    durasiIstirahat: formatDurationMinutes(menitIstirahat),
    statusPenyelesaian,
    ratePerJam,
    perkiraanSelesai,
    lastActivity
  };
}

function stripEmojis(str) {
  return String(str || '').replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}]/gu, '').trim();
}

function formatTemplateReport(db) {
  const s = getOperationalSummary(db);
  const cfg = db.settings;
  const tpl = db.templates;

  const replaceVars = (str) =>
    str
      .replace(/{kapal}/g, cfg.shipName)
      .replace(/{hari_tanggal_tahun}/g, s.nowWIB.hariTanggalTahun)
      .replace(/{tanggal}/g, s.nowWIB.hariTanggalTahun)
      .replace(/{jam_sekarang}/g, s.nowWIB.waktu)
      .replace(/{muat_hari_ini}/g, s.muatHariIni.toLocaleString('id-ID'))
      .replace(/{bongkar_hari_ini}/g, s.bongkarHariIni.toLocaleString('id-ID'))
      .replace(/{balance_hari_ini}/g, s.balanceHariIni.toLocaleString('id-ID'))
      .replace(/{total_di_kapal}/g, s.totalDiKapal.toLocaleString('id-ID'))
      .replace(/{dwt}/g, s.dwt.toLocaleString('id-ID'))
      .replace(/{dwcc}/g, s.dwcc.toLocaleString('id-ID'))
      .replace(/{sisa_kapasitas}/g, s.sisaKapasitas.toLocaleString('id-ID'))
      .replace(/{satuan}/g, 'Ton')
      .replace(/{rate_per_jam}/g, s.ratePerJam.toLocaleString('id-ID'))
      .replace(/{perkiraan_selesai}/g, s.perkiraanSelesai)
      .replace(/{jml_buka_palka}/g, String(s.jmlBukaPalka))
      .replace(/{jml_tutup_palka}/g, String(s.jmlTutupPalka))
      .replace(/{jml_main_derek}/g, String(s.jmlMainDerek))
      .replace(/{jml_tutup_hujan}/g, String(s.jmlTutupHujan))
      .replace(/{durasi_hujan}/g, s.durasiHujan)
      .replace(/{jml_istirahat}/g, String(s.jmlIstirahat))
      .replace(/{durasi_istirahat}/g, s.durasiIstirahat)
      .replace(/{status_penyelesaian}/g, s.statusPenyelesaian)
      .replace(/{last_kegiatan}/g, s.lastActivity ? s.lastActivity.kegiatan : '-')
      .replace(/{last_tempat}/g, s.lastActivity ? s.lastActivity.tempat : '-')
      .replace(/{last_hari_tanggal}/g, s.lastActivity ? s.lastActivity.hariTanggal : '-')
      .replace(/{last_waktu}/g, s.lastActivity ? s.lastActivity.waktu : '-');

  const rawOut = `${replaceVars(tpl.headerLaporan)}\n${replaceVars(tpl.isiLaporan)}\n${replaceVars(tpl.footerLaporan)}`;
  return stripEmojis(rawOut);
}

async function askSmartResponse(userText, db) {
  const s = getOperationalSummary(db);
  const formattedTemplate = formatTemplateReport(db);
  const sp = db.shipParticulars || defaultShipParticulars;

  const lower = userText.toLowerCase();
  if (!db.settings.geminiApiKey || lower === 'laporan' || lower === 'status' || lower === 'rekap') {
    return formattedTemplate;
  }

  try {
    const ai = new GoogleGenAI({ apiKey: db.settings.geminiApiKey });

    const cargoHistoryText = db.cargoLogs
      .slice(-20)
      .map((l) => `- [${l.hariTanggal || l.tanggal} | ${l.waktu}] ${l.tipe}: ${l.jumlah} Ton | Tempat: ${l.tempat} | Catatan: ${l.catatan || '-'}`)
      .join('\n');

    const opsHistoryText = db.opsLogs
      .slice(-25)
      .map((o) => `- [${o.hariTanggal} | ${o.waktu}] ${o.label} | Tempat: ${o.tempat} | Keterangan: ${o.keterangan || '-'}`)
      .join('\n');

    const prompt = `
PERAN & ATURAN WAJIB:
${db.templates.systemPromptAI}

WAKTU REAL-TIME SAAT INI:
${s.nowWIB.hariTanggalTahun} pukul ${s.nowWIB.waktu}

TEMPLATE LAPORAN STANDAR:
"""
${formattedTemplate}
"""

SHIP PARTICULARS (${sp.shipName}):
- Tipe: ${sp.shipType} | Class: ${sp.classification} | IMO: ${sp.imoNumber} | Call Sign: ${sp.callSign}
- Summer Draft: ${sp.summerDraft} m | Summer DWT: ${sp.deadweightTon} Ton | DWCC: ${s.dwcc} Ton
- Displacement: ${sp.displacementSummerTon} Ton | Light Weight: ${sp.lightWeightTon} Ton
- Grain Capacity: ${sp.grainCapacityM3} m3 | Bale Capacity: ${sp.baleCapacityM3} m3
- Hatch No.1: ${sp.hatchNo1} | Hatch No.2: ${sp.hatchNo2}
- Derrick Boom: ${sp.derrickBoom}

RINGKASAN DATA HARI INI (${s.nowWIB.hariTanggalTahun}):
- Muat (Masuk) Hari Ini: ${s.muatHariIni} Ton
- Bongkar (Keluar) Hari Ini: ${s.bongkarHariIni} Ton
- Balance Hari Ini: ${s.balanceHariIni} Ton
- Total Muatan di Kapal: ${s.totalDiKapal} Ton
- Sisa Kapasitas Muat (DWCC): ${s.sisaKapasitas} Ton
- Kecepatan Kerja Rata-Rata: ${s.ratePerJam} Ton/jam
- Perkiraan Selesai (ETC): ${s.perkiraanSelesai}
- Buka Palka: ${s.jmlBukaPalka} kali | Tutup Palka: ${s.jmlTutupPalka} kali | Main Derek: ${s.jmlMainDerek} kali
- Tutup Palka Karena Hujan: ${s.jmlTutupHujan} kali (${s.durasiHujan})
- Istirahat Kerja: ${s.jmlIstirahat} kali (${s.durasiIstirahat})
- Status Selesai Bongkar/Muat: ${s.statusPenyelesaian}

LOG OPERASIONAL PALKA, DEREK, HUJAN, ISTIRAHAT & SELESAI:
${opsHistoryText || 'Belum ada catatan operasional.'}

LOG MUAT & BONGKAR TERBARU:
${cargoHistoryText || 'Belum ada catatan muatan.'}

PERTANYAAN DARI CHAT PRIBADI:
"${userText}"
`;

    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: prompt,
      config: {
        temperature: 0.2,
        thinkingConfig: { thinkingBudget: 0 }
      }
    });

    return stripEmojis(response.text || formattedTemplate);
  } catch (err) {
    console.error('Response Engine Error:', err.message);
    return formattedTemplate;
  }
}

let waSocket = null;
let waStatus = 'DISCONNECTED';
let latestPairingCode = '';

async function connectWhatsApp() {
  const { state, saveCreds } = await useMultiFileAuthState('auth_info_baileys');
  const { version } = await fetchLatestBaileysVersion();

  waSocket = makeWASocket({
    version,
    logger: pino({ level: 'silent' }),
    printQRInTerminal: false,
    browser: ['Ubuntu', 'Chrome', '20.0.04'],
    auth: state
  });

  waSocket.ev.on('creds.update', saveCreds);

  waSocket.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update;
    if (qr) {
      waStatus = 'WAITING_AUTH';
    }
    if (connection === 'close') {
      waStatus = 'DISCONNECTED';
      const shouldReconnect =
        lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut;
      if (shouldReconnect) {
        setTimeout(connectWhatsApp, 3000);
      }
    } else if (connection === 'open') {
      waStatus = 'CONNECTED';
      latestPairingCode = '';
      console.log('WhatsApp Terhubung - Sistem Operasional MV. ASIKE GLOBAL Aktif.');
    }
  });

  waSocket.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;
    const msg = messages[0];
    if (!msg.message) return;

    const remoteJid = msg.key.remoteJid || '';
    const isFromMe = msg.key.fromMe;
    const msgId = msg.key.id;

    if (
      remoteJid.endsWith('@g.us') ||
      remoteJid === 'status@broadcast' ||
      remoteJid.endsWith('@newsletter')
    ) {
      return;
    }

    if (botSentMessageIds.has(msgId)) {
      botSentMessageIds.delete(msgId);
      return;
    }

    const db = loadDB();
    const myNumber = waSocket.user?.id ? waSocket.user.id.split(':')[0] : '';
    const senderNumber = remoteJid.split('@')[0];
    const isSelfChat = senderNumber === myNumber;

    if (isFromMe && !isSelfChat) {
      const pauseMs = (db.settings.humanTakeoverMinutes || 30) * 60 * 1000;
      manualReplyCooldown.set(senderNumber, Date.now() + pauseMs);
      return;
    }

    if (!db.settings.botActive) return;

    if (manualReplyCooldown.has(senderNumber)) {
      if (Date.now() < manualReplyCooldown.get(senderNumber)) {
        return;
      } else {
        manualReplyCooldown.delete(senderNumber);
      }
    }

    const text =
      msg.message.conversation ||
      msg.message.extendedTextMessage?.text ||
      '';
    if (!text.trim()) return;

    const cleanAllowed = (db.settings.allowedNumbers || []).map((n) =>
      n.replace(/\D/g, '').replace(/^0/, '62')
    );
    const isWhitelisted = isSelfChat || cleanAllowed.includes(senderNumber);

    if (db.settings.privateChatMode === 'whitelist' && !isWhitelisted) {
      return;
    }

    let cleanText = text.trim();
    const pfx = db.settings.prefix || '.';

    if (db.settings.privateChatMode === 'prefix' && !isSelfChat) {
      if (!cleanText.startsWith(pfx)) return;
      cleanText = cleanText.slice(pfx.length).trim();
    } else if (isSelfChat && cleanText.startsWith(pfx)) {
      cleanText = cleanText.slice(pfx.length).trim();
    }

    const wibNow = getWIBRealTime();

    const cargoMatch = cleanText.match(/^(?:input\s+)?(muat|bongkar)\s+([0-9.,]+)(?:\s*\|\s*(.+))?$/i);
    if (cargoMatch) {
      const tipeInput = cargoMatch[1].toUpperCase();
      const jumlahInput = parseFloat(cargoMatch[2].replace(',', '.'));
      const tempat = (cargoMatch[3] || 'Dermaga Utama').trim();

      if (!isNaN(jumlahInput) && jumlahInput > 0) {
        db.cargoLogs.push({
          id: Date.now(),
          tipe: tipeInput,
          jumlah: jumlahInput,
          satuan: 'Ton',
          tempat,
          hariTanggal: wibNow.hariTanggalTahun,
          tanggalISO: wibNow.tanggalISO,
          tanggal: wibNow.tanggalISO,
          waktu: wibNow.waktu,
          timestamp: wibNow.timestamp,
          catatan: 'Input Operasional WA'
        });
        saveDB(db);

        const s = getOperationalSummary(db);
        const replyText = stripEmojis(
          db.templates.inputBerhasil
            .replace(/{kegiatan}/g, `${tipeInput} ${jumlahInput.toLocaleString('id-ID')} Ton`)
            .replace(/{tipe}/g, tipeInput)
            .replace(/{jumlah}/g, jumlahInput.toLocaleString('id-ID'))
            .replace(/{satuan}/g, 'Ton')
            .replace(/{tempat}/g, tempat)
            .replace(/{hari_tanggal_tahun}/g, wibNow.hariTanggalTahun)
            .replace(/{tanggal}/g, wibNow.hariTanggalTahun)
            .replace(/{waktu}/g, wibNow.waktu)
            .replace(/{balance_hari_ini}/g, s.balanceHariIni.toLocaleString('id-ID'))
            .replace(/{sisa_kapasitas}/g, s.sisaKapasitas.toLocaleString('id-ID'))
            .replace(/{perkiraan_selesai}/g, s.perkiraanSelesai)
        );

        const sent = await waSocket.sendMessage(remoteJid, { text: replyText }, { quoted: msg });
        if (sent?.key?.id) botSentMessageIds.add(sent.key.id);
        return;
      }
    }

    const sofPatterns = [
      { regex: /^buka\s*palka(?:\s*\|\s*([^|]+))?(?:\s*\|\s*(.+))?$/i, jenis: 'BUKA_PALKA', label: 'Buka Palka' },
      { regex: /^tutup\s*palka(?:\s*\|\s*([^|]+))?(?:\s*\|\s*(.+))?$/i, jenis: 'TUTUP_PALKA', label: 'Tutup Palka' },
      { regex: /^main\s*derek(?:\s*\|\s*([^|]+))?(?:\s*\|\s*(.+))?$/i, jenis: 'MAIN_DEREK', label: 'Main Derek' },
      { regex: /^istirahat(?:\s*\|\s*([^|]+))?(?:\s*\|\s*(.+))?$/i, jenis: 'ISTIRAHAT', label: 'Istirahat Kerja' },
      { regex: /^(?:tutup\s*)?hujan(?:\s*\|\s*([^|]+))?(?:\s*\|\s*(.+))?$/i, jenis: 'TUTUP_HUJAN', label: 'Tutup Palka Karena Hujan' },
      { regex: /^selesai\s*muat(?:\s*\|\s*([^|]+))?(?:\s*\|\s*(.+))?$/i, jenis: 'SELESAI_MUAT', label: 'Selesai Muat' },
      { regex: /^selesai\s*bongkar(?:\s*\|\s*([^|]+))?(?:\s*\|\s*(.+))?$/i, jenis: 'SELESAI_BONGKAR', label: 'Selesai Bongkar' }
    ];

    for (const p of sofPatterns) {
      const m = cleanText.match(p.regex);
      if (m) {
        const tempat = (m[1] || 'Palka 1 & 2').trim();
        const keterangan = (m[2] || '').trim();

        db.opsLogs.push({
          id: Date.now(),
          jenis: p.jenis,
          label: p.label,
          tempat,
          hariTanggal: wibNow.hariTanggalTahun,
          tanggalISO: wibNow.tanggalISO,
          waktu: wibNow.waktu,
          timestamp: wibNow.timestamp,
          keterangan
        });
        saveDB(db);

        const s = getOperationalSummary(db);
        const replyText = stripEmojis(
          db.templates.inputBerhasil
            .replace(/{kegiatan}/g, p.label)
            .replace(/{tempat}/g, tempat)
            .replace(/{hari_tanggal_tahun}/g, wibNow.hariTanggalTahun)
            .replace(/{tanggal}/g, wibNow.hariTanggalTahun)
            .replace(/{waktu}/g, wibNow.waktu)
            .replace(/{balance_hari_ini}/g, s.balanceHariIni.toLocaleString('id-ID'))
            .replace(/{sisa_kapasitas}/g, s.sisaKapasitas.toLocaleString('id-ID'))
            .replace(/{perkiraan_selesai}/g, s.perkiraanSelesai)
        );

        const sent = await waSocket.sendMessage(remoteJid, { text: replyText }, { quoted: msg });
        if (sent?.key?.id) botSentMessageIds.add(sent.key.id);
        return;
      }
    }

    await waSocket.sendPresenceUpdate('composing', remoteJid);
    const reply = await askSmartResponse(cleanText, db);
    const sent = await waSocket.sendMessage(remoteJid, { text: reply }, { quoted: msg });
    if (sent?.key?.id) botSentMessageIds.add(sent.key.id);
  });
}

function authMiddleware(req, res, next) {
  if (req.headers['x-admin-pass'] !== ADMIN_PASSWORD) {
    return res.status(401).json({ error: 'Password Admin salah' });
  }
  next();
}

app.get('/api/data', authMiddleware, (req, res) => {
  const db = loadDB();
  const summary = getOperationalSummary(db);
  res.json({
    waStatus,
    latestPairingCode,
    summary,
    settings: db.settings,
    shipParticulars: db.shipParticulars,
    templates: db.templates,
    cargoLogs: db.cargoLogs.slice().reverse(),
    opsLogs: db.opsLogs.slice().reverse()
  });
});

app.post('/api/pair', authMiddleware, async (req, res) => {
  try {
    if (!waSocket) return res.status(400).json({ error: 'Koneksi WA belum siap' });
    const phone = String(req.body.phone || '').replace(/\D/g, '').replace(/^0/, '62');
    if (!phone) return res.status(400).json({ error: 'Nomor HP tidak valid' });

    const code = await waSocket.requestPairingCode(phone);
    latestPairingCode = code;
    res.json({ code });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/cargo', authMiddleware, (req, res) => {
  const db = loadDB();
  const { tipe, jumlah, tempat, tanggalISO, waktu, catatan } = req.body;
  const parsedDate = tanggalISO ? new Date(`${tanggalISO}T12:00:00+07:00`) : new Date();
  const wibInfo = getWIBRealTime(parsedDate);
  const nowReal = getWIBRealTime();

  db.cargoLogs.push({
    id: Date.now(),
    tipe: tipe.toUpperCase(),
    jumlah: Number(jumlah),
    satuan: 'Ton',
    tempat,
    hariTanggal: wibInfo.hariTanggalTahun,
    tanggalISO: wibInfo.tanggalISO,
    tanggal: wibInfo.tanggalISO,
    waktu: waktu || nowReal.waktu,
    timestamp: nowReal.timestamp,
    catatan: catatan || ''
  });
  saveDB(db);
  res.json({ success: true });
});

app.delete('/api/cargo/:id', authMiddleware, (req, res) => {
  const db = loadDB();
  const id = Number(req.params.id);
  db.cargoLogs = db.cargoLogs.filter((l) => l.id !== id);
  saveDB(db);
  res.json({ success: true });
});

app.post('/api/ops', authMiddleware, (req, res) => {
  const db = loadDB();
  const { jenis, tempat, tanggalISO, waktu, keterangan } = req.body;
  const labels = {
    BUKA_PALKA: 'Buka Palka',
    TUTUP_PALKA: 'Tutup Palka',
    MAIN_DEREK: 'Main Derek',
    ISTIRAHAT: 'Istirahat Kerja',
    TUTUP_HUJAN: 'Tutup Palka Karena Hujan',
    SELESAI_MUAT: 'Selesai Muat',
    SELESAI_BONGKAR: 'Selesai Bongkar'
  };

  const parsedDate = tanggalISO ? new Date(`${tanggalISO}T12:00:00+07:00`) : new Date();
  const wibInfo = getWIBRealTime(parsedDate);
  const nowReal = getWIBRealTime();

  db.opsLogs.push({
    id: Date.now(),
    jenis,
    label: labels[jenis] || jenis,
    tempat: tempat || 'Palka 1 & 2',
    hariTanggal: wibInfo.hariTanggalTahun,
    tanggalISO: wibInfo.tanggalISO,
    waktu: waktu || nowReal.waktu,
    timestamp: nowReal.timestamp,
    keterangan: keterangan || ''
  });
  saveDB(db);
  res.json({ success: true });
});

app.delete('/api/ops/:id', authMiddleware, (req, res) => {
  const db = loadDB();
  const id = Number(req.params.id);
  db.opsLogs = db.opsLogs.filter((o) => o.id !== id);
  saveDB(db);
  res.json({ success: true });
});

app.post('/api/settings', authMiddleware, (req, res) => {
  const db = loadDB();
  if (req.body.settings) {
    db.settings = { ...db.settings, ...req.body.settings, unit: 'Ton' };
  }
  if (req.body.shipParticulars) {
    db.shipParticulars = { ...db.shipParticulars, ...req.body.shipParticulars };
  }
  if (req.body.templates) {
    db.templates = { ...db.templates, ...req.body.templates };
  }
  saveDB(db);
  res.json({ success: true });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server Operasional MV. ASIKE GLOBAL aktif di port ${PORT}`);
  connectWhatsApp();
});
