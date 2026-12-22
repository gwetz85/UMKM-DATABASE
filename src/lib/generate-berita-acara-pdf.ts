import jsPDF from "jspdf";
import { BusinessActor, SurveyDinasData, PejabatData } from "@/app/lib/types";
import { getSurveyPhoto } from "@/lib/survey-photo-service";

// ─────────────────────────────────────────────────────────────────────────────
// Helper: wrap text and return array of lines
// ─────────────────────────────────────────────────────────────────────────────
function splitLines(doc: jsPDF, text: string, maxWidth: number): string[] {
  return doc.splitTextToSize(text || "-", maxWidth);
}

// ─────────────────────────────────────────────────────────────────────────────
// Helper: Load survey photo and convert to base64 with dimensions
// ─────────────────────────────────────────────────────────────────────────────
async function loadSurveyPhoto(url: string): Promise<{ base64: string; format: string; w: number; h: number } | null> {
  if (!url) return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = "Anonymous";
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.drawImage(img, 0, 0);
          const isPng = blob.type.includes("png");
          const format = isPng ? "PNG" : "JPEG";
          const base64 = canvas.toDataURL(isPng ? "image/png" : "image/jpeg", 0.85);
          resolve({ base64, format, w: img.width, h: img.height });
        } else {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = URL.createObjectURL(blob);
    });
  } catch {
    return null;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Helper: Format Indonesian Date accurately (Senin-Minggu, Januari-Desember)
// ─────────────────────────────────────────────────────────────────────────────
export function formatTanggalIndonesia(dateStr?: string | Date | null): {
  hari: string;
  tanggal: number;
  bulan: string;
  tahun: number;
  fullText: string;
  formattedText: string;
} {
  let targetDate = new Date();
  if (dateStr) {
    if (dateStr instanceof Date) {
      targetDate = dateStr;
    } else if (typeof dateStr === "string" && dateStr.trim() !== "") {
      const parts = dateStr.split("T")[0].split("-");
      if (parts.length === 3) {
        const y = parseInt(parts[0], 10);
        const m = parseInt(parts[1], 10) - 1;
        const d = parseInt(parts[2], 10);
        targetDate = new Date(y, m, d);
      } else {
        const parsed = new Date(dateStr);
        if (!isNaN(parsed.getTime())) targetDate = parsed;
      }
    }
  }

  const hariNames = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
  const bulanNames = [
    "Januari", "Februari", "Maret", "April", "Mei", "Juni",
    "Juli", "Agustus", "September", "Oktober", "November", "Desember"
  ];

  const dayIndex = targetDate.getDay();
  const hari = hariNames[dayIndex] || "Senin";
  const tanggal = targetDate.getDate();
  const bulan = bulanNames[targetDate.getMonth()] || "Januari";
  const tahun = targetDate.getFullYear();

  return {
    hari,
    tanggal,
    bulan,
    tahun,
    fullText: `${hari}, ${tanggal} ${bulan} ${tahun}`,
    formattedText: `Pada hari ini ${hari}, tanggal ${tanggal} ${bulan} ${tahun}, yang bertandatangan dibawah ini :`
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Main export - EXACT 1 PAGE A4
// ─────────────────────────────────────────────────────────────────────────────
export async function generateBeritaAcaraPDF(
  actor: BusinessActor,
  surveyData: SurveyDinasData,
  pejabatData?: PejabatData,
  customDate?: string | Date
): Promise<void> {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });

  const pageW = 210;
  const pageH = 297;
  const marginL = 15;
  const marginR = 15;
  const contentW = pageW - marginL - marginR; // 180 mm

  doc.setFont("helvetica");

  // ── LOAD LOGO & SURVEY PHOTO ────────────────────────────────────────────────
  let logoBase64: string | null = null;
  try {
    let res = await fetch("/logo-kepri.png");
    if (!res.ok) {
      res = await fetch("/logo.png");
    }
    const blob = await res.blob();
    logoBase64 = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result as string);
      reader.readAsDataURL(blob);
    });
  } catch {
    logoBase64 = null;
  }

  let rawSurveyPhoto = surveyData?.fotoSurveyUrl || actor?.photoSurveyUrl;
  if (!rawSurveyPhoto && actor?.id) {
    try {
      const fetched = await getSurveyPhoto(null, actor.id, actor);
      if (fetched) rawSurveyPhoto = fetched;
    } catch (e) {
      console.warn("Could not fetch decoupled survey photo for PDF:", e);
    }
  }
  const isComparison = Boolean(rawSurveyPhoto && actor?.comparisonPhotoUrl && rawSurveyPhoto === actor.comparisonPhotoUrl);
  const validSurveyPhoto = isComparison ? "" : (rawSurveyPhoto || "");
  const surveyPhotoUrl = validSurveyPhoto || "";
  const surveyPhotoData = surveyPhotoUrl ? await loadSurveyPhoto(surveyPhotoUrl) : null;

  // ── 1. KOP SURAT (PRESISI A4 WITH Standard MARGINS) ────────────────────────
  let y = 7;
  const logoH = 22;
  const logoW = 22;

  // Logo Kepri (kiri)
  if (logoBase64) {
    doc.addImage(logoBase64, "PNG", marginL, y, logoW, logoH);
  }

  // Center X untuk teks KOP (berada di tengah area sebelah kanan logo)
  const kopTextCenterX = marginL + logoW + (contentW - logoW) / 2; // 116.5 mm

  // Baris 1: P E M E R I N T A H   P R O V I N S I   K E P U L A U A N   R I A U
  doc.setFontSize(9.5);
  doc.setFont("helvetica", "normal");
  doc.text("P E M E R I N T A H   P R O V I N S I   K E P U L A U A N   R I A U", kopTextCenterX, y + 3, { align: "center" });

  // Baris 2: DINAS KOPERASI, USAHA KECIL DAN MENENGAH (BOLD, BESAR)
  doc.setFontSize(13.5);
  doc.setFont("helvetica", "bold");
  doc.text("DINAS KOPERASI, USAHA KECIL DAN MENENGAH", kopTextCenterX, y + 8, { align: "center" });

  // Baris 3-6: Alamat & Kontak (7.5pt)
  doc.setFontSize(7.5);
  doc.setFont("helvetica", "normal");
  doc.text("Pusat Pemerintahan Provinsi Kepulauan Riau Bandar Seri Kota Piring", kopTextCenterX, y + 12, { align: "center" });
  doc.text("Kawasan Perkantoran Sultan Mahmud Riayat Syah Gedung Daeng Marewah B1", kopTextCenterX, y + 15.5, { align: "center" });
  doc.text("Lantai 3 Pulau Dompak Seri Darul Makmur – Tanjungpinang Kode Pos 29124", kopTextCenterX, y + 19, { align: "center" });
  doc.text("Pos-el : diskopukmsprovinsikepri@gmail.com Laman : www.dinaskoperasiukm.kepriprov.go.id", kopTextCenterX, y + 22.5, { align: "center" });

  // Garis Bawah KOP (Satu garis tebal hitam presisi)
  y = 31;
  doc.setLineWidth(1.0);
  doc.setDrawColor(0, 0, 0);
  doc.line(marginL, y, pageW - marginR, y);

  // ── 2. JUDUL DOKUMEN ───────────────────────────────────────────────────────
  const kopX = pageW / 2;
  y += 4.5;
  doc.setFontSize(10.5);
  doc.setFont("helvetica", "bold");
  doc.text("BERITA ACARA SURVEY", kopX, y, { align: "center" });
  y += 4.2;
  doc.text("DANA HIBAH PENGUATAN MODAL KUMKM", kopX, y, { align: "center" });
  y += 4.2;
  doc.text("PROVINSI KEPULAUAN RIAU", kopX, y, { align: "center" });

  // ── 3. TANGGAL ─────────────────────────────────────────────────────────────
  y += 5.5;
  const surveyDateRaw = customDate || surveyData?.tanggalSurvey;
  const { hari, tanggal: tgl, bulan: bln, tahun: thn } = formatTanggalIndonesia(surveyDateRaw);

  doc.setFontSize(8.5);
  doc.setFont("helvetica", "normal");
  doc.text("Pada hari ini,  ", marginL, y);
  const prefixW = doc.getTextWidth("Pada hari ini,  ");
  doc.setFont("helvetica", "bolditalic");
  doc.text(hari, marginL + prefixW, y);
  const hariW = doc.getTextWidth(hari);
  doc.setFont("helvetica", "normal");
  const afterHari = `   ,  tanggal  ${tgl} ${bln} ${thn}   ,  yang bertandatangan dibawah ini :`;
  doc.text(afterHari, marginL + prefixW + hariW, y);

  // ── 4. PEJABAT 1 & 2 ───────────────────────────────────────────────────────
  const activePejabat = pejabatData || (surveyData as any)?.pejabatData;
  const p1 = activePejabat?.verifikator || { nama: "", nipppk: "", pangkat: "", jabatan: "" };
  let p2 = activePejabat?.petugas || { nama: "", nipppk: "", pangkat: "", jabatan: "" };
  if (!p2.nama && actor.petugasSurvey) {
    p2 = { ...p2, nama: actor.petugasSurvey };
  }

  const pejabatList = [
    {
      no: "1.",
      fields: [
        { label: "NAMA", val: p1.nama || "" },
        { label: "NIPPPK", val: p1.nipppk || "" },
        { label: "Pangkat/Gol. Ruang", val: p1.pangkat || "" },
        { label: "Jabatan", val: p1.jabatan || "" },
      ]
    },
    {
      no: "2.",
      fields: [
        { label: "NAMA", val: p2.nama || "" },
        { label: "NIPPPK", val: p2.nipppk || "" },
        { label: "Pangkat/Gol. Ruang", val: p2.pangkat || "" },
        { label: "Jabatan", val: p2.jabatan || "" },
      ]
    },
  ];

  const labelColW = 32;
  const colonX = marginL + 6 + labelColW;
  const valueX = colonX + 4;
  const maxPejabatValW = pageW - marginR - valueX - 4; // 134 mm

  y += 4.5;
  doc.setFontSize(8.5);

  pejabatList.forEach((p, idx) => {
    p.fields.forEach((item, fi) => {
      doc.setFont("helvetica", "normal");
      if (fi === 0) {
        doc.text(p.no, marginL, y);
      }
      doc.text(item.label, marginL + 6, y);
      doc.text(":", colonX, y);

      doc.setFont("helvetica", "bold");
      const valStr = item.val && item.val.trim() ? item.val.trim() : "-";
      const lines = doc.splitTextToSize(valStr, maxPejabatValW);
      lines.forEach((lText: string, li: number) => {
        if (li > 0) y += 3.8;
        doc.text(lText, valueX, y);
      });

      y += 4.0;
    });

    if (idx < pejabatList.length - 1) y += 1.5;
  });

  // ── 5. KALIMAT PEMBUKA ─────────────────────────────────────────────────────
  y += 1.0;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.text("Telah melaksanakan survey kepada calon penerima bantuan usaha Mikro dan Kecil Provinsi Kepulauan Riau yaitu :", marginL, y);
  y += 4.5;

  // ── 6. DATA PELAKU USAHA (No 1-15) ─────────────────────────────────────────
  const noW = 5;
  const dataLabelW = 68;
  const dataColonX = marginL + noW + dataLabelW; // 88mm
  const dataValueX = dataColonX + 3; // 91mm
  const maxValW = pageW - marginR - dataValueX - 8; // 96mm
  const lineY_offset = 1.8; // Garis berada 1.8mm di bawah baseline teks agar tidak menimpa huruf

  doc.setFontSize(8.5);

  // Helper mencetak teks pilihan: Coret yang tidak dipilih (strikethrough resmi)
  const drawOption = (x: number, yPos: number, label: string, isSelected: boolean): number => {
    doc.setFont("helvetica", isSelected ? "bold" : "normal");
    doc.setFontSize(8.5);
    doc.text(label, x, yPos);

    const w = doc.getTextWidth(label);

    // Jika TIDAK dipilih, coret dengan garis horizontal di tengah teks ("coret yang tidak perlu")
    if (!isSelected) {
      const strikeY = yPos - 1.05; // tepat di tengah tinggi huruf
      doc.setLineWidth(0.35);
      doc.setDrawColor(0, 0, 0);
      doc.line(x - 0.5, strikeY, x + w + 0.5, strikeY);
    }

    return x + w;
  };

  const renderDataRow = (
    noStr: string | null,
    label: string,
    val: string | null | undefined,
    options?: {
      lineSpacing?: number;
      fontStyle?: string;
      bold?: boolean;
    }
  ) => {
    const fStyle = options?.fontStyle || (options?.bold ? "bold" : "normal");
    const lSpacing = options?.lineSpacing || 4.3;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    if (noStr) {
      doc.text(noStr, marginL, y);
    }
    doc.text(label, marginL + noW, y);
    doc.text(":", dataColonX, y);

    doc.setFont("helvetica", fStyle);
    const rawVal = val && val.trim() ? val.trim() : "-";
    const lines = doc.splitTextToSize(rawVal, maxValW);

    lines.forEach((lineText: string, li: number) => {
      if (li > 0) y += lSpacing;
      doc.setFont("helvetica", fStyle);
      doc.text(lineText, dataValueX, y);
      doc.setLineWidth(0.2);
      doc.line(dataValueX, y + lineY_offset, pageW - marginR, y + lineY_offset);
    });

    y += 4.7;
  };

  // Row 1: Nama Usaha
  renderDataRow("1.", "Nama Usaha", surveyData.namaUsaha || actor.businessName);

  // Row 2: Nama Pemilik Usaha
  renderDataRow("2.", "Nama Pemilik Usaha", surveyData.namaPemilik || actor.fullName);

  // Row 3: NIK (prioritaskan catatan surveyData jika diubah manual di GBAS)
  renderDataRow("3.", "NIK", (surveyData as any).nik || actor.nik);

  // Row 4: Jenis Kelamin-Status *
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.text("4.", marginL, y);
  doc.text("Jenis Kelamin-Status *", marginL + noW, y);
  doc.text(":", dataColonX, y);

  const optJK = ["P", "L", "Janda", "Duda", "Lajang", "Kepala Keluarga"];
  const currentJK = surveyData.jenisKelamin?.toLowerCase().includes("perempuan")
    ? "P"
    : surveyData.jenisKelamin?.toLowerCase().includes("laki")
    ? "L"
    : "";
  const currentStatus = (surveyData.status || "").toLowerCase();

  let curJK_X = dataValueX;

  // P & L
  curJK_X = drawOption(curJK_X, y, "P", currentJK === "P") + 4.5;
  curJK_X = drawOption(curJK_X, y, "L", currentJK === "L") + 8.0;

  // Status Pernikahan / Keluarga
  curJK_X = drawOption(curJK_X, y, "Janda", currentStatus.includes("janda")) + 5.0;
  curJK_X = drawOption(curJK_X, y, "Duda", currentStatus.includes("duda")) + 5.0;
  curJK_X = drawOption(curJK_X, y, "Lajang", currentStatus.includes("lajang")) + 5.0;
  curJK_X = drawOption(curJK_X, y, "Kepala Keluarga", currentStatus.includes("kepala keluarga"));

  doc.setLineWidth(0.2);
  doc.line(dataValueX, y + lineY_offset, pageW - marginR, y + lineY_offset);
  y += 4.7;

  // Row 5: Alamat Usaha
  renderDataRow("5.", "Alamat Usaha", surveyData.alamatUsaha || actor.businessLocation || actor.address);

  // Row 6: Alamat Rumah & Kontak
  renderDataRow("6.", "Alamat Rumah", surveyData.alamatRumah || actor.address);
  renderDataRow(null, "No HP Pemilik Usaha", surveyData.noHp || actor.phone);
  renderDataRow(null, "Email", surveyData.email);
  renderDataRow(null, "Account Media Sosial", surveyData.sosmed);

  // Row 7: DTKS
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.text("7.", marginL, y);
  doc.text("Apakah Saudara Masuk dalam DTKS ?", marginL + noW, y);
  doc.text(":", dataColonX, y);

  const masukDTKS = Boolean(surveyData.dtks?.masuk);
  let curDtksX = dataValueX;
  curDtksX = drawOption(curDtksX, y, "YA", masukDTKS) + 3.0;
  doc.setFont("helvetica", "normal");
  doc.text("/", curDtksX, y);
  curDtksX += doc.getTextWidth("/") + 3.0;
  curDtksX = drawOption(curDtksX, y, "TIDAK", !masukDTKS);

  doc.setLineWidth(0.2);
  doc.line(dataValueX, y + lineY_offset, pageW - marginR, y + lineY_offset);
  y += 4.5;

  // Sub-baris: Kategori DTKS
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  const prefixDTKS = "Jika YA, DTKS Kategori * : ";
  doc.text(prefixDTKS, dataValueX, y);
  let oxDTKS = dataValueX + doc.getTextWidth(prefixDTKS) + 2;

  const optDTKS = ["PKH", "BPNT", "KIP", "LANSIA"];
  const selectedDTKS = (surveyData.dtks?.jenis || "").toUpperCase();
  optDTKS.forEach((opt, idx) => {
    const isMatched = masukDTKS && selectedDTKS.includes(opt);
    oxDTKS = drawOption(oxDTKS, y, opt, isMatched) + (idx < optDTKS.length - 1 ? 6.0 : 0);
  });

  doc.setLineWidth(0.2);
  doc.line(dataValueX, y + lineY_offset, pageW - marginR, y + lineY_offset);
  y += 4.7;

  // Row 8: Bidang Usaha
  renderDataRow("8.", "Bidang Usaha", surveyData.bidangUsaha);

  // Row 9: Peralatan Yang Digunakan
  renderDataRow("9.", "Peralatan Yang Digunakan", surveyData.peralatan);

  // Row 10: Tahun Berdiri
  renderDataRow("10.", "Tahun Berdiri", surveyData.tahunBerdiri);

  // Row 11: Izin Yang dimiliki *
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.text("11.", marginL, y);
  doc.text("Izin Yang dimiliki *", marginL + noW, y);
  doc.text(":", dataColonX, y);

  const optIzin = [
    { key: "NIB", label: "NIB" },
    { key: "HALAL", label: "HALAL" },
    { key: "PIRT", label: "PIRT" },
    { key: "LAINNYA", label: "Lainnya :" }
  ];
  let oxIzin = dataValueX;
  const currentIzin = (surveyData.izin || []).map(i => i.toUpperCase());

  optIzin.forEach((opt, idx) => {
    const isMatched = currentIzin.some(ci => ci.includes(opt.key));
    oxIzin = drawOption(oxIzin, y, opt.label, isMatched) + (idx < optIzin.length - 1 ? 7.0 : 0);
  });

  doc.setLineWidth(0.2);
  doc.line(dataValueX, y + lineY_offset, pageW - marginR, y + lineY_offset);
  y += 4.7;

  // Row 12: Modal Usaha dan Omset per bulan
  const formatUang = (raw?: string) => {
    if (!raw || raw.trim() === "" || raw.trim() === "-") return "-";
    const cleaned = raw.replace(/[^0-9]/g, "");
    if (!cleaned) return raw;
    return `Rp ${Number(cleaned).toLocaleString("id-ID")}`;
  };
  const val12 = `Modal: ${formatUang(surveyData.modalUsaha)}  |  Omset: ${formatUang(surveyData.omset)}`;
  renderDataRow("12.", "Modal Usaha dan Omset per bulan", val12);

  // Row 13: Apakah Pernah Menerima Dana Hibah ?
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.text("13.", marginL, y);
  doc.text("Apakah Pernah Menerima Dana Hibah ?", marginL + noW, y);
  doc.text(":", dataColonX, y);

  const isPernahHibah = Boolean(surveyData.hibah?.pernah);
  let oxHibah = dataValueX;

  // Pilihan YA (coret jika tidak pernah)
  oxHibah = drawOption(oxHibah, y, "YA", isPernahHibah) + 5.0;

  // "Dari mana :"
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.text("Dari mana :", oxHibah, y);
  oxHibah += doc.getTextWidth("Dari mana :") + 2;

  const dariManaVal = isPernahHibah && surveyData.hibah?.dariMana ? surveyData.hibah.dariMana : "-";
  doc.setFont("helvetica", isPernahHibah ? "bold" : "normal");
  doc.text(dariManaVal, oxHibah, y);
  const dariManaW = Math.max(22, doc.getTextWidth(dariManaVal) + 2);
  doc.setLineWidth(0.2);
  doc.line(oxHibah, y + lineY_offset, oxHibah + dariManaW, y + lineY_offset);
  oxHibah += dariManaW + 5.0;

  // "Tahun :"
  doc.setFont("helvetica", "normal");
  doc.text("Tahun :", oxHibah, y);
  oxHibah += doc.getTextWidth("Tahun :") + 2;

  const tahunVal = isPernahHibah && surveyData.hibah?.tahun ? String(surveyData.hibah.tahun) : "-";
  doc.setFont("helvetica", isPernahHibah ? "bold" : "normal");
  doc.text(tahunVal, oxHibah, y);
  doc.setLineWidth(0.2);
  doc.line(oxHibah, y + lineY_offset, pageW - marginR, y + lineY_offset);

  y += 4.5;

  // Baris kedua: Pilihan TIDAK (coret jika pernah)
  drawOption(dataValueX, y, "TIDAK", !isPernahHibah);
  doc.setLineWidth(0.2);
  doc.line(dataValueX, y + lineY_offset, pageW - marginR, y + lineY_offset);
  y += 4.7;

  // Row 14: Rencana Penggunaan Dana Hibah
  renderDataRow("14.", "Rencana Penggunaan Dana Hibah", surveyData.rencanaPenggunaan);

  // Row 15: Hasil Survey
  renderDataRow("15.", "Hasil Survey", surveyData.hasilSurvey);

  // Tambah 2 garis kosong ke bawah untuk Hasil Survey
  for (let extra = 0; extra < 2; extra++) {
    doc.setLineWidth(0.2);
    doc.line(dataValueX, y + lineY_offset, pageW - marginR, y + lineY_offset);
    if (extra < 1) {
      y += 4.7;
    }
  }

  // ── 7. TABEL TANDA TANGAN (TEPAT 5mm DI BAWAH GARIS TERAKHIR HASIL SURVEY) ─────
  const header1H = 5.5;
  const signBoxH = 20.5;
  const metaHeaderH = 5.5;
  const metaSignH = 20.5;
  const totalTtH = header1H + signBoxH + metaHeaderH + metaSignH; // 52.0 mm

  // Posisi garis terakhir Hasil Survey
  const lastLineY = y + lineY_offset;
  // Spasi dari batas garis ke tabel tanda tangan = 5mm
  const ttStartY = lastLineY + 5.0;

  const colTimSurveyW = 110; // 2 Kolom x 55mm = 110mm
  const colPenerimaW = 70;   // 1 Kolom = 70mm (Total 180mm)
  const col1W = 55;
  const col2W = 55;

  doc.setDrawColor(0, 0, 0);
  doc.setTextColor(0, 0, 0);
  doc.setLineWidth(0.4);

  // --- HEADER 1: TIM SURVEY (2 Kolom) & CALON PENERIMA DANA HIBAH (1 Kolom) ---
  doc.setFillColor(226, 239, 218); // Hijau muda #E2EFDA
  doc.setDrawColor(0, 0, 0);
  doc.setTextColor(0, 0, 0);

  // Rect Header Tim Survey (2 Kolom = 110mm)
  doc.rect(marginL, ttStartY, colTimSurveyW, header1H, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.text("TIM SURVEY", marginL + colTimSurveyW / 2, ttStartY + 3.8, { align: "center" });

  // Rect Header Calon Penerima Dana Hibah (70mm)
  doc.setFillColor(226, 239, 218);
  doc.rect(marginL + colTimSurveyW, ttStartY, colPenerimaW, header1H, "FD");
  doc.setFontSize(7.5);
  doc.text("CALON PENERIMA DANA HIBAH", marginL + colTimSurveyW + colPenerimaW / 2, ttStartY + 3.8, { align: "center" });

  // --- BOX TTD TIM SURVEY (2 KOLOM) & PENERIMA (1 KOLOM – TANDA TANGAN BIASA) ---
  const signY = ttStartY + header1H;

  // Box Tim Survey 1 & 2
  doc.rect(marginL, signY, col1W, signBoxH);
  doc.rect(marginL + col1W, signY, col2W, signBoxH);

  if (p1.nama) {
    doc.setFont("helvetica", "bold");
    const p1Lines = doc.splitTextToSize(p1.nama.toUpperCase(), col1W - 4);
    if (p1Lines.length > 1) {
      doc.setFontSize(5.5);
      p1Lines.forEach((l: string, li: number) => {
        doc.text(l, marginL + col1W / 2, signY + signBoxH - 2.0 - (p1Lines.length - 1 - li) * 2.2, { align: "center" });
      });
    } else {
      doc.setFontSize(6.5);
      doc.text(p1.nama.toUpperCase(), marginL + col1W / 2, signY + signBoxH - 2.0, { align: "center" });
    }
  }
  if (p2.nama) {
    doc.setFont("helvetica", "bold");
    const p2Lines = doc.splitTextToSize(p2.nama.toUpperCase(), col2W - 4);
    if (p2Lines.length > 1) {
      doc.setFontSize(5.5);
      p2Lines.forEach((l: string, li: number) => {
        doc.text(l, marginL + col1W + col2W / 2, signY + signBoxH - 2.0 - (p2Lines.length - 1 - li) * 2.2, { align: "center" });
      });
    } else {
      doc.setFontSize(6.5);
      doc.text(p2.nama.toUpperCase(), marginL + col1W + col2W / 2, signY + signBoxH - 2.0, { align: "center" });
    }
  }

  // Box Calon Penerima Dana Hibah – kolom tanda tangan (elektronik jika ada, atau kosong)
  const penerimaX = marginL + colTimSurveyW;
  doc.rect(penerimaX, signY, colPenerimaW, signBoxH);

  // Jika ada tanda tangan elektronik pelaku usaha, sematkan secara proporsional di atas garis
  const rawSignature = surveyData?.tandaTanganPelakuUsaha || actor?.tandaTanganPelakuUsaha || (actor as any)?.surveyData?.tandaTanganPelakuUsaha;
  if (rawSignature && typeof rawSignature === "string" && rawSignature.startsWith("data:image")) {
    try {
      const imgProps = doc.getImageProperties(rawSignature);
      const maxSigW = 46; // mm
      const maxSigH = 14; // mm
      let sigW = maxSigW;
      let sigH = (imgProps.height * sigW) / imgProps.width;
      if (sigH > maxSigH) {
        sigH = maxSigH;
        sigW = (imgProps.width * sigH) / imgProps.height;
      }
      const sigX = penerimaX + (colPenerimaW - sigW) / 2;
      const sigY = (signY + signBoxH - 3.2) - sigH;
      doc.addImage(rawSignature, "PNG", sigX, sigY, sigW, sigH);
    } catch (sigErr) {
      console.warn("Gagal menyematkan tanda tangan pelaku usaha ke PDF:", sigErr);
    }
  }

  // Titik-titik nama di bagian bawah kotak penerima
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  doc.text("...........................................", penerimaX + colPenerimaW / 2, signY + signBoxH - 2.5, { align: "center" });

  // --- HEADER 2: MENGETAHUI/VERIFIKATOR ---
  const metaHeaderY = signY + signBoxH;

  doc.setFillColor(226, 239, 218);
  doc.rect(marginL, metaHeaderY, contentW, metaHeaderH, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.text("MENGETAHUI/VERIFIKATOR", marginL + contentW / 2, metaHeaderY + 3.8, { align: "center" });

  // --- BARIS BAWAH: 4 SUB-KOLOM (KORLAP / CATATAN) ---
  const metaSignY = metaHeaderY + metaHeaderH;
  const subColW = 45; // 45mm x 4 = 180mm

  // Box 1: Kosong + titik-titik
  doc.rect(marginL, metaSignY, subColW, metaSignH);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  doc.text("...................................................", marginL + subColW / 2, metaSignY + metaSignH - 3, { align: "center" });

  // Box 2: Catatan :
  doc.rect(marginL + subColW, metaSignY, subColW, metaSignH);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.text("Catatan :", marginL + subColW + 2, metaSignY + 4);

  // Box 3: KORLAP/RT/RW/LURAH/CAMAT SETEMPAT
  const subH3 = 5.5;
  doc.setFillColor(226, 239, 218);
  doc.rect(marginL + subColW * 2, metaSignY, subColW, subH3, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(5.2);
  doc.text("KORLAP/RT/RW/LURAH/CAMAT SETEMPAT", marginL + subColW * 2 + subColW / 2, metaSignY + 3.6, { align: "center" });
  doc.rect(marginL + subColW * 2, metaSignY + subH3, subColW, metaSignH - subH3);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  doc.text("...................................................", marginL + subColW * 2 + subColW / 2, metaSignY + metaSignH - 3, { align: "center" });

  // Box 4: Catatan :
  doc.rect(marginL + subColW * 3, metaSignY, subColW, metaSignH);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.text("Catatan :", marginL + subColW * 3 + 2, metaSignY + 4);

  // BORDER TEBAL LUAR KESELURUHAN TABEL TANDA TANGAN
  doc.setLineWidth(0.8);
  doc.rect(marginL, ttStartY, contentW, totalTtH);

  // ── HALAMAN 2: FOTO SURVEY + BADGE TERVERIFIKASI ───────────────────────────
  doc.addPage();
  doc.setFont("helvetica");

  // KOP halaman 2
  let y2 = 6;
  if (logoBase64) {
    doc.addImage(logoBase64, "PNG", marginL, y2, logoW, logoH);
  }
  const kopTextCenterX2 = marginL + logoW + (contentW - logoW) / 2;
  doc.setFontSize(9.5);
  doc.setFont("helvetica", "normal");
  doc.text("P E M E R I N T A H   P R O V I N S I   K E P U L A U A N   R I A U", kopTextCenterX2, y2 + 3, { align: "center" });
  doc.setFontSize(13.5);
  doc.setFont("helvetica", "bold");
  doc.text("DINAS KOPERASI, USAHA KECIL DAN MENENGAH", kopTextCenterX2, y2 + 8, { align: "center" });
  doc.setFontSize(7.5);
  doc.setFont("helvetica", "normal");
  doc.text("Pusat Pemerintahan Provinsi Kepulauan Riau Bandar Seri Kota Piring", kopTextCenterX2, y2 + 12, { align: "center" });
  doc.text("Kawasan Perkantoran Sultan Mahmud Riayat Syah Gedung Daeng Marewah B1", kopTextCenterX2, y2 + 15.5, { align: "center" });
  doc.text("Lantai 3 Pulau Dompak Seri Darul Makmur – Tanjungpinang Kode Pos 29124", kopTextCenterX2, y2 + 19, { align: "center" });
  doc.text("Pos-el : diskopukmsprovinsikepri@gmail.com Laman : www.dinaskoperasiukm.kepriprov.go.id", kopTextCenterX2, y2 + 22.5, { align: "center" });

  y2 = 30;
  doc.setLineWidth(1.0);
  doc.setDrawColor(0, 0, 0);
  doc.line(marginL, y2, pageW - marginR, y2);

  // Subjudul halaman 2
  y2 += 7;
  doc.setFontSize(10);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(0, 0, 0);
  doc.text("FOTO SURVEY", pageW / 2, y2, { align: "center" });
  y2 += 4.5;
  doc.setFontSize(8.5);
  doc.setFont("helvetica", "normal");
  doc.text(`Pelaku Usaha: ${actor.fullName || "-"}`, pageW / 2, y2, { align: "center" });
  y2 += 8;

  if (surveyPhotoData) {
    // Hitung dimensi foto agar proporsional, maks 140mm x 160mm
    const maxImgW = 140;
    const maxImgH = 160;
    let imgW = maxImgW;
    let imgH = imgW * (surveyPhotoData.h / surveyPhotoData.w);
    if (imgH > maxImgH) {
      imgH = maxImgH;
      imgW = imgH * (surveyPhotoData.w / surveyPhotoData.h);
    }
    const imgX = (pageW - imgW) / 2;

    // Border kotak foto
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.5);
    doc.rect(imgX - 2, y2 - 2, imgW + 4, imgH + 4);

    try {
      doc.addImage(surveyPhotoData.base64, surveyPhotoData.format, imgX, y2, imgW, imgH);
    } catch (e) {
      console.error("Error embedding survey photo page 2:", e);
    }

    y2 += imgH + 8;

    // Badge TERVERIFIKASI di bawah foto
    const textVerif = "TERVERIFIKASI";
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    const textVerifW = doc.getTextWidth(textVerif);
    const iconW = 6;
    const badgeTotalW = iconW + 2 + textVerifW;
    const badgeStartX = (pageW - badgeTotalW) / 2;
    const badgeY = y2;

    // Lingkaran hijau
    doc.setFillColor(34, 197, 94);
    doc.circle(badgeStartX + 2.8, badgeY - 1.8, 3.0, "F");

    // Centang putih
    doc.setDrawColor(255, 255, 255);
    doc.setLineWidth(0.8);
    doc.line(badgeStartX + 1.5, badgeY - 1.8, badgeStartX + 2.4, badgeY - 0.8);
    doc.line(badgeStartX + 2.4, badgeY - 0.8, badgeStartX + 4.4, badgeY - 2.8);

    // Teks TERVERIFIKASI hijau
    doc.setTextColor(22, 163, 74);
    doc.text(textVerif, badgeStartX + iconW + 2, badgeY, { align: "left" });

    doc.setTextColor(0, 0, 0);
    doc.setDrawColor(0, 0, 0);
  } else {
    // Tidak ada foto: tampilkan placeholder
    const boxW = 120;
    const boxH = 80;
    const boxX = (pageW - boxW) / 2;
    doc.setDrawColor(180, 180, 180);
    doc.setLineWidth(0.5);
    doc.setFillColor(248, 248, 248);
    doc.rect(boxX, y2, boxW, boxH, "FD");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(150, 150, 150);
    doc.text("[ Foto Survey Tidak Tersedia ]", pageW / 2, y2 + boxH / 2, { align: "center" });

    y2 += boxH + 8;

    // Badge TERVERIFIKASI tetap ditampilkan meski tanpa foto
    const textVerif = "TERVERIFIKASI";
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(0, 0, 0);
    const textVerifW = doc.getTextWidth(textVerif);
    const iconW = 6;
    const badgeTotalW = iconW + 2 + textVerifW;
    const badgeStartX = (pageW - badgeTotalW) / 2;
    const badgeY = y2;

    doc.setFillColor(34, 197, 94);
    doc.circle(badgeStartX + 2.8, badgeY - 1.8, 3.0, "F");
    doc.setDrawColor(255, 255, 255);
    doc.setLineWidth(0.8);
    doc.line(badgeStartX + 1.5, badgeY - 1.8, badgeStartX + 2.4, badgeY - 0.8);
    doc.line(badgeStartX + 2.4, badgeY - 0.8, badgeStartX + 4.4, badgeY - 2.8);
    doc.setTextColor(22, 163, 74);
    doc.text(textVerif, badgeStartX + iconW + 2, badgeY, { align: "left" });

    doc.setTextColor(0, 0, 0);
    doc.setDrawColor(0, 0, 0);
  }

  // ── SIMPAN PDF ─────────────────────────────────────────────────────────────
  const safeName = (actor.fullName || "Pelaku-Usaha").replace(/[^a-zA-Z0-9]/g, "_");
  doc.save(`Berita_Acara_Survey_${safeName}.pdf`);
}

