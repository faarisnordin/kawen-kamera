/* =====================================================================
   KAWEN KAMERA — storage for guest photos & voice wishes (Google Drive + Sheet)
   ---------------------------------------------------------------------
   SETUP (one time, about 5 minutes) — same steps as the RSVP script:
   1. sheets.google.com → new blank spreadsheet, name it e.g. "Kamera Majlis Nana & Faris".
   2. Menu: Extensions → Apps Script.
   3. Delete everything in Code.gs, paste THIS WHOLE FILE, click 💾 Save.
   4. Deploy → New deployment → ⚙ "Web app"
        - Execute as:      Me
        - Who has access:  Anyone
      Deploy → Authorize access → your Google account
      → (if "Google hasn't verified this app": Advanced → Go to … (unsafe)) → Allow.
   5. Copy the "Web app URL" (ends with /exec) → paste into index.html → CONFIG → scriptUrl.
   6. Upload the updated index.html to GitHub. Done!

   WHERE THINGS GO:
   - A Drive folder "Kawen Kamera" is created in your Drive with two subfolders:
       "Gambar Tetamu"  → every photo, unless PHOTO_FOLDER_ID below points to your own folder (shared as "anyone with the link can view" so the gallery can show it)
       "Ucapan Suara"   → every voice wish (PRIVATE — only you can open them)
   - Every upload is logged as a row in the "Log" tab of this sheet.
   - To HIDE a photo from the gallery, type TIDAK in its "Papar" column.
     Or use the secret page padam.html (hold the Kamera tab 5 s): it does the same and moves the file to Drive's Bin.

   If you edit this script later: Deploy → Manage deployments → ✏ Edit
   → Version: "New version" → Deploy (the URL stays the same).
   ===================================================================== */

// Leave '' when the script is opened from the sheet (Extensions → Apps Script).
// For a standalone script, paste the sheet's ID (the long part of its URL between /d/ and /edit).
const SHEET_ID = '';
// Drive folder for guest PHOTOS (the long part of the folder's URL after /folders/).
// Using the ID means you can rename or move the folder freely. Leave '' to use "Kawen Kamera/Gambar Tetamu".
const PHOTO_FOLDER_ID = '1LTp7xmlo7Ce2ylXyj_OLPWurvKjqjXft';
const SHEET_NAME = 'Log';
const HEADERS = ['Masa', 'Nama', 'Jenis', 'Fail', 'FileId', 'Papar'];
const ROOT_FOLDER = 'Kawen Kamera';
const MAX_BYTES = 12 * 1024 * 1024;          // 12 MB per upload
const PHOTO_TYPES = /^image\/(jpeg|png|webp)$/;
const VOICE_TYPES = /^(audio|video)\/(webm|mp4|mpeg|ogg|aac|x-m4a|m4a|wav|x-wav|quicktime|3gpp)$/;

// What kind of audio file this really is, from its first bytes ('' if unknown).
function sniffAudio_(bytes) {
  const u = i => bytes[i] & 255;
  if (u(0) === 0x1a && u(1) === 0x45 && u(2) === 0xdf && u(3) === 0xa3) return 'audio/webm';
  if (bytes.length > 8 && String.fromCharCode(u(4), u(5), u(6), u(7)) === 'ftyp') return 'audio/mp4';
  if (String.fromCharCode(u(0), u(1), u(2), u(3)) === 'OggS') return 'audio/ogg';
  if (String.fromCharCode(u(0), u(1), u(2), u(3)) === 'RIFF') return 'audio/wav';
  if (String.fromCharCode(u(0), u(1), u(2)) === 'ID3' || (u(0) === 0xff && (u(1) & 0xe0) === 0xe0)) return 'audio/mpeg';
  return '';
}

