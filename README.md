# Kawen Kamera

A digital disposable camera for the guests of **Majlis Risik & Tunang Nana & Faris (26.12.2026)**.

Guests scan the QR code on their table, enter their name, and get **20 shots**. Each photo comes out looking like a disposable-camera print with a date stamp. All photos go into **one shared gallery** that everyone can view and download. Guests can also give **duit salam** through a DuitNow QR and record a **voice wish** that only the couple can hear.

- Site: https://faarisnordin.github.io/kawen-kamera/
- Printable table QR card (A6): https://faarisnordin.github.io/kawen-kamera/qr.html

## Setup

1. **Storage (Google Drive):** follow the steps at the top of `google-apps-script.gs`. It takes about 5 minutes and is the same process as the invitation's RSVP script. Paste the Web app URL into `index.html` → `CONFIG.scriptUrl`.
   Until you do this, the site runs in **demo mode**: photos stay only on the phone that took them, and an orange bar at the top says so.
2. **Duit salam:** upload your DuitNow QR image (for example `duitnow.png`) to this repo and fill `CONFIG.salam` (QR file name, bank, account name, account number).
3. **Optional:** upload a couple photo (for example `cover.jpg`) and put its name in `CONFIG.coverPhoto`.
4. **QR stands:** open `qr.html`, then print it or save it as a PDF.

## Managing on the day

- Photos go to the Google Drive folder set in `PHOTO_FOLDER_ID` in the script (now **Gambar Majlis Nana & Faris** in My Drive). You can rename or move that folder freely.
- Voice wishes go to `Kawen Kamera/Ucapan Suara`. This folder is private, so only you can open the files.
- Every upload is logged in the sheet's **Log** tab. To hide a photo from the gallery, type `TIDAK` in its **Papar** column.
- **Remove photos from the phone:** on the camera page, hold the **Kamera** tab for 5 seconds. The camera flies into a dustbin and the **Tong Sampah** page (`padam.html`) opens. Enter the same passkey as Peti Ucapan, tap the photos to remove, then press **Padam**. They disappear from the guests' gallery and go to Google Drive's Bin, where you can restore them for 30 days. This needs the updated `google-apps-script.gs` pasted into your Apps Script and redeployed (Deploy → Manage deployments → Edit → New version).
- Each phone keeps its own shot count. The count is stored on that phone.
