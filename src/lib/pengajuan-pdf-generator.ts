import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { BusinessActor } from '@/app/lib/types';
import { generateBarcodeBase64, generateQRCodeBase64 } from './barcode-utils';
import {
  parsePobDob,
  calculateAge,
  resolveRtRw,
  resolveKelurahan,
  resolveKecamatan,
  resolvePob,
  resolveActorDob,
  formatDateTimeIndo,
} from './utils';

interface LoadedImageResult {
  dataUrl: string;
  format: 'JPEG' | 'PNG';
  width: number;
  height: number;
}

/**
 * Load an image (base64 data URI, relative path, or remote URL) via browser Image + Canvas
 * so jsPDF receives a clean JPEG/PNG dataUrl along with natural pixel dimensions.
 */
async function loadImageForPdf(
  src: string,
  preferPng: boolean = false
): Promise<LoadedImageResult | null> {
  if (!src || typeof window === 'undefined') return null;
  const trimmed = src.trim();
  if (!trimmed || trimmed === '-' || trimmed === 'null' || trimmed === 'undefined') return null;

  return new Promise((resolve) => {
    const img = new Image();
    if (!trimmed.startsWith('data:') && !trimmed.startsWith('blob:')) {
      img.crossOrigin = 'anonymous';
    }

    const timeout = setTimeout(() => resolve(null), 10000);

    img.onload = () => {
      clearTimeout(timeout);
      try {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h) {
          resolve(null);
          return;
        }
        const canvas = document.createElement('canvas');
        // Cap huge camera images to keep PDF size reasonable while staying crisp on A4
        const maxDim = 1600;
        let targetW = w;
        let targetH = h;
        if (w > maxDim || h > maxDim) {
          const ratio = Math.min(maxDim / w, maxDim / h);
          targetW = Math.round(w * ratio);
          targetH = Math.round(h * ratio);
        }
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        if (!preferPng) {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, targetW, targetH);
        }
        ctx.drawImage(img, 0, 0, targetW, targetH);
        const mime = preferPng ? 'image/png' : 'image/jpeg';
        const dataUrl = canvas.toDataURL(mime, preferPng ? undefined : 0.88);
        resolve({
          dataUrl,
          format: preferPng ? 'PNG' : 'JPEG',
          width: targetW,
          height: targetH,
        });
      } catch {
        // Fallback if canvas tainted by CORS on external URL
        if (trimmed.startsWith('data:image/png')) {
          resolve({ dataUrl: trimmed, format: 'PNG', width: img.naturalWidth || 800, height: img.naturalHeight || 600 });
        } else if (trimmed.startsWith('data:image/jpeg') || trimmed.startsWith('data:image/jpg')) {
          resolve({ dataUrl: trimmed, format: 'JPEG', width: img.naturalWidth || 800, height: img.naturalHeight || 600 });
        } else {
          resolve(null);
        }
      }
    };

    img.onerror = () => {
      clearTimeout(timeout);
      resolve(null);
    };

    img.src = trimmed;
  });
}