// Uploads the server turned down go in a "Ralat" tab (Google hides script logs for guests), so we can see why.
function logReject_(kind, why, said, n, bytes) {
  try {
    const ss = SHEET_ID ? SpreadsheetApp.openById(SHEET_ID) : SpreadsheetApp.getActiveSpreadsheet();
    const sh = ss.getSheetByName('Ralat') || ss.insertSheet('Ralat');
    if (!sh.getLastRow()) sh.appendRow(['Masa', 'Jenis', 'Sebab', 'Label telefon', 'Saiz (bait)', '16 bait pertama']);
    const head = bytes ? Array.from(bytes.slice(0, 16)).map(x => ('0' + (x & 255).toString(16)).slice(-2)).join(' ') : '';
    sh.appendRow([new Date(), kind, why, said || '(kosong)', n, head]);
  } catch (e) {}
}

function sheet_() {
  const ss = SHEET_ID ? SpreadsheetApp.openById(SHEET_ID) : SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(SHEET_NAME);
    sh.appendRow(HEADERS);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold');
  }
  return sh;
}

function folder_(sub) {
  const props = PropertiesService.getScriptProperties();
  let rootId = props.getProperty('ROOT_ID'), root;
  try { root = rootId && DriveApp.getFolderById(rootId); } catch (e) { root = null; }
  if (!root) {
    root = DriveApp.createFolder(ROOT_FOLDER);
    props.setProperty('ROOT_ID', root.getId());
  }
  const it = root.getFoldersByName(sub);
  return it.hasNext() ? it.next() : root.createFolder(sub);
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function clean_(s, n) {
  return String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);
}

// Passkey for the secret pages (rakaman.html + padam.html): exactly 6 digits, e.g. '483920'. This GitHub repo is public, so
// leave it '' here and type the real passkey only in your Apps Script copy.
const VOICE_KEY = '';

// Checks the passkey. 30 wrong tries locks both secret pages for 15 minutes
// (a 6-digit key would take about a year to guess).
// Returns an error response, or null when the key is right.
function badKey_(b) {
  const cache = CacheService.getScriptCache();
  const bad = Number(cache.get('badkey') || 0);
  if (bad >= 30) return json_({ok: false, error: 'locked'});
  if (!VOICE_KEY || String(b.key || '') !== VOICE_KEY) {
    cache.put('badkey', String(bad + 1), 900);
    return json_({ok: false, error: 'key'});
  }
  return null;
}

// Secret page padam.html: list every guest photo / remove some from the gallery.
// Removing = "TIDAK" in the Papar column + the file goes to Drive's Bin (restorable there for 30 days).
function photos_(b) {
  const no = badKey_(b); if (no) return no;
  const sh = sheet_();
  const rows = sh.getDataRange().getValues();
  if (b.action === 'photos') {
    const photos = [];
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      if (r[2] !== 'Gambar' || !r[4] || String(r[5]).toUpperCase() === 'TIDAK') continue;
      photos.push({id: r[4], name: r[1], time: new Date(r[0]).toISOString(),
        thumb: 'https://drive.google.com/thumbnail?id=' + r[4] + '&sz=w400'});
    }
    return json_({ok: true, photos: photos.reverse()});
  }
  const ids = new Set((Array.isArray(b.ids) ? b.ids : []).map(String).slice(0, 200));
  let done = 0;
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (r[2] !== 'Gambar' || !ids.has(String(r[4]))) continue;   // only files logged as guest photos
    sh.getRange(i + 1, 6).setValue('TIDAK');
    try { DriveApp.getFileById(r[4]).setTrashed(true); } catch (e) {}
    done++;
  }
  CacheService.getScriptCache().remove('list');
  return json_({ok: true, deleted: done});
}

// Secret page: list the voice wishes / send one recording back. Only with the right passkey.
function voices_(b) {
  const no = badKey_(b); if (no) return no;
  const rows = sheet_().getDataRange().getValues().slice(1).filter(r => r[2] === 'Suara' && r[4]);
  if (b.action === 'voices') {
    return json_({ok: true, voices: rows.map(r => ({
      id: r[4], name: r[1], time: new Date(r[0]).toISOString(), file: r[3]
    })).reverse()});
  }
  const row = rows.find(r => r[4] === b.id);                // only files logged as voice wishes
  if (!row) return json_({ok: false, error: 'notfound'});
  const blob = DriveApp.getFileById(row[4]).getBlob();
  return json_({ok: true, mime: blob.getContentType(), data: Utilities.base64Encode(blob.getBytes())});
}

