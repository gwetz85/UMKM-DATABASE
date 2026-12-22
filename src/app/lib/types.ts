
export type BusinessActorStatus = 'pending' | 'hold' | 'lengkapi_data' | 'verified_actor' | 'verified_dinas' | 'bank_pending' | 'lpj_pending' | 'finish' | 'rejected' | 'blacklist' | 'verifikasi_manual';

export interface SurveyDinasData {
  namaUsaha: string;
  namaPemilik: string;
  nik?: string;
  jenisKelamin: 'Laki-Laki' | 'Perempuan' | string;
  status: 'Janda' | 'Duda' | 'Lajang' | 'Kepala Keluarga' | string;
  alamatRumah: string;
  alamatUsaha?: string;
  noHp: string;
  email: string;
  sosmed: string;
  dtks: {
    masuk: boolean;
    jenis?: 'PKH' | 'BPNT' | 'KIP' | 'LANSIA' | string;
  };
  bidangUsaha: string;
  peralatan: string;
  tahunBerdiri: string;
  izin: string[];
  modalUsaha: string;
  omset: string;
  hibah: {
    pernah: boolean;
    dariMana?: string;
    tahun?: string;
  };
  rencanaPenggunaan: string;
  hasilSurvey: string;
  fotoSurveyUrl?: string;
  hasPhoto?: boolean;
  tanggalSurvey?: string;
  pejabatData?: PejabatData;
  tandaTanganPelakuUsaha?: string;
  editedInGbas?: boolean;
  editedInGbasAt?: string;
  editedInGbasBy?: string;
}

export type ActorReplacementReason =
  | 'Meninggal Dunia'
  | 'Sakit Berkepanjangan'
  | 'Tidak bertempat tinggal di Tanjungpinang lagi';

export interface ActorReplacementPreviousData {
  fullName: string;
  nik: string;
  noKK: string;
  address: string;
  businessName: string;
  businessLocation: string;
  bankName?: string;
  bankNumber?: string;
  bankOwner?: string;
  gender?: string;
  pob?: string;
  dob?: string;
  pobDob?: string;
  status?: BusinessActorStatus;
}

export interface ActorReplacementData {
  isReplaced: boolean;
  alasanPenggantian: ActorReplacementReason | string;
  statusHubungan: string;
  namaPengganti: string;
  nikPengganti: string;
  noKKPengganti: string;
  alamatPengganti: string;
  usahaDialihkan: string;
  lokasiUsahaPengganti: string;
  replacedAt: string;
  replacedBy: string;
  previousData: ActorReplacementPreviousData;
}

export interface BusinessActor {
  id: string;
  hasSurveyPhoto?: boolean;
  fullName: string;
  nik: string;
  noKK: string;
  pobDob: string;
  pob?: string;
  dob?: string;
  gender: 'Laki-laki' | 'Perempuan';
  phone: string;
  agama?: string;
  pekerjaan?: string;
  address: string;
  rtRw: string;
  kelurahan: string;
  kecamatan: string;
  tanggalCetakKtp?: string;
  statusKeluarga?: string;
  namaKepalaKeluarga?: string;
  nikKepalaKeluarga?: string;
  pobKepalaKeluarga?: string;
  dobKepalaKeluarga?: string;
  pobDobKepalaKeluarga?: string;
  agamaKepalaKeluarga?: string;
  pekerjaanKepalaKeluarga?: string;
  tanggalCetakKk?: string;
  businessCategory: 'Kuliner' | 'Non Kuliner' | 'Bukan Kuliner' | string;
  businessName: string;
  businessLocation: string;
  coordinator: string;
  petugasSurvey?: string;
  bankNumber?: string;
  bankOwner?: string;
  bankName?: string;
  ktpUri?: string;
  kkUri?: string;
  nibUri?: string;
  photoUsahaUri?: string;
  comparisonPhotoUrl?: string;
  photoSurveyUrl?: string;
  status: BusinessActorStatus;
  rejectionReason?: string;
  createdAt: string;
  ownerId: string;
  createdBy?: string; // Nama user yang menginput data
  lpjNominal?: number;
  lpjEntryDate?: string;
  hasilVerifikasiDinas?: string;
  keteranganDinas?: string;
  readyForLPJ?: boolean;
  registrationCode?: string;
  filingNote?: string;
  surveyData?: SurveyDinasData;
  surveyProgress?: number;
  tandaTanganPelakuUsaha?: string;
  verificationLocationDinas?: { lat: number; lon: number };
  googleDriveLink?: string;
  verifikatorDinas?: string;
  pejabatData?: PejabatData;
  lastDraftBy?: string;
  lastDraftAt?: string;
  dikembalikanKePetugasAt?: string;
  dikembalikanKePetugasBy?: string;
  dikembalikanKePetugasReason?: string;
  dikembalikanKeVerifikatorAt?: string;
  dikembalikanKeVerifikatorBy?: string;
  dikembalikanKeVerifikatorReason?: string;
  catatanPengembalian?: string;
  verifiedDinasAt?: string;
  verifiedDinasBy?: string;
  berkasDinasVerified?: boolean;
  berkasDinasVerifiedAt?: string;
  berkasDinasVerifiedBy?: string;
  alasanCancelDinas?: string;
  cancelDinasPhotoUrl?: string;
  cancelDinasAt?: string;
  cancelDinasBy?: string;
  dihapusDinasAt?: string;
  dihapusDinasBy?: string;
  bpjsSubmissionStatus?: 'accepted' | 'rejected' | 'pending';
  bpjsCheckStatus?: 'sesuai' | 'ditolak' | 'belum_dicek' | string;
  bpjsStatus?: string;
  bpjsKeterangan?: string;
  bpjsCheckNote?: string;
  bpjsCheckedAt?: string;
  bpjsSourceFile?: string;
  bpjsKpj?: string;
  attendanceStatus?: 'hadir' | 'belum_hadir' | 'izin' | 'sakit' | string;
  attendanceUpdatedAt?: string | null;
  attendanceUpdatedBy?: string | null;
  attendanceNotes?: string | null;
  attendanceDesk?: string | null;
  attendanceNoAbsen?: string | null;
  attendanceSchedule?: string | null;
  attendanceDate?: string | null;
  isReplaced?: boolean;
  statusPenggantian?: 'diganti' | string;
  replacementData?: ActorReplacementData;
  replacementHistory?: ActorReplacementData[];
}

export interface PejabatItem {
  nama: string;
  nipppk: string;
  pangkat: string;
  jabatan: string;
}

export interface PejabatData {
  verifikator: PejabatItem;
  petugas: PejabatItem;
  updatedAt?: string;
}

export interface DataHoldKelengkapanBerkas {
  ktp: boolean;
  kk: boolean;
  nib: boolean;
  photoUsaha: boolean;
}

export interface DataHold {
  id: string;
  fullName: string;
  nik: string;
  pob?: string;
  dob?: string;
  pobDob?: string;
  address: string;
  noKK: string;
  phone: string;
  businessName: string;
  businessAddress: string;
  kelengkapanBerkas: DataHoldKelengkapanBerkas;
  catatan?: string;
  createdBy?: string;
  createdById?: string;
  createdAt: string;
  updatedAt?: string;
  status?: string;
}