function resolveOfficerDetails(actor: BusinessActor, systemUsers?: any[]) {
  const a = actor as any;
  const sd = a.surveyData || {};
  const pdPetugas = actor.pejabatData?.petugas || sd.pejabatData?.petugas;
  const pdVerif = actor.pejabatData?.verifikator || sd.pejabatData?.verifikator;

  const userByName = new Map<string, any>();
  const userByUsername = new Map<string, any>();
  const surveyorToVerif = new Map<string, { nama: string; nipppk: string }>();

  if (Array.isArray(systemUsers)) {
    systemUsers.forEach((u: any) => {
      if (!u) return;
      const fullUpper = u.fullName ? String(u.fullName).toUpperCase().trim() : '';
      const idUpper = u.id ? String(u.id).toUpperCase().trim() : '';
      const unameLower = u.username ? String(u.username).toLowerCase().trim() : '';
      if (fullUpper) userByName.set(fullUpper, u);
      if (idUpper) userByName.set(idUpper, u);
      if (unameLower) userByUsername.set(unameLower, u);

      const uVerif = u.pejabatData?.verifikator;
      if (uVerif?.nama && !['-', 'Belum Ditentukan'].includes(String(uVerif.nama).trim())) {
        const vInfo = {
          nama: String(uVerif.nama).trim().toUpperCase(),
          nipppk: uVerif.nipppk ? String(uVerif.nipppk).trim() : '',
        };
        if (fullUpper) surveyorToVerif.set(fullUpper, vInfo);
        if (idUpper) surveyorToVerif.set(idUpper, vInfo);
        if (unameLower) surveyorToVerif.set(unameLower.toUpperCase(), vInfo);
      }
    });
  }

  const isValid = (val?: string | null, invalid: string[] = []) => {
    if (!val) return false;
    const clean = String(val).trim();
    if (!clean || clean === '-') return false;
    return !invalid.some((p) => p.toUpperCase() === clean.toUpperCase());
  };

  let petugasNama = '';
  if (isValid(actor.petugasSurvey, ['BELUM ADA'])) {
    petugasNama = String(actor.petugasSurvey).trim();
  } else if (isValid(pdPetugas?.nama, ['BELUM ADA', 'Belum Ditentukan'])) {
    petugasNama = String(pdPetugas.nama).trim();
  } else if (isValid(actor.verifiedDinasBy, ['Petugas Survey', 'Verifikator Dinas', 'BELUM ADA'])) {
    petugasNama = String(actor.verifiedDinasBy).trim();
  }
  let petugasNip = pdPetugas?.nipppk ? String(pdPetugas.nipppk).trim() : '';

  if (petugasNama) {
    const found =
      userByName.get(petugasNama.toUpperCase()) ||
      userByUsername.get(petugasNama.toLowerCase());
    if (found) {
      if (found.fullName) petugasNama = String(found.fullName).trim();
      if (!petugasNip && found.nipppk) petugasNip = String(found.nipppk).trim();
    }
  }

  let verifNama = '';
  if (isValid(pdVerif?.nama, ['Belum Ditentukan', 'BELUM ADA'])) {
    verifNama = String(pdVerif.nama).trim();
  } else if (isValid(actor.verifikatorDinas, ['Belum Ditentukan', 'BELUM ADA'])) {
    verifNama = String(actor.verifikatorDinas).trim();
  } else if (isValid(a.berkasDinasVerifiedBy, ['Verifikator Dinas', 'Belum Ditentukan', 'BELUM ADA'])) {
    verifNama = String(a.berkasDinasVerifiedBy).trim();
  }
  let verifNip = pdVerif?.nipppk ? String(pdVerif.nipppk).trim() : '';

  if (!verifNama && petugasNama) {
    const mapped = surveyorToVerif.get(petugasNama.toUpperCase().trim());
    if (mapped) {
      verifNama = mapped.nama;
      if (!verifNip && mapped.nipppk) verifNip = mapped.nipppk;
    }
  }

  if (verifNama) {
    const found =
      userByName.get(verifNama.toUpperCase()) ||
      userByUsername.get(verifNama.toLowerCase());
    if (found) {
      if (found.fullName) verifNama = String(found.fullName).trim();
      if (!verifNip && found.nipppk) verifNip = String(found.nipppk).trim();
    }
  }

  return {
    petugasNama: petugasNama ? petugasNama.toUpperCase() : '-',
    petugasNip,
    verifNama: verifNama ? verifNama.toUpperCase() : '-',
    verifNip,
  };
}

function safeFormatDate(val?: string | null): string {
  if (!val) return '-';
  const formatted = formatDateTimeIndo(val);
  return formatted && formatted !== '-' ? formatted : String(val);
}

export interface GenerateDataPengajuanOptions {
  surveyPhoto?: string | null;
  systemUsers?: any[];
}