function doPost(e) {
  try {
    const b = JSON.parse(e.postData.contents);
    if (b.action === 'voices' || b.action === 'voice') return voices_(b);
    if (b.action === 'photos' || b.action === 'delete') return photos_(b);
    const kind = b.kind === 'voice' ? 'voice' : 'photo';
    const said = String(b.mime || '').split(';')[0].trim().toLowerCase();
    const bytes = Utilities.base64Decode(String(b.data || ''));
    if (!bytes.length || bytes.length > MAX_BYTES) {
      logReject_(kind, 'size', said, bytes.length);
      return json_({ok: false, error: 'size', detail: bytes.length});
    }
    // Phones label voice recordings in different ways (iPhone can say video/mp4, or nothing at all),
    // so for voice wishes trust what the file actually is.
    const mime = kind === 'voice' ? (sniffAudio_(bytes) || said) : said;
    if (kind === 'photo' ? !PHOTO_TYPES.test(mime) : !VOICE_TYPES.test(mime)) {
      logReject_(kind, 'type', said, bytes.length, bytes);
      return json_({ok: false, error: 'type', detail: said});
    }

    const name = clean_(b.name, 40) || 'Tetamu';
    const when = new Date();
    const stamp = Utilities.formatDate(when, 'Asia/Kuala_Lumpur', 'yyyyMMdd-HHmmss');
    const ext = {'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'audio/webm': 'webm', 'audio/mp4': 'm4a',
                 'audio/mpeg': 'mp3', 'audio/ogg': 'ogg', 'audio/aac': 'aac', 'audio/x-m4a': 'm4a', 'audio/m4a': 'm4a',
                 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/3gpp': '3gp', 'video/mp4': 'm4a', 'video/webm': 'webm',
                 'video/quicktime': 'mov', 'video/3gpp': '3gp'}[mime] || 'bin';
    const fileName = stamp + ' - ' + name.replace(/[\\/:*?"|]/g, '') + '.' + ext;

    const dest = kind === 'photo'
      ? (PHOTO_FOLDER_ID ? DriveApp.getFolderById(PHOTO_FOLDER_ID) : folder_('Gambar Tetamu'))
      : folder_('Ucapan Suara');
    const file = dest.createFile(Utilities.newBlob(bytes, mime, fileName));
    file.setDescription('Daripada: ' + name);
    if (kind === 'photo') file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

    sheet_().appendRow([when, name, kind === 'photo' ? 'Gambar' : 'Suara', fileName, file.getId(), kind === 'photo' ? 'YA' : '']);
    CacheService.getScriptCache().remove('list');
    return json_({ok: true, id: file.getId()});
  } catch (err) {
    return json_({ok: false, error: String(err)});
  }
}

function doGet(e) {
  if ((e.parameter.action || '') !== 'list') return json_({ok: true, hello: 'Kawen Kamera'});
  const cache = CacheService.getScriptCache();
  const hit = cache.get('list');
  if (hit) return ContentService.createTextOutput(hit).setMimeType(ContentService.MimeType.JSON);

  const rows = sheet_().getDataRange().getValues().slice(1);
  const photos = rows
    .filter(r => r[2] === 'Gambar' && String(r[5]).toUpperCase() !== 'TIDAK' && r[4])
    .map(r => ({
      id: r[4],
      name: r[1],
      time: new Date(r[0]).toISOString(),
      thumb: 'https://drive.google.com/thumbnail?id=' + r[4] + '&sz=w600',
      full: 'https://lh3.googleusercontent.com/d/' + r[4] + '=w1600',
      download: 'https://drive.google.com/uc?export=download&id=' + r[4]
    }))
    .reverse();
  const out = JSON.stringify({ok: true, photos: photos});
  if (out.length < 90000) cache.put('list', out, 20);       // 20 s cache keeps it fast when everyone refreshes
  return ContentService.createTextOutput(out).setMimeType(ContentService.MimeType.JSON);
}
