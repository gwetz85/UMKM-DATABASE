import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { BusinessActor } from '@/app/lib/types'
import {
  parsePobDob,
  resolveActorDob,
  resolvePob,
  resolveRtRw,
  resolveKelurahan,
  resolveKecamatan,
  formatDateTimeIndo,
} from './utils'

const v = (x: any): string => {
  if (x === undefined || x === null) return '-'
  const s = String(x).trim()
  return s === '' ? '-' : s
}

const rupiah = (n: any) => {
  const num = Number(n)
  return isNaN(num) || !num ? '-' : 'Rp ' + num.toLocaleString('id-ID')
}

const dt = (iso?: string | null) => (iso ? formatDateTimeIndo(iso) : '-')

/**
 * Export PDF rekap data selesai (LPJ selesai): 1 pelaku usaha per halaman A4.
 */
export function generateFinishExportPdf(actors: BusinessActor[]) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  const pageW = doc.internal.pageSize.getWidth()
  const pageH = doc.internal.pageSize.getHeight()
  const margin = 12
  const printedAt = formatDateTimeIndo(new Date().toISOString())

  actors.forEach((actor, idx) => {
    if (idx > 0) doc.addPage()
    const a = actor as any
    const sd = a.surveyData || {}
    const parsed = parsePobDob(actor.pobDob || '')
    const dob = resolveActorDob(actor) || actor.dob || parsed.dob || '-'
    const pob = resolvePob(actor) || actor.pob || parsed.pob || '-'
    const kel = resolveKelurahan(actor)
    const kec = resolveKecamatan(actor, kel)

    const dtks = sd.dtks && typeof sd.dtks === 'object'
      ? (sd.dtks.masuk ? `Ya (${sd.dtks.jenis || 'DTKS'})` : 'Tidak')
      : v(sd.dtks)
    const hibah = sd.hibah && typeof sd.hibah === 'object'
      ? (sd.hibah.pernah ? `Pernah (${sd.hibah.dariMana || '-'}, ${sd.hibah.tahun || '-'})` : 'Belum Pernah')
      : v(sd.hibah)
    const izin = Array.isArray(sd.izin) ? (sd.izin.length ? sd.izin.join(', ') : '-') : v(sd.izin)

    // Header halaman
    doc.setFillColor(21, 101, 192)
    doc.rect(0, 0, pageW, 20, 'F')
    doc.setTextColor(255, 255, 255)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(13)
    doc.text('REKAP DATA PELAKU USAHA - LPJ SELESAI', margin, 9)
    doc.setFontSize(9)
    doc.setFont('helvetica', 'normal')
    doc.text('SIMPU - Sistem Informasi Managemen Pelaku Usaha Tahun 2026', margin, 15)
    doc.setTextColor(0, 0, 0)

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(12)
    doc.text(v(actor.fullName).toUpperCase(), margin, 28)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9)
    doc.text(`No. Registrasi: ${v(actor.registrationCode)}`, pageW - margin, 28, { align: 'right' })

    let y = 32
    const section = (title: string, rows: [string, string][], color: [number, number, number]) => {
      autoTable(doc, {
        startY: y,
        margin: { left: margin, right: margin },
        head: [[{ content: title, colSpan: 4, styles: { halign: 'left' } }]],
        body: rows.reduce((acc: any[], r, i) => {
          if (i % 2 === 0) acc.push([r[0], r[1], rows[i + 1]?.[0] || '', rows[i + 1]?.[1] || ''])
          return acc
        }, []),
        theme: 'grid',
        styles: { fontSize: 8, cellPadding: 1.5, overflow: 'linebreak', valign: 'top' },
        headStyles: { fillColor: color, textColor: 255, fontSize: 9 },
        columnStyles: {
          0: { fontStyle: 'bold', cellWidth: 30, fillColor: [243, 244, 246] },
          1: { cellWidth: 'auto' },
          2: { fontStyle: 'bold', cellWidth: 30, fillColor: [243, 244, 246] },
          3: { cellWidth: 'auto' },
        },
      })
      y = (doc as any).lastAutoTable.finalY + 3
    }

    section('A. DATA PELAKU USAHA', [
      ['Nama Lengkap', v(actor.fullName)],
      ['NIK', v(actor.nik)],
      ['No. KK', v(actor.noKK)],
      ['Jenis Kelamin', v(actor.gender)],
      ['Tempat Lahir', v(pob)],
      ['Tanggal Lahir', v(dob)],
      ['No. HP / WA', v(actor.phone)],
      ['Agama', v(actor.agama)],
      ['Pekerjaan', v(actor.pekerjaan)],
      ['Status Keluarga', v(actor.statusKeluarga)],
      ['Alamat', v(actor.address)],
      ['RT / RW', v(resolveRtRw(actor))],
      ['Kelurahan', v(kel)],
      ['Kecamatan', v(kec)],
      ['Kepala Keluarga', v(actor.namaKepalaKeluarga)],
      ['NIK Kep. Keluarga', v(actor.nikKepalaKeluarga)],
      ['Koordinator', v(actor.coordinator)],
      ['Link Berkas Drive', v(actor.googleDriveLink)],
    ], [21, 101, 192])

    section('B. DATA USAHA', [
      ['Nama Usaha', v(actor.businessName)],
      ['Kategori', v(actor.businessCategory)],
      ['Lokasi Usaha', v(actor.businessLocation)],
      ['Alamat Usaha', v(sd.alamatUsaha)],
      ['Bidang Usaha', v(sd.bidangUsaha)],
      ['Tahun Berdiri', v(sd.tahunBerdiri)],
      ['Peralatan', v(sd.peralatan)],
      ['Izin Usaha', izin],
      ['Modal Usaha', v(sd.modalUsaha)],
      ['Omset / Bulan', v(sd.omset)],
      ['Status DTKS', dtks],
      ['Riwayat Hibah', hibah],
    ], [46, 125, 50])

    section('C. DATA SURVEY', [
      ['Petugas Survey', v(actor.petugasSurvey || sd.namaPemilik)],
      ['Verifikator Dinas', v(actor.verifikatorDinas || actor.verifiedDinasBy)],
      ['Nama Pemilik (Survey)', v(sd.namaPemilik)],
      ['Status Pemilik', v(sd.status)],
      ['Alamat Rumah', v(sd.alamatRumah)],
      ['No. HP (Survey)', v(sd.noHp)],
      ['Email', v(sd.email)],
      ['Sosmed', v(sd.sosmed)],
      ['Rencana Penggunaan', v(sd.rencanaPenggunaan)],
      ['Hasil Survey', v(sd.hasilSurvey)],
      ['Hasil Verifikasi Dinas', v(actor.hasilVerifikasiDinas)],
      ['Keterangan Dinas', v(actor.keteranganDinas)],
      ['Koordinat GPS', a.verificationLocationDinas ? `${a.verificationLocationDinas.lat}, ${a.verificationLocationDinas.lon}` : (a.verificationLocation ? `${a.verificationLocation.lat}, ${a.verificationLocation.lon}` : '-')],
      ['Catatan Berkas', v(actor.filingNote)],
    ], [230, 81, 0])

    section('D. DATA REKENING', [
      ['Nama Bank', v(actor.bankName)],
      ['No. Rekening', v(actor.bankNumber)],
      ['Pemilik Rekening', v(actor.bankOwner)],
      ['Nominal LPJ', rupiah(actor.lpjNominal)],
    ], [106, 27, 154])

    section('E. DATA PROSES', [
      ['Tanggal Input', dt(actor.createdAt)],
      ['Tanggal Survey', sd.tanggalSurvey ? dt(sd.tanggalSurvey) : '-'],
      ['Tanggal Verifikasi Dinas', dt(actor.verifiedDinasAt)],
      ['Tanggal Selesai (Input LPJ)', dt(a.lpjDoneAt)],
    ], [0, 121, 107])

    // Footer
    doc.setFontSize(7)
    doc.setTextColor(120)
    doc.text(`Dicetak: ${printedAt}`, margin, pageH - 6)
    doc.text(`Halaman ${idx + 1} / ${actors.length}`, pageW - margin, pageH - 6, { align: 'right' })
    doc.setTextColor(0)
  })

  const nowStr = new Date().toISOString().split('T')[0]
  doc.save(`Data_Selesai_UMKM_${nowStr}.pdf`)
}