/**
 * Generate a complete, neatly formatted A4 PDF ("Data Pengajuan") for a BusinessActor
 * covering Pendataan, Usaha, Survey Dinas, Verifikator Dinas, Rekening Bank, LPJ, and Foto Survey,
 * starting with KOP TUNAS BANGSA and preserving clean A4 margins and page boundaries.
 */
export async function generateDataPengajuanPdf(
  actor: BusinessActor,
  options: GenerateDataPengajuanOptions = {}
): Promise<void> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();   // 210mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 297mm
  const marginX = 15;
  const marginTop = 14;
  const marginBottom = 16;
  const contentWidth = pageWidth - marginX * 2; // 180mm

  const a = actor as any;
  const sd = a.surveyData || {};
  const parsedPobDob = parsePobDob(actor.pobDob || '');
  const pob = resolvePob(actor) || actor.pob || parsedPobDob.pob || '-';
  const dob = resolveActorDob(actor) || actor.dob || parsedPobDob.dob || '-';
  const age = calculateAge(dob);
  const rtRw = resolveRtRw(actor);
  const kelurahan = resolveKelurahan(actor);
  const kecamatan = resolveKecamatan(actor);
  const regCode = actor.registrationCode || '-';
  const officers = resolveOfficerDetails(actor, options.systemUsers);

  // Load KOP logo and Survey Photo concurrently
  const rawPhotoCandidate =
    options.surveyPhoto ||
    (sd.fotoSurveyUrl && sd.fotoSurveyUrl !== actor.comparisonPhotoUrl ? sd.fotoSurveyUrl : null) ||
    (actor.photoSurveyUrl && actor.photoSurveyUrl !== actor.comparisonPhotoUrl ? actor.photoSurveyUrl : null) ||
    null;

  const [logoImg, surveyImg, signatureImg] = await Promise.all([
    loadImageForPdf('/logo-tunas-bangsa.png', true),
    rawPhotoCandidate ? loadImageForPdf(rawPhotoCandidate, false) : Promise.resolve(null),
    (actor.tandaTanganPelakuUsaha || sd.tandaTanganPelakuUsaha)
      ? loadImageForPdf(actor.tandaTanganPelakuUsaha || sd.tandaTanganPelakuUsaha, true)
      : Promise.resolve(null),
  ]);

  // ── 1. KOP TUNAS BANGSA (Halaman 1) ────────────────────────────────────────
  let headerTextX = marginX;
  if (logoImg) {
    const logoSize = 18;
    doc.addImage(logoImg.dataUrl, logoImg.format, marginX, marginTop - 1, logoSize, logoSize);
    headerTextX = marginX + logoSize + 4;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(21, 101, 192); // #1565C0
  doc.text('TUNAS BANGSA KEPULAUAN RIAU', headerTextX, marginTop + 5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(51, 65, 85);
  doc.text('PENGAJUAN BANTUAN MODAL USAHA UMKM TAHUN 2026', headerTextX, marginTop + 10);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('Sistem Informasi Manajemen Pelaku Usaha (SIMPU) • Arsip Final Pengajuan & LPJ', headerTextX, marginTop + 14.5);

  // Top-right Registration Barcode
  if (regCode !== '-') {
    try {
      const barcodeBase64 = generateBarcodeBase64(regCode);
      if (barcodeBase64) {
        doc.addImage(barcodeBase64, 'PNG', pageWidth - marginX - 42, marginTop - 1, 42, 11);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(15, 23, 42);
        doc.text(regCode, pageWidth - marginX - 21, marginTop + 13.5, { align: 'center' });
      }
    } catch {
      // ignore barcode failure
    }
  }

  // Double KOP separator line
  const kopLineY = marginTop + 19;
  doc.setDrawColor(21, 101, 192);
  doc.setLineWidth(0.8);
  doc.line(marginX, kopLineY, pageWidth - marginX, kopLineY);
  doc.setLineWidth(0.25);
  doc.line(marginX, kopLineY + 1.2, pageWidth - marginX, kopLineY + 1.2);

  // Document Title
  const titleY = kopLineY + 8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text('FORMULIR DATA PENGAJUAN PELAKU USAHA', pageWidth / 2, titleY, { align: 'center' });

  doc.setDrawColor(37, 99, 235);
  doc.setLineWidth(0.8);
  doc.line(pageWidth / 2 - 32, titleY + 2.2, pageWidth / 2 + 32, titleY + 2.2);

  // ── 2. STRUCTURED A4 TABLES (Pendataan -> Usaha -> Survey -> Bank -> LPJ) ──
  const sectionStyle = {
    fillColor: [239, 246, 255] as [number, number, number],
    textColor: [30, 64, 175] as [number, number, number],
    fontStyle: 'bold' as const,
    halign: 'left' as const,
    fontSize: 8.5,
    cellPadding: { top: 2.2, right: 3, bottom: 2.2, left: 3.5 },
  };

  const formatDtks = () => {
    if (sd.dtks && typeof sd.dtks === 'object') {
      return sd.dtks.masuk ? `Ya (${sd.dtks.jenis || 'DTKS'})` : 'Tidak';
    }
    if (typeof sd.dtks === 'string' && sd.dtks.trim()) return sd.dtks;
    return '-';
  };

  const formatHibah = () => {
    if (sd.hibah && typeof sd.hibah === 'object') {
      return sd.hibah.pernah
        ? `Pernah (Sumber: ${sd.hibah.dariMana || '-'}, Tahun: ${sd.hibah.tahun || '-'})`
        : 'Belum Pernah';
    }
    if (typeof sd.hibah === 'string' && sd.hibah.trim()) return sd.hibah;
    return '-';
  };

  const formatIzin = () => {
    if (Array.isArray(sd.izin)) return sd.izin.length > 0 ? sd.izin.join(', ') : '-';
    return sd.izin || '-';
  };

  const gpsObj = a.verificationLocationDinas || a.verificationLocation;
  const gpsStr = gpsObj && gpsObj.lat !== undefined && gpsObj.lon !== undefined
    ? `${gpsObj.lat}, ${gpsObj.lon} (https://maps.google.com/?q=${gpsObj.lat},${gpsObj.lon})`
    : '-';

  const makeRow = (label: string, value: any) => [
    label,
    `:  ${value !== undefined && value !== null && String(value).trim() !== '' ? String(value).trim() : '-'}`,
  ];

  const rows: any[] = [
    [{ content: 'I. DATA PENDATAAN & BIODATA PRIBADI PELAKU USAHA', colSpan: 2, styles: sectionStyle }],
    makeRow('Nomor Registrasi', regCode),
    makeRow('Nama Lengkap', (actor.fullName || '-').toUpperCase()),
    makeRow('NIK', actor.nik || '-'),
    makeRow('Nomor Kartu Keluarga (KK)', actor.noKK || '-'),
    makeRow('Jenis Kelamin', actor.gender || sd.jenisKelamin || '-'),
    makeRow('Tempat / Tanggal Lahir', `${pob}, ${dob}${age && age !== '-' ? ` (Usia: ${age})` : ''}`),
    makeRow('Status Keluarga / Kepala Keluarga', [actor.statusKeluarga, actor.namaKepalaKeluarga ? `KK: ${actor.namaKepalaKeluarga}` : '', actor.nikKepalaKeluarga ? `NIK KK: ${actor.nikKepalaKeluarga}` : ''].filter(Boolean).join(' | ') || sd.status || '-'),
    makeRow('Agama / Pekerjaan', [actor.agama, actor.pekerjaan].filter(Boolean).join(' / ') || '-'),
    makeRow('Nomor HP / WhatsApp', actor.phone || sd.noHp || '-'),
    makeRow('Alamat Domisili Lengkap', actor.address || sd.alamatRumah || '-'),
    makeRow('RT / RW  |  Kelurahan  |  Kecamatan', `RT/RW ${rtRw}  |  Kel. ${kelurahan}  |  Kec. ${kecamatan}`),
    makeRow('Waktu Pendaftaran & Petugas Input', `${safeFormatDate(actor.createdAt)}  |  Input oleh: ${actor.createdBy || 'System'}`),

    [{ content: 'II. DATA USAHA & PENGUSUL / KOORDINATOR', colSpan: 2, styles: sectionStyle }],
    makeRow('Nama Usaha', (actor.businessName || sd.namaUsaha || '-').toUpperCase()),
    makeRow('Kategori / Bidang Usaha', `${actor.businessCategory || '-'}${sd.bidangUsaha ? ` (${sd.bidangUsaha})` : ''}`),
    makeRow('Alamat / Lokasi Usaha', actor.businessLocation || sd.alamatUsaha || '-'),
    makeRow('Tahun Berdiri', sd.tahunBerdiri || '-'),
    makeRow('Pengusul / Koordinator', (actor.coordinator || '-').toUpperCase()),

    [{ content: 'III. HASIL SURVEY LAPANGAN & VERIFIKASI DINAS', colSpan: 2, styles: sectionStyle }],
    makeRow('Petugas Survey Lapangan', officers.petugasNip ? `${officers.petugasNama} (NIPPPK: ${officers.petugasNip})` : officers.petugasNama),
    makeRow('Tanggal Survey Lapangan', safeFormatDate(sd.tanggalSurvey || actor.verifiedDinasAt)),
    makeRow('Verifikator Dinas', officers.verifNip ? `${officers.verifNama} (NIPPPK: ${officers.verifNip})` : officers.verifNama),
    makeRow('Tanggal Verifikasi Berkas Dinas', safeFormatDate(actor.berkasDinasVerifiedAt)),
    makeRow('Status & Hasil Survey / Dinas', `${sd.hasilSurvey || actor.hasilVerifikasiDinas || 'Lolos Verifikasi Dinas'}${actor.berkasDinasVerified ? ' • Berkas Lengkap Terverifikasi' : ''}`),
    makeRow('Peralatan Usaha', sd.peralatan || '-'),
    makeRow('Izin Usaha', formatIzin()),
    makeRow('Modal Usaha  |  Omset / Bulan', `Modal: ${sd.modalUsaha || '-'}  |  Omset: ${sd.omset || '-'}`),
    makeRow('Email  |  Sosial Media', `${sd.email || '-'}  |  ${sd.sosmed || '-'}`),
    makeRow('Status DTKS', formatDtks()),
    makeRow('Riwayat Hibah / Bantuan', formatHibah()),
    makeRow('Rencana Penggunaan Dana', sd.rencanaPenggunaan || '-'),
    makeRow('Keterangan / Catatan Dinas', [actor.keteranganDinas, actor.filingNote].filter(Boolean).join(' | ') || '-'),
    makeRow('Koordinat GPS Lokasi Survey', gpsStr),
    ...(actor.googleDriveLink ? [makeRow('Link Google Drive Berkas', actor.googleDriveLink)] : []),
    ...((actor.attendanceStatus || actor.attendanceDate)
      ? [makeRow('Status Kehadiran Pencairan', `${String(actor.attendanceStatus || '-').toUpperCase()}${actor.attendanceDesk ? ` (Meja ${actor.attendanceDesk})` : ''}${actor.attendanceNoAbsen ? ` • No. Absen ${actor.attendanceNoAbsen}` : ''}${actor.attendanceDate ? ` • ${actor.attendanceDate}` : ''}`)]
      : []),
    ...((actor.bpjsStatus || actor.bpjsCheckStatus || actor.bpjsKpj)
      ? [makeRow('Status Kepesertaan BPJS', [actor.bpjsStatus, actor.bpjsCheckStatus, actor.bpjsKpj ? `KPJ: ${actor.bpjsKpj}` : '', actor.bpjsKeterangan].filter(Boolean).join(' • ') || '-')]
      : []),

    [{ content: 'IV. DATA REKENING BANK (PENCAIRAN)', colSpan: 2, styles: sectionStyle }],
    makeRow('Nama Bank', (actor.bankName || '-').toUpperCase()),
    makeRow('Nomor Rekening', actor.bankNumber || '-'),
    makeRow('Nama Pemilik Rekening', (actor.bankOwner || '-').toUpperCase()),

    [{ content: 'V. DATA LAPORAN PERTANGGUNG JAWABAN (LPJ)', colSpan: 2, styles: sectionStyle }],
    makeRow('Status Akhir Pengajuan & LPJ', 'SELESAI (LPJ TELAH TERVERIFIKASI)'),
    makeRow('Nominal Dana LPJ Terlaporkan', `Rp ${Number(actor.lpjNominal || 0).toLocaleString('id-ID')},-`),
    makeRow('Tanggal Masuk Antrean LPJ', safeFormatDate(actor.lpjEntryDate)),
    makeRow('Tanggal Selesai / Simpan LPJ', safeFormatDate(a.lpjDoneAt)),
  ];

  autoTable(doc, {
    startY: titleY + 5.5,
    body: rows,
    theme: 'plain',
    rowPageBreak: 'avoid',
    margin: { top: 20, right: marginX, bottom: marginBottom + 4, left: marginX },
    styles: {
      font: 'helvetica',
      fontSize: 8.2,
      cellPadding: { top: 2.0, right: 3, bottom: 2.0, left: 3.5 },
      textColor: [30, 41, 59],
      overflow: 'linebreak',
      valign: 'top',
    },
    columnStyles: {
      0: { fontStyle: 'bold', textColor: [15, 23, 42], cellWidth: 56 },
      1: { cellWidth: contentWidth - 56, textColor: [51, 65, 85] },
    },
    didDrawCell: (data) => {
      const rawRow = data.row.raw as any[];
      const isSection = Array.isArray(rawRow) && rawRow[0] && typeof rawRow[0] === 'object' && rawRow[0].content;
      if (!isSection) {
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.15);
        doc.line(
          data.cell.x,
          data.cell.y + data.cell.height,
          data.cell.x + data.cell.width,
          data.cell.y + data.cell.height
        );
      }
    },
    didDrawPage: (data) => {
      if (data.pageNumber > 1) {
        drawContinuationHeader(doc, marginX, pageWidth, actor.fullName, actor.nik);
      }
    },
  });

  // ── 3. VI. FOTO SURVEY PENDATAAN + TANDA TANGAN / VERIFIKASI ───────────────
  let curY = ((doc as any).lastAutoTable?.finalY || titleY + 10) + 6;
  const maxUsableBottom = pageHeight - marginBottom - 4;

  // Determine space needed for Photo Survey section (header + framed photo box)
  const photoBoxHeight = surveyImg ? 82 : 22;
  const sectionBlockHeight = 8 + photoBoxHeight + 4;

  if (curY + sectionBlockHeight > maxUsableBottom) {
    doc.addPage();
    drawContinuationHeader(doc, marginX, pageWidth, actor.fullName, actor.nik);
    curY = 22;
  }

  // Section Banner VI
  doc.setFillColor(239, 246, 255);
  doc.rect(marginX, curY, contentWidth, 7, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(30, 64, 175);
  doc.text('VI. DOKUMENTASI FOTO SURVEY (FOTO PENDATAAN)', marginX + 3.5, curY + 4.8);
  curY += 9;

  if (surveyImg) {
    // Framed card for survey photo with strict aspect ratio fitting
    const frameH = 80;
    doc.setDrawColor(203, 213, 225);
    doc.setFillColor(248, 250, 252);
    doc.setLineWidth(0.3);
    doc.roundedRect(marginX, curY, contentWidth, frameH, 2, 2, 'FD');

    const imgAreaMaxW = contentWidth - 10;
    const imgAreaMaxH = frameH - 14;
    const ratio = Math.min(imgAreaMaxW / surveyImg.width, imgAreaMaxH / surveyImg.height);
    const drawW = surveyImg.width * ratio;
    const drawH = surveyImg.height * ratio;
    const drawX = marginX + (contentWidth - drawW) / 2;
    const drawY = curY + 3 + (imgAreaMaxH - drawH) / 2;

    doc.addImage(surveyImg.dataUrl, surveyImg.format, drawX, drawY, drawW, drawH);

    doc.setFont('helvetica', 'italic');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `Foto Survey Lapangan — ${(actor.businessName || '-').toUpperCase()} (${(actor.fullName || '-').toUpperCase()}) • Petugas: ${officers.petugasNama}`,
      pageWidth / 2,
      curY + frameH - 3.5,
      { align: 'center' }
    );
    curY += frameH + 6;
  } else {
    doc.setDrawColor(226, 232, 240);
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(marginX, curY, contentWidth, 16, 2, 2, 'FD');
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text('Foto survey tidak tersedia pada data arsip pelaku usaha ini.', pageWidth / 2, curY + 9.5, { align: 'center' });
    curY += 22;
  }

  // ── 4. LEMBAR PENGESAHAN / VERIFIKATOR & QR VALIDASI ───────────────────────
  const signBlockHeight = 36;
  if (curY + signBlockHeight > maxUsableBottom) {
    doc.addPage();
    drawContinuationHeader(doc, marginX, pageWidth, actor.fullName, actor.nik);
    curY = 22;
  }

  const colW = contentWidth / 3;
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.25);
  doc.roundedRect(marginX, curY, contentWidth, signBlockHeight, 2, 2, 'D');

  // Column 1: Petugas Survey
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text('PETUGAS SURVEY LAPANGAN', marginX + colW * 0.5, curY + 6, { align: 'center' });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  const petugasLines = doc.splitTextToSize(officers.petugasNama, colW - 8);
  doc.text(petugasLines, marginX + colW * 0.5, curY + 23, { align: 'center' });
  if (officers.petugasNip) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(100, 116, 139);
    doc.text(`NIPPPK: ${officers.petugasNip}`, marginX + colW * 0.5, curY + 31, { align: 'center' });
  }

  // Column 2: Verifikator Dinas
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text('VERIFIKATOR DINAS', marginX + colW * 1.5, curY + 6, { align: 'center' });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  const verifLines = doc.splitTextToSize(officers.verifNama, colW - 8);
  doc.text(verifLines, marginX + colW * 1.5, curY + 23, { align: 'center' });
  if (officers.verifNip) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(100, 116, 139);
    doc.text(`NIPPPK: ${officers.verifNip}`, marginX + colW * 1.5, curY + 31, { align: 'center' });
  }

  // Column 3: Pelaku Usaha (Signature if available) + QR
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text('PELAKU USAHA', marginX + colW * 2.5, curY + 6, { align: 'center' });
  if (signatureImg) {
    const sigRatio = Math.min(28 / signatureImg.width, 13 / signatureImg.height);
    const sigW = signatureImg.width * sigRatio;
    const sigH = signatureImg.height * sigRatio;
    doc.addImage(
      signatureImg.dataUrl,
      signatureImg.format,
      marginX + colW * 2.5 - sigW / 2,
      curY + 8,
      sigW,
      sigH
    );
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  const actorLines = doc.splitTextToSize((actor.fullName || '-').toUpperCase(), colW - 8);
  doc.text(actorLines, marginX + colW * 2.5, curY + 26, { align: 'center' });

  // Vertical dividers inside sign block
  doc.setDrawColor(226, 232, 240);
  doc.line(marginX + colW, curY, marginX + colW, curY + signBlockHeight);
  doc.line(marginX + colW * 2, curY, marginX + colW * 2, curY + signBlockHeight);

  curY += signBlockHeight + 5;

  // Digital QR Verification Footer Block
  try {
    const origin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'https://umkm-database.workers.dev';
    const verifyParams = new URLSearchParams();
    if (actor.nik && String(actor.nik).trim()) {
      verifyParams.set('type', 'nik');
      verifyParams.set('q', String(actor.nik).trim());
    } else if (regCode !== '-') {
      verifyParams.set('type', 'reg');
      verifyParams.set('q', regCode);
    } else {
      verifyParams.set('type', 'nama');
      verifyParams.set('q', actor.fullName || '');
    }
    verifyParams.set('verify', '1');
    if (regCode !== '-') verifyParams.set('reg', regCode);
    if (actor.id) verifyParams.set('id', actor.id);

    const qrVerifyUrl = `${origin}/cek-data?${verifyParams.toString()}`;
    const qrBase64 = await generateQRCodeBase64(qrVerifyUrl);
    if (qrBase64) {
      if (curY + 24 > maxUsableBottom) {
        doc.addPage();
        drawContinuationHeader(doc, marginX, pageWidth, actor.fullName, actor.nik);
        curY = 22;
      }
      doc.addImage(qrBase64, 'PNG', marginX, curY, 19, 19);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(15, 23, 42);
      doc.text('VERIFIKASI ARSIP DIGITAL SIMPU', marginX + 22, curY + 4.5);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(100, 116, 139);
      doc.text(
        `Kode Registrasi: ${regCode}  •  NIK: ${actor.nik || '-'}\nStatus: SELESAI & LPJ TERVERIFIKASI (Rp ${Number(actor.lpjNominal || 0).toLocaleString('id-ID')})`,
        marginX + 22,
        curY + 9
      );
      doc.setTextColor(21, 101, 192);
      doc.setFontSize(6.3);
      doc.textWithLink('Scan QR atau klik di sini untuk verifikasi otomatis data pelaku usaha', marginX + 22, curY + 17.5, {
        url: qrVerifyUrl,
      });
    }
  } catch {
    // ignore QR generation errors
  }

  // ── 5. STANDARD A4 PAGE FOOTERS ON ALL PAGES ──────────────────────────────
  const totalPages = doc.getNumberOfPages();
  const printedAt = new Date().toLocaleString('id-ID');
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.2);
    doc.line(marginX, pageHeight - 11.5, pageWidth - marginX, pageHeight - 11.5);

    doc.setFont('helvetica', 'italic');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `SIMPU Tunas Bangsa Kepri  •  Data Pengajuan (${regCode})`,
      marginX,
      pageHeight - 7.5
    );
    doc.text(
      `Dicetak: ${printedAt}  |  Halaman ${i} dari ${totalPages}`,
      pageWidth - marginX,
      pageHeight - 7.5,
      { align: 'right' }
    );
  }

  const safeName = (actor.fullName || 'PELAKU_USAHA').replace(/[^a-z0-9]/gi, '_').toUpperCase();
  const safeNik = actor.nik || 'NIK';
  doc.save(`DATA_PENGAJUAN_${safeName}_${safeNik}.pdf`);
}

function drawContinuationHeader(
  doc: jsPDF,
  marginX: number,
  pageWidth: number,
  fullName?: string,
  nik?: string
) {
  doc.setFillColor(239, 246, 255);
  doc.setDrawColor(191, 219, 254);
  doc.setLineWidth(0.25);
  doc.roundedRect(marginX, 8, pageWidth - marginX * 2, 8.5, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(30, 64, 175);
  doc.text('TUNAS BANGSA KEPULAUAN RIAU — DATA PENGAJUAN PELAKU USAHA (LANJUTAN)', marginX + 3, 13.4);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(51, 65, 85);
  doc.text(
    `${(fullName || '-').toUpperCase()} (${nik || '-'})`,
    pageWidth - marginX - 3,
    13.4,
    { align: 'right' }
  );
  doc.setTextColor(0);
}
