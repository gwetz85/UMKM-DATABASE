import { Database, ref, runTransaction } from "firebase/database";
import { normalizeCoordinator } from "./coordinator-utils";
import { resolveRtRw, resolveKelurahan, resolveKecamatan, resolvePob, parsePobDob, extractDobFromNik, resolveActorDob, resolveActorPobDob } from "./utils";

export interface SystemStats {
  totalActors: number;
  gender: {
    laki: number;
    perempuan: number;
    unknown: number;
  };
  verifiedGender?: {
    'Laki-laki': number;
    'Perempuan': number;
  };
  status: {
    pending: number;
    verified: number;
    rejected: number;
    finish: number;
  };
  detailedStatus?: {
    survey: number;
    verifikasi: number;
    hasilVerifikasi: number;
    lpj: number;
    selesai: number;
    selesaiLpj?: number;
  };
  kelurahan: Record<string, number>;
  coordinator: Record<string, number>;
  coordinatorRekening: Record<string, number>;
  lastUpdated: string;
  lastDetailedSyncAt?: string;
}

// Helper to determine if an actor is cancelled by dinas
export const isCancelDinas = (actorData: any) => {
  if (!actorData) return false;
  const status = (actorData.status || "").toLowerCase();
  return (status === 'verified_dinas' && actorData.hasilVerifikasiDinas === 'Tidak Lolos') || Boolean(actorData.alasanCancelDinas);
};

// Helper to determine if a status/actor is considered "Verified" for stats purposes
export const isVerifiedStatus = (actorData: any) => {
  if (!actorData) return false;
  if (typeof actorData === 'object' && isCancelDinas(actorData)) return false;
  const status = (typeof actorData === 'string' ? actorData : actorData.status || "").toLowerCase();
  return ['verified_actor', 'verified_dinas', 'bank_pending', 'lpj_pending', 'finish', 'dihapus_dinas'].includes(status);
};

// Helper to get general category
export const getCategory = (actorData: any) => {
  if (!actorData) return null;
  if (typeof actorData === 'object' && isCancelDinas(actorData)) return 'rejected';
  const status = (typeof actorData === 'string' ? actorData : actorData.status || "").toLowerCase();
  if (['pending', 'lengkapi_data', 'verifikasi_manual', 'hold'].includes(status)) return 'pending';
  if (status === 'rejected') return 'rejected';
  if (isVerifiedStatus(actorData)) return 'verified';
  return null;
};

export function extractCleanSurveyData(sd: any) {
  if (!sd || typeof sd !== 'object') return undefined;
  const clean: any = {
    hasSurvey: true,
    tanggalSurvey: sd.tanggalSurvey || '',
    status: sd.status || '',
    modalUsaha: sd.modalUsaha || '',
    omset: sd.omset || '',
    peralatan: sd.peralatan || '',
    rencanaPenggunaan: sd.rencanaPenggunaan || '',
    hasilSurvey: sd.hasilSurvey || '',
    bidangUsaha: sd.bidangUsaha || '',
    tahunBerdiri: sd.tahunBerdiri || '',
    izin: Array.isArray(sd.izin) ? sd.izin : (sd.izin ? [String(sd.izin)] : []),
    namaUsaha: sd.namaUsaha || '',
    namaPemilik: sd.namaPemilik || '',
    nik: sd.nik || '',
    jenisKelamin: sd.jenisKelamin || '',
    alamatUsaha: sd.alamatUsaha || '',
    alamatRumah: sd.alamatRumah || '',
    noHp: sd.noHp || '',
    email: sd.email || '',
    sosmed: sd.sosmed || '',
    ...(sd.editedInGbas ? {
      editedInGbas: true,
      editedInGbasAt: sd.editedInGbasAt || '',
      editedInGbasBy: sd.editedInGbasBy || '',
    } : {}),
  };

  if (sd.dtks) {
    clean.dtks = { masuk: Boolean(sd.dtks.masuk), jenis: sd.dtks.jenis || '' };
  }
  if (sd.hibah) {
    clean.hibah = { pernah: Boolean(sd.hibah.pernah), dariMana: sd.hibah.dariMana || '', tahun: sd.hibah.tahun || '' };
  }
  if (sd.pejabatData) {
    clean.pejabatData = sd.pejabatData;
  }
  return clean;
}

// Helper to get detailed stage for Dinas workflow (Tahap 1, 2, 3, 4)
export const getDetailedStage = (actorData: any): keyof NonNullable<SystemStats['detailedStatus']> | null => {
  if (!actorData || !isVerifiedStatus(actorData)) return null;
  if (isCancelDinas(actorData)) return null;
  const s = (actorData.status || "").toLowerCase();
  if (s === 'lpj_pending' || s === 'verified_actor') return 'survey';
  if (s === 'verified_dinas') {
    if (Boolean(actorData.berkasDinasVerified)) return 'hasilVerifikasi';
    return 'verifikasi';
  }
  if (s === 'bank_pending') {
    if (actorData.bankNumber && String(actorData.bankNumber).trim() !== '') return 'selesai';
    return 'verifikasi';
  }
  if (s === 'finish') {
    if (actorData.readyForLPJ && (!actorData.lpjNominal || Number(actorData.lpjNominal) <= 0)) return 'lpj';
    return 'selesai';
  }
  return null;
};

// Helper to determine if an actor appears in Menu Data Selesai (/finish: status === 'finish' && lpjNominal > 0)
export const isSelesaiLpjActor = (actorData: any): boolean => {
  if (!actorData || !isVerifiedStatus(actorData) || isCancelDinas(actorData)) return false;
  const s = (actorData.status || "").toLowerCase();
  return s === 'finish' && Boolean(actorData.lpjNominal) && Number(actorData.lpjNominal) > 0;
};

// Helper to determine if an actor is "Processed" (Verified or Rejected/Cancelled)
export const isProcessed = (actorData: any) => {
  const cat = getCategory(actorData);
  return cat === 'verified' || cat === 'rejected';
};

// Helper to normalize gender
export const normGender = (g?: string) => {
  const val = (g || "").toLowerCase().trim();
  if (val === 'laki-laki' || val === 'l') return 'laki';
  if (val === 'perempuan' || val === 'p') return 'perempuan';
  return 'unknown';
};

export const normGenderKey = (g?: string): 'Laki-laki' | 'Perempuan' => {
  const val = (g || "").toLowerCase().trim();
  if (val === 'perempuan' || val === 'p') return 'Perempuan';
  return 'Laki-laki';
};

const ensureStatsStructure = (currentStats: SystemStats | null): SystemStats => {
  const base: SystemStats = currentStats || {
    totalActors: 0,
    gender: { laki: 0, perempuan: 0, unknown: 0 },
    verifiedGender: { 'Laki-laki': 0, 'Perempuan': 0 },
    status: { pending: 0, verified: 0, rejected: 0, finish: 0 },
    detailedStatus: { survey: 0, verifikasi: 0, hasilVerifikasi: 0, lpj: 0, selesai: 0, selesaiLpj: 0 },
    kelurahan: {},
    coordinator: {},
    coordinatorRekening: {},
    lastUpdated: new Date().toISOString()
  };

  if (!base.gender) base.gender = { laki: 0, perempuan: 0, unknown: 0 };
  if (!base.verifiedGender) base.verifiedGender = { 'Laki-laki': 0, 'Perempuan': 0 };
  if (!base.status) base.status = { pending: 0, verified: 0, rejected: 0, finish: 0 };
  if (!base.detailedStatus) {
    base.detailedStatus = { survey: 0, verifikasi: 0, hasilVerifikasi: 0, lpj: 0, selesai: 0, selesaiLpj: 0 };
  } else {
    if (base.detailedStatus.survey === undefined) base.detailedStatus.survey = 0;
    if (base.detailedStatus.verifikasi === undefined) base.detailedStatus.verifikasi = 0;
    if (base.detailedStatus.hasilVerifikasi === undefined) base.detailedStatus.hasilVerifikasi = 0;
    if (base.detailedStatus.lpj === undefined) base.detailedStatus.lpj = 0;
    if (base.detailedStatus.selesai === undefined) base.detailedStatus.selesai = 0;
    if (base.detailedStatus.selesaiLpj === undefined) base.detailedStatus.selesaiLpj = 0;
  }
  if (!base.kelurahan) base.kelurahan = {};
  if (!base.coordinator) base.coordinator = {};
  if (!base.coordinatorRekening) base.coordinatorRekening = {};

  return base;
};

export async function updateStatsOnNewActor(database: Database, actorData: any) {
  const statsRef = ref(database, 'system_stats');
  
  await runTransaction(statsRef, (rawStats: SystemStats | null) => {
    const currentStats = ensureStatsStructure(rawStats);
    
    // Update total and gender counts ONLY if processed
    if (isProcessed(actorData)) {
      currentStats.totalActors += 1;
      const g = normGender(actorData.gender);
      currentStats.gender[g] = (currentStats.gender[g] || 0) + 1;
    }
    
    // Update status stats
    const cat = getCategory(actorData);
    if (cat && currentStats.status[cat as keyof typeof currentStats.status] !== undefined) {
      currentStats.status[cat as keyof typeof currentStats.status] = (currentStats.status[cat as keyof typeof currentStats.status] || 0) + 1;
    }
    
    // Kelurahan, Coordinator & Detailed stage stats are ONLY for verified actors (excluding cancelled)
    if (isVerifiedStatus(actorData)) {
      const gKey = normGenderKey(actorData.gender);
      currentStats.verifiedGender![gKey] = (currentStats.verifiedGender![gKey] || 0) + 1;

      if (actorData.kelurahan) {
        const kel = actorData.kelurahan.toUpperCase().trim();
        currentStats.kelurahan[kel] = (currentStats.kelurahan[kel] || 0) + 1;
      }
      if (actorData.coordinator) {
        const coord = normalizeCoordinator(actorData.coordinator).toUpperCase().trim();
        currentStats.coordinator[coord] = (currentStats.coordinator[coord] || 0) + 1;
        // Count actors with bank account already input
        if (actorData.bankNumber && String(actorData.bankNumber).trim() !== '') {
          currentStats.coordinatorRekening[coord] = (currentStats.coordinatorRekening[coord] || 0) + 1;
        }
      }

      const stage = getDetailedStage(actorData);
      if (stage) {
        currentStats.detailedStatus![stage] = (currentStats.detailedStatus![stage] || 0) + 1;
      }
      if (isSelesaiLpjActor(actorData)) {
        currentStats.detailedStatus!.selesaiLpj = (currentStats.detailedStatus!.selesaiLpj || 0) + 1;
      }
    }

    currentStats.lastUpdated = new Date().toISOString();
    return currentStats;
  });

  syncActorToSearchIndex(database, actorData).catch(() => {});
}

export async function updateStatsOnStatusChange(
  database: Database, 
  oldStatusOrData: any, 
  newStatusOrData: any, 
  actorData?: any
) {
  const statsRef = ref(database, 'system_stats');
  const baseActor = actorData || {};
  const oldObj = typeof oldStatusOrData === 'object' 
    ? { ...oldStatusOrData } 
    : { ...baseActor, status: oldStatusOrData };
  const newObj = typeof newStatusOrData === 'object' 
    ? { ...oldObj, ...baseActor, ...newStatusOrData } 
    : { ...oldObj, status: newStatusOrData };
  const mergedActor = { ...oldObj, ...newObj };
  
  await runTransaction(statsRef, (rawStats: SystemStats | null) => {
    const currentStats = ensureStatsStructure(rawStats);

    const oldCat = getCategory(oldObj);
    const newCat = getCategory(newObj);
    
    if (oldCat !== newCat) {
      // Decrement old category
      if (oldCat && currentStats.status[oldCat as keyof typeof currentStats.status] > 0) {
        currentStats.status[oldCat as keyof typeof currentStats.status] = Math.max(0, currentStats.status[oldCat as keyof typeof currentStats.status] - 1);
      }
      
      // Increment new category
      if (newCat && currentStats.status[newCat as keyof typeof currentStats.status] !== undefined) {
        currentStats.status[newCat as keyof typeof currentStats.status] = (currentStats.status[newCat as keyof typeof currentStats.status] || 0) + 1;
      }
    }

    // Handle Total Actors and Gender counts (only for processed)
    const wasProcessed = isProcessed(oldObj);
    const isProcessedNow = isProcessed(newObj);
    const g = normGender(mergedActor.gender);

    if (!wasProcessed && isProcessedNow) {
      currentStats.totalActors += 1;
      currentStats.gender[g] = (currentStats.gender[g] || 0) + 1;
    } else if (wasProcessed && !isProcessedNow) {
      currentStats.totalActors = Math.max(0, currentStats.totalActors - 1);
      currentStats.gender[g] = Math.max(0, (currentStats.gender[g] || 0) - 1);
    }

    // Handle Kelurahan & Coordinator stats & verifiedGender (only for verified)
    const wasVerified_KC = isVerifiedStatus(oldObj);
    const isVerifiedNow_KC = isVerifiedStatus(newObj);
    const gKey = normGenderKey(mergedActor.gender);
    
    const oldHasRekening = wasVerified_KC && !!(oldObj.bankNumber && String(oldObj.bankNumber).trim() !== '');
    const newHasRekening = isVerifiedNow_KC && !!(newObj.bankNumber && String(newObj.bankNumber).trim() !== '');

    if (!wasVerified_KC && isVerifiedNow_KC) {
      currentStats.verifiedGender![gKey] = (currentStats.verifiedGender![gKey] || 0) + 1;
      if (mergedActor.kelurahan) {
        const kel = mergedActor.kelurahan.toUpperCase().trim();
        currentStats.kelurahan[kel] = (currentStats.kelurahan[kel] || 0) + 1;
      }
      if (mergedActor.coordinator) {
        const coor = normalizeCoordinator(mergedActor.coordinator).toUpperCase().trim();
        currentStats.coordinator[coor] = (currentStats.coordinator[coor] || 0) + 1;
      }
    } else if (wasVerified_KC && !isVerifiedNow_KC) {
      currentStats.verifiedGender![gKey] = Math.max(0, (currentStats.verifiedGender![gKey] || 0) - 1);
      if (mergedActor.kelurahan) {
        const kel = mergedActor.kelurahan.toUpperCase().trim();
        currentStats.kelurahan[kel] = Math.max(0, (currentStats.kelurahan[kel] || 0) - 1);
      }
      if (mergedActor.coordinator) {
        const coor = normalizeCoordinator(mergedActor.coordinator).toUpperCase().trim();
        currentStats.coordinator[coor] = Math.max(0, (currentStats.coordinator[coor] || 0) - 1);
      }
    }

    // Handle coordinatorRekening transitions
    if (mergedActor.coordinator) {
      const coor = normalizeCoordinator(mergedActor.coordinator).toUpperCase().trim();
      if (!oldHasRekening && newHasRekening) {
        currentStats.coordinatorRekening[coor] = (currentStats.coordinatorRekening[coor] || 0) + 1;
      } else if (oldHasRekening && !newHasRekening) {
        currentStats.coordinatorRekening[coor] = Math.max(0, (currentStats.coordinatorRekening[coor] || 0) - 1);
      }
    }

    // Handle Detailed Stage transitions (Survey, Verifikasi, Hasil Verifikasi, LPJ, Selesai)
    const oldStage = getDetailedStage(oldObj);
    const newStage = getDetailedStage(newObj);
    if (oldStage !== newStage) {
      if (oldStage && (currentStats.detailedStatus![oldStage] || 0) > 0) {
        currentStats.detailedStatus![oldStage] = Math.max(0, (currentStats.detailedStatus![oldStage] || 0) - 1);
      }
      if (newStage) {
        currentStats.detailedStatus![newStage] = (currentStats.detailedStatus![newStage] || 0) + 1;
      }
    }

    const wasSelesaiLpj = isSelesaiLpjActor(oldObj);
    const isSelesaiLpjNow = isSelesaiLpjActor(newObj);
    if (!wasSelesaiLpj && isSelesaiLpjNow) {
      currentStats.detailedStatus!.selesaiLpj = (currentStats.detailedStatus!.selesaiLpj || 0) + 1;
    } else if (wasSelesaiLpj && !isSelesaiLpjNow) {
      currentStats.detailedStatus!.selesaiLpj = Math.max(0, (currentStats.detailedStatus!.selesaiLpj || 0) - 1);
    }
    
    currentStats.lastUpdated = new Date().toISOString();
    return currentStats;
  });

  syncActorToSearchIndex(database, mergedActor).catch(() => {});
}

export async function updateStatsOnEdit(database: Database, oldData: any, newData: any) {
  const statsRef = ref(database, 'system_stats');
  
  await runTransaction(statsRef, (rawStats: SystemStats | null) => {
    const currentStats = ensureStatsStructure(rawStats);

    const oldCat = getCategory(oldData);
    const newCat = getCategory(newData);

    if (oldCat !== newCat) {
      if (oldCat && currentStats.status[oldCat as keyof typeof currentStats.status] > 0) {
        currentStats.status[oldCat as keyof typeof currentStats.status] = Math.max(0, currentStats.status[oldCat as keyof typeof currentStats.status] - 1);
      }
      if (newCat && currentStats.status[newCat as keyof typeof currentStats.status] !== undefined) {
        currentStats.status[newCat as keyof typeof currentStats.status] = (currentStats.status[newCat as keyof typeof currentStats.status] || 0) + 1;
      }
    }

    // Update gender if changed (ONLY if processed)
    const oldProcessed = isProcessed(oldData);
    const newProcessed = isProcessed(newData);
    const oldGen = normGender(oldData.gender);
    const newGen = normGender(newData.gender);

    if (!oldProcessed && newProcessed) {
      currentStats.totalActors += 1;
      currentStats.gender[newGen] = (currentStats.gender[newGen] || 0) + 1;
    } else if (oldProcessed && !newProcessed) {
      currentStats.totalActors = Math.max(0, currentStats.totalActors - 1);
      currentStats.gender[oldGen] = Math.max(0, (currentStats.gender[oldGen] || 0) - 1);
    } else if (oldProcessed && newProcessed && oldGen !== newGen) {
      currentStats.gender[oldGen] = Math.max(0, (currentStats.gender[oldGen] || 0) - 1);
      currentStats.gender[newGen] = (currentStats.gender[newGen] || 0) + 1;
    }

    // Kelurahan & Coordinator updates only matter if the actor is verified
    const wasVerified = isVerifiedStatus(oldData);
    const isVerified = isVerifiedStatus(newData);
    const oldGKey = normGenderKey(oldData.gender);
    const newGKey = normGenderKey(newData.gender);

    if (!wasVerified && isVerified) {
      currentStats.verifiedGender![newGKey] = (currentStats.verifiedGender![newGKey] || 0) + 1;
      if (newData.kelurahan) {
        const kel = newData.kelurahan.toUpperCase().trim();
        currentStats.kelurahan[kel] = (currentStats.kelurahan[kel] || 0) + 1;
      }
      if (newData.coordinator) {
        const coord = normalizeCoordinator(newData.coordinator).toUpperCase().trim();
        currentStats.coordinator[coord] = (currentStats.coordinator[coord] || 0) + 1;
      }
    } else if (wasVerified && !isVerified) {
      currentStats.verifiedGender![oldGKey] = Math.max(0, (currentStats.verifiedGender![oldGKey] || 0) - 1);
      if (oldData.kelurahan) {
        const kel = oldData.kelurahan.toUpperCase().trim();
        currentStats.kelurahan[kel] = Math.max(0, (currentStats.kelurahan[kel] || 0) - 1);
      }
      if (oldData.coordinator) {
        const coord = normalizeCoordinator(oldData.coordinator).toUpperCase().trim();
        currentStats.coordinator[coord] = Math.max(0, (currentStats.coordinator[coord] || 0) - 1);
      }
    } else if (wasVerified && isVerified) {
      if (oldGKey !== newGKey) {
        currentStats.verifiedGender![oldGKey] = Math.max(0, (currentStats.verifiedGender![oldGKey] || 0) - 1);
        currentStats.verifiedGender![newGKey] = (currentStats.verifiedGender![newGKey] || 0) + 1;
      }

      // Update kelurahan if changed
      const oldKel = (oldData.kelurahan || "").toUpperCase().trim();
      const newKel = (newData.kelurahan || "").toUpperCase().trim();
      if (oldKel !== newKel) {
        if (oldKel) currentStats.kelurahan[oldKel] = Math.max(0, (currentStats.kelurahan[oldKel] || 0) - 1);
        if (newKel) currentStats.kelurahan[newKel] = (currentStats.kelurahan[newKel] || 0) + 1;
      }

      // Update coordinator if changed
      const oldCoor = normalizeCoordinator(oldData.coordinator || "").toUpperCase().trim();
      const newCoor = normalizeCoordinator(newData.coordinator || "").toUpperCase().trim();
      if (oldCoor !== newCoor) {
        if (oldCoor) currentStats.coordinator[oldCoor] = Math.max(0, (currentStats.coordinator[oldCoor] || 0) - 1);
        if (newCoor) currentStats.coordinator[newCoor] = (currentStats.coordinator[newCoor] || 0) + 1;
      }
    }

    // Update coordinatorRekening: track changes in bankNumber or coordinator for verified actors
    const oldHasRekening = wasVerified && !!(oldData.bankNumber && String(oldData.bankNumber).trim() !== '');
    const newHasRekening = isVerified && !!(newData.bankNumber && String(newData.bankNumber).trim() !== '');
    const oldCoordRek = wasVerified ? normalizeCoordinator(oldData.coordinator || '').toUpperCase().trim() : '';
    const newCoordRek = isVerified ? normalizeCoordinator(newData.coordinator || '').toUpperCase().trim() : '';

    if (oldHasRekening && oldCoordRek) {
      currentStats.coordinatorRekening[oldCoordRek] = Math.max(0, (currentStats.coordinatorRekening[oldCoordRek] || 0) - 1);
    }
    if (newHasRekening && newCoordRek) {
      currentStats.coordinatorRekening[newCoordRek] = (currentStats.coordinatorRekening[newCoordRek] || 0) + 1;
    }

    // Update detailed stage if changed
    const oldStage = getDetailedStage(oldData);
    const newStage = getDetailedStage(newData);
    if (oldStage !== newStage) {
      if (oldStage && (currentStats.detailedStatus![oldStage] || 0) > 0) {
        currentStats.detailedStatus![oldStage] = Math.max(0, (currentStats.detailedStatus![oldStage] || 0) - 1);
      }
      if (newStage) {
        currentStats.detailedStatus![newStage] = (currentStats.detailedStatus![newStage] || 0) + 1;
      }
    }

    const wasSelesaiLpjEdit = isSelesaiLpjActor(oldData);
    const isSelesaiLpjEdit = isSelesaiLpjActor(newData);
    if (!wasSelesaiLpjEdit && isSelesaiLpjEdit) {
      currentStats.detailedStatus!.selesaiLpj = (currentStats.detailedStatus!.selesaiLpj || 0) + 1;
    } else if (wasSelesaiLpjEdit && !isSelesaiLpjEdit) {
      currentStats.detailedStatus!.selesaiLpj = Math.max(0, (currentStats.detailedStatus!.selesaiLpj || 0) - 1);
    }

    currentStats.lastUpdated = new Date().toISOString();
    return currentStats;
  });

  syncActorToSearchIndex(database, { ...oldData, ...newData }).catch(() => {});
}

export async function updateStatsOnDelete(database: Database, actorData: any) {
  const statsRef = ref(database, 'system_stats');
  
  await runTransaction(statsRef, (rawStats: SystemStats | null) => {
    const currentStats = ensureStatsStructure(rawStats);

    // Update total and gender counts (ONLY if processed)
    if (isProcessed(actorData)) {
      currentStats.totalActors = Math.max(0, currentStats.totalActors - 1);
      const g = normGender(actorData.gender);
      currentStats.gender[g] = Math.max(0, (currentStats.gender[g] || 0) - 1);
    }
    
    // Update status stats
    const cat = getCategory(actorData);
    if (cat && currentStats.status[cat as keyof typeof currentStats.status] > 0) {
      currentStats.status[cat as keyof typeof currentStats.status] = Math.max(0, currentStats.status[cat as keyof typeof currentStats.status] - 1);
    }
    
    // Update kelurahan, coordinator & stage stats (only if verified)
    if (isVerifiedStatus(actorData)) {
      const gKey = normGenderKey(actorData.gender);
      currentStats.verifiedGender![gKey] = Math.max(0, (currentStats.verifiedGender![gKey] || 0) - 1);

      if (actorData.kelurahan) {
        const kel = actorData.kelurahan.toUpperCase().trim();
        if (currentStats.kelurahan[kel]) {
          currentStats.kelurahan[kel] = Math.max(0, currentStats.kelurahan[kel] - 1);
        }
      }
      if (actorData.coordinator) {
        const coord = normalizeCoordinator(actorData.coordinator).toUpperCase().trim();
        if (currentStats.coordinator[coord]) {
          currentStats.coordinator[coord] = Math.max(0, currentStats.coordinator[coord] - 1);
        }
        // Decrement coordinatorRekening if actor had bank account
        if (actorData.bankNumber && String(actorData.bankNumber).trim() !== '') {
          currentStats.coordinatorRekening[coord] = Math.max(0, (currentStats.coordinatorRekening[coord] || 0) - 1);
        }
      }

      const stage = getDetailedStage(actorData);
      if (stage && (currentStats.detailedStatus![stage] || 0) > 0) {
        currentStats.detailedStatus![stage] = Math.max(0, (currentStats.detailedStatus![stage] || 0) - 1);
      }
      if (isSelesaiLpjActor(actorData)) {
        currentStats.detailedStatus!.selesaiLpj = Math.max(0, (currentStats.detailedStatus!.selesaiLpj || 0) - 1);
      }
    }

    currentStats.lastUpdated = new Date().toISOString();
    return currentStats;
  });

  syncActorToSearchIndex(database, { ...actorData, status: 'deleted' }).catch(() => {});
}

export async function recalculateAndSaveSystemStats(database: Database) {
  const { get, ref, set } = await import("firebase/database");
  const snap = await get(ref(database, 'businessActors'));
  if (!snap.exists()) return null;

  const stats: SystemStats = {
    totalActors: 0,
    gender: { laki: 0, perempuan: 0, unknown: 0 },
    verifiedGender: { 'Laki-laki': 0, 'Perempuan': 0 },
    status: { pending: 0, verified: 0, rejected: 0, finish: 0 },
    detailedStatus: { survey: 0, verifikasi: 0, hasilVerifikasi: 0, lpj: 0, selesai: 0, selesaiLpj: 0 },
    kelurahan: {} as Record<string, number>,
    coordinator: {} as Record<string, number>,
    coordinatorRekening: {} as Record<string, number>,
    lastUpdated: new Date().toISOString(),
    lastDetailedSyncAt: new Date().toISOString()
  };

  const searchIndexMap: Record<string, any> = {};

  snap.forEach((child) => {
    const actor = child.val();
    if (!actor || (!actor.fullName && !actor.nik) || actor.isGhost || (actor.status || '').toLowerCase().includes('ghost')) return;
    const s = (actor.status || 'pending').toLowerCase();
    const isActorCancelDinas = isCancelDinas(actor);
    const isRejected = s === 'rejected' || isActorCancelDinas;
    const isVerified = isVerifiedStatus(actor);

    if (isVerified || isRejected) {
      stats.totalActors++;
      const g = normGender(actor.gender);
      stats.gender[g] = (stats.gender[g] || 0) + 1;
    }

    if (isVerified) {
      stats.status.verified++;
      const gKey = normGenderKey(actor.gender);
      stats.verifiedGender![gKey] = (stats.verifiedGender![gKey] || 0) + 1;

      const stage = getDetailedStage(actor);
      if (stage) {
        stats.detailedStatus![stage] = (stats.detailedStatus![stage] || 0) + 1;
      }
      if (isSelesaiLpjActor(actor)) {
        stats.detailedStatus!.selesaiLpj = (stats.detailedStatus!.selesaiLpj || 0) + 1;
      }

      if (actor.coordinator) {
        const coord = normalizeCoordinator(actor.coordinator).toUpperCase().trim();
        stats.coordinator[coord] = (stats.coordinator[coord] || 0) + 1;
        // Count actors with bank account already input
        if (actor.bankNumber && String(actor.bankNumber).trim() !== '') {
          stats.coordinatorRekening[coord] = (stats.coordinatorRekening[coord] || 0) + 1;
        }
      }
      if (actor.kelurahan) {
        const k = actor.kelurahan.toUpperCase().trim();
        stats.kelurahan[k] = (stats.kelurahan[k] || 0) + 1;
      }

      // Add to search index map with clean, up-to-date coordinator
      searchIndexMap[child.key] = {
        id: child.key,
        fullName: actor.fullName || '',
        businessName: actor.businessName || '',
        address: actor.address || '',
        businessLocation: actor.businessLocation || '',
        coordinator: actor.coordinator || '',
        nik: actor.nik || '',
        noKK: actor.noKK || '',
        phone: actor.phone || '',
        status: actor.status || '',
        businessCategory: actor.businessCategory || '',
        petugasSurvey: actor.petugasSurvey || (actor.surveyData?.pejabatData?.petugas?.nama) || '',
        verifikatorDinas: actor.verifikatorDinas || '',
        hasilVerifikasiDinas: actor.hasilVerifikasiDinas || '',
        alasanCancelDinas: actor.alasanCancelDinas || '',
        registrationCode: actor.registrationCode || '',
        gender: actor.gender || '',
        pobDob: actor.pobDob || '',
        pob: (actor.pob || actor.tempatLahir || (resolvePob(actor) !== '-' ? resolvePob(actor) : '') || '').toUpperCase(),
        dob: actor.dob || actor.tanggalLahir || (parsePobDob(actor.pobDob || '').dob) || '',
        rtRw: actor.rtRw || actor.rt_rw || (actor.rt && actor.rw ? `${actor.rt}/${actor.rw}` : actor.rt || '') || (resolveRtRw(actor) !== '-' ? resolveRtRw(actor) : ''),
        kelurahan: (actor.kelurahan || actor.kel || actor.desa || (resolveKelurahan(actor) !== '-' ? resolveKelurahan(actor) : '') || '').toUpperCase(),
        kecamatan: (actor.kecamatan || actor.kec || (resolveKecamatan(actor) !== '-' ? resolveKecamatan(actor) : '') || '').toUpperCase(),
        bankNumber: actor.bankNumber || '',
        bankOwner: actor.bankOwner || '',
        bankName: actor.bankName || '',
        berkasDinasVerified: Boolean(actor.berkasDinasVerified),
        berkasDinasVerifiedAt: actor.berkasDinasVerifiedAt || '',
        berkasDinasVerifiedBy: actor.berkasDinasVerifiedBy || '',
        verifiedDinasAt: actor.verifiedDinasAt || '',
        verifiedDinasBy: actor.verifiedDinasBy || '',
        keteranganDinas: actor.keteranganDinas || '',
        googleDriveLink: typeof actor.googleDriveLink === 'string' && !actor.googleDriveLink.startsWith('data:') ? actor.googleDriveLink : '',
        readyForLPJ: Boolean(actor.readyForLPJ),
        lpjNominal: actor.lpjNominal || '',
        lpjEntryDate: actor.lpjEntryDate || '',
        createdAt: actor.createdAt || '',
        createdBy: actor.createdBy || '',
        bpjsStatus: actor.bpjsStatus || '',
        bpjsKeterangan: actor.bpjsKeterangan || '',
        bpjsCheckNote: actor.bpjsCheckNote || '',
        bpjsCheckStatus: actor.bpjsCheckStatus || '',
        bpjsKpj: actor.bpjsKpj || '',
        bpjsCheckedAt: actor.bpjsCheckedAt || '',
        surveyData: extractCleanSurveyData(actor.surveyData) || (actor.surveyData ? { hasSurvey: true, tanggalSurvey: actor.surveyData.tanggalSurvey || '' } : undefined),
        pejabatData: actor.pejabatData || actor.surveyData?.pejabatData || null,
        dikembalikanKeVerifikatorReason: actor.dikembalikanKeVerifikatorReason || '',
        dikembalikanKeVerifikatorBy: actor.dikembalikanKeVerifikatorBy || '',
        dikembalikanKeVerifikatorAt: actor.dikembalikanKeVerifikatorAt || '',
        dikembalikanKePetugasReason: actor.dikembalikanKePetugasReason || '',
        dikembalikanKePetugasBy: actor.dikembalikanKePetugasBy || '',
        dikembalikanKePetugasAt: actor.dikembalikanKePetugasAt || '',
        attendanceStatus: actor.attendanceStatus || '',
        attendanceUpdatedAt: actor.attendanceUpdatedAt || '',
        attendanceUpdatedBy: actor.attendanceUpdatedBy || '',
        attendanceDate: actor.attendanceDate || '',
        isReplaced: Boolean(actor.isReplaced),
        statusPenggantian: actor.statusPenggantian || '',
        replacementData: actor.replacementData || null,
      };
    } else if (isRejected) {
      stats.status.rejected++;
    } else {
      stats.status.pending++;
    }
  });

  await set(ref(database, 'system_stats'), JSON.parse(JSON.stringify(stats)));
  if (Object.keys(searchIndexMap).length > 0) {
    await set(ref(database, 'settings/actors_search'), JSON.parse(JSON.stringify(searchIndexMap)));
  }
  return stats;
}

/**
 * Rekonsiliasi ringan & cepat (<200ms) untuk detailedStatus (survey, verifikasi,
 * hasilVerifikasi, lpj, selesai, selesaiLpj) langsung dari settings/actors_search
 * tanpa harus mengunduh seluruh node businessActors beserta foto base64.
 */
export async function reconcileDetailedStatsFromSearchIndex(database: Database) {
  const { get, ref, update } = await import("firebase/database");
  const snap = await get(ref(database, 'settings/actors_search'));
  if (!snap.exists() || !snap.val()) {
    return recalculateAndSaveSystemStats(database);
  }

  const rawMap = snap.val() as Record<string, any>;
  const entries = Object.values(rawMap).filter((a) => a && typeof a === 'object');
  if (entries.length === 0) {
    return recalculateAndSaveSystemStats(database);
  }

  const detailedStatus = {
    survey: 0,
    verifikasi: 0,
    hasilVerifikasi: 0,
    lpj: 0,
    selesai: 0,
    selesaiLpj: 0,
  };

  for (const actor of entries) {
    if ((!actor.fullName && !actor.nik) || actor.isGhost || (actor.status || '').toLowerCase().includes('ghost')) continue;
    if (!isVerifiedStatus(actor) || isCancelDinas(actor)) continue;

    const stage = getDetailedStage(actor);
    if (stage) {
      detailedStatus[stage] = (detailedStatus[stage] || 0) + 1;
    }
    if (isSelesaiLpjActor(actor)) {
      detailedStatus.selesaiLpj += 1;
    }
  }

  const nowIso = new Date().toISOString();
  await update(ref(database, 'system_stats'), {
    detailedStatus,
    lastDetailedSyncAt: nowIso,
  });

  return { detailedStatus, lastDetailedSyncAt: nowIso };
}

export function invalidateAllActorCaches() {
  if (typeof window === 'undefined') return;
  try {
    const keys = [
      'simpu_actors_search_cache_v6',
      'simpu_data_rekening_cache',
      'simpu_rekening_bank_cache',
      'simpu_cetak_berkas_cache',
      'simpu_finish_cache',
      'simpu_gbas_actors_cache',
      'simpu_daftar_hadir_cache',
      'simpu_surveyor_actors_cache',
    ];
    keys.forEach((k) => {
      try {
        localStorage.removeItem(k);
      } catch {}
    });

    if (window.indexedDB) {
      const req = window.indexedDB.open('simpu_large_cache', 1);
      req.onsuccess = () => {
        try {
          const db = req.result;
          if (db.objectStoreNames.contains('store')) {
            const tx = db.transaction('store', 'readwrite');
            tx.objectStore('store').delete('simpu_report_dataset_v2');
            tx.objectStore('store').delete('simpu_rekapan_gabungan_v3');
          }
        } catch {}
      };
    }

    window.dispatchEvent(new Event('simpu_cache_invalidated'));
  } catch {}
}

export const BPJS_ACTOR_FIELDS = [
  'bpjsSubmissionStatus',
  'bpjsCheckStatus',
  'bpjsStatus',
  'bpjsStatusCode',
  'bpjsKeterangan',
  'bpjsCheckNote',
  'bpjsCheckedAt',
  'bpjsSourceFile',
  'bpjsKpj',
  'bpjs',
  'bpjsData',
  'bpjsHistory',
] as const;

export async function purgeAllBpjsDataFromActors(database: Database): Promise<number> {
  const { ref, get, update, remove } = await import('firebase/database');
  const { firebaseConfig } = await import('@/firebase/config');

  // 1. Hapus node pembanding BPJS (utama & legacy)
  await Promise.all([
    remove(ref(database, 'settings/bpjs_comparison_data')).catch(() => {}),
    remove(ref(database, 'bpjs_comparison_data')).catch(() => {}),
  ]);

  // 2. Ambil seluruh ID pelaku usaha dari seluruh index & master
  let masterIds: string[] = [];
  try {
    const { getAuth } = await import('firebase/auth');
    const auth = getAuth();
    const token = await auth?.currentUser?.getIdToken().catch(() => null);
    const shallowUrl = token
      ? `${firebaseConfig.databaseURL}/businessActors.json?shallow=true&auth=${token}`
      : `${firebaseConfig.databaseURL}/businessActors.json?shallow=true`;
    const shallowRes = await fetch(shallowUrl)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
    if (shallowRes && typeof shallowRes === 'object') {
      masterIds = Object.keys(shallowRes);
    }
  } catch {}

  const [searchSnap, reportSnap] = await Promise.all([
    get(ref(database, 'settings/actors_search')).catch(() => null),
    get(ref(database, 'settings/report_index/actors')).catch(() => null),
  ]);

  const searchIds = searchSnap && searchSnap.exists() ? Object.keys(searchSnap.val() || {}) : [];
  const reportIds = reportSnap && reportSnap.exists() ? Object.keys(reportSnap.val() || {}) : [];

  const allIds = Array.from(new Set([...masterIds, ...searchIds, ...reportIds]));
  if (allIds.length === 0) {
    invalidateAllActorCaches();
    return 0;
  }

  // 3. Bersihkan seluruh field BPJS dari businessActors, settings/actors_search, dan settings/report_index/actors
  const BATCH_SIZE = 100;
  for (let i = 0; i < allIds.length; i += BATCH_SIZE) {
    const chunk = allIds.slice(i, i + BATCH_SIZE);
    const updates: Record<string, null> = {};
    chunk.forEach((id) => {
      BPJS_ACTOR_FIELDS.forEach((field) => {
        updates[`businessActors/${id}/${field}`] = null;
        updates[`settings/actors_search/${id}/${field}`] = null;
        updates[`settings/report_index/actors/${id}/${field}`] = null;
      });
    });
    if (Object.keys(updates).length > 0) {
      await update(ref(database), updates);
    }
  }

  invalidateAllActorCaches();
  return allIds.length;
}

export async function syncActorToSearchIndex(database: Database, actorData: any) {
  try {
    if (!actorData || !actorData.id) return;
    const { ref, set, update, get } = await import("firebase/database");
    const s = (actorData.status || '').toLowerCase();
    const isActorCancelDinas = isCancelDinas(actorData);
    const searchActorRef = ref(database, `settings/actors_search/${actorData.id}`);

    if (!['verified_actor', 'verified_dinas', 'bank_pending', 'lpj_pending', 'finish', 'dihapus_dinas'].includes(s) || isActorCancelDinas) {
      // Remove from search index if not eligible
      await set(searchActorRef, null);
      return;
    }

    const finalPob = (actorData.pob || actorData.tempatLahir || (resolvePob(actorData) !== '-' ? resolvePob(actorData) : '') || '').toUpperCase();
    const finalDob = resolveActorDob(actorData);
    const finalPobDob = resolveActorPobDob({ ...actorData, pob: finalPob, dob: finalDob });

    const cleanItem = {
      id: actorData.id,
      fullName: actorData.fullName || '',
      businessName: actorData.businessName || '',
      address: actorData.address || '',
      businessLocation: actorData.businessLocation || '',
      coordinator: actorData.coordinator || '',
      nik: actorData.nik || '',
      noKK: actorData.noKK || '',
      phone: actorData.phone || '',
      status: actorData.status || '',
      businessCategory: actorData.businessCategory || '',
      petugasSurvey: actorData.petugasSurvey || (actorData.surveyData?.pejabatData?.petugas?.nama) || '',
      verifikatorDinas: actorData.verifikatorDinas || '',
      hasilVerifikasiDinas: actorData.hasilVerifikasiDinas || '',
      alasanCancelDinas: actorData.alasanCancelDinas || '',
      registrationCode: actorData.registrationCode || '',
      gender: actorData.gender || '',
      pobDob: finalPobDob,
      pob: finalPob,
      dob: finalDob,
      rtRw: actorData.rtRw || actorData.rt_rw || (actorData.rt && actorData.rw ? `${actorData.rt}/${actorData.rw}` : actorData.rt || '') || (resolveRtRw(actorData) !== '-' ? resolveRtRw(actorData) : ''),
      kelurahan: (actorData.kelurahan || actorData.kel || actorData.desa || (resolveKelurahan(actorData) !== '-' ? resolveKelurahan(actorData) : '') || '').toUpperCase(),
      kecamatan: (actorData.kecamatan || actorData.kec || (resolveKecamatan(actorData) !== '-' ? resolveKecamatan(actorData) : '') || '').toUpperCase(),
      bankNumber: actorData.bankNumber || '',
      bankOwner: actorData.bankOwner || '',
      bankName: actorData.bankName || '',
      berkasDinasVerified: Boolean(actorData.berkasDinasVerified),
      berkasDinasVerifiedAt: actorData.berkasDinasVerifiedAt || '',
      berkasDinasVerifiedBy: actorData.berkasDinasVerifiedBy || '',
      verifiedDinasAt: actorData.verifiedDinasAt || '',
      verifiedDinasBy: actorData.verifiedDinasBy || '',
      keteranganDinas: actorData.keteranganDinas || '',
      googleDriveLink: typeof actorData.googleDriveLink === 'string' && !actorData.googleDriveLink.startsWith('data:') ? actorData.googleDriveLink : '',
      readyForLPJ: Boolean(actorData.readyForLPJ),
      lpjNominal: actorData.lpjNominal || '',
      lpjEntryDate: actorData.lpjEntryDate || '',
      createdAt: actorData.createdAt || '',
      createdBy: actorData.createdBy || '',
      bpjsStatus: actorData.bpjsStatus || '',
      bpjsKeterangan: actorData.bpjsKeterangan || '',
      bpjsCheckNote: actorData.bpjsCheckNote || '',
      bpjsCheckStatus: actorData.bpjsCheckStatus || '',
      bpjsKpj: actorData.bpjsKpj || '',
      bpjsCheckedAt: actorData.bpjsCheckedAt || '',
      surveyData: extractCleanSurveyData(actorData.surveyData) || (actorData.surveyData ? { hasSurvey: true, tanggalSurvey: actorData.surveyData.tanggalSurvey || '' } : undefined),
      pejabatData: actorData.pejabatData || actorData.surveyData?.pejabatData || null,
      dikembalikanKeVerifikatorReason: actorData.dikembalikanKeVerifikatorReason || '',
      dikembalikanKeVerifikatorBy: actorData.dikembalikanKeVerifikatorBy || '',
      dikembalikanKeVerifikatorAt: actorData.dikembalikanKeVerifikatorAt || '',
      dikembalikanKePetugasReason: actorData.dikembalikanKePetugasReason || '',
      dikembalikanKePetugasBy: actorData.dikembalikanKePetugasBy || '',
      dikembalikanKePetugasAt: actorData.dikembalikanKePetugasAt || '',
      attendanceStatus: actorData.attendanceStatus || '',
      attendanceUpdatedAt: actorData.attendanceUpdatedAt || '',
      attendanceUpdatedBy: actorData.attendanceUpdatedBy || '',
      attendanceDate: actorData.attendanceDate || '',
      isReplaced: Boolean(actorData.isReplaced),
      statusPenggantian: actorData.statusPenggantian || '',
      replacementData: actorData.replacementData || null,
    };

    const serialized = JSON.parse(JSON.stringify(cleanItem));
    await set(searchActorRef, serialized);
    update(ref(database, `settings/report_index/actors/${actorData.id}`), serialized).catch(() => {});

    // Sync fullName, nik, businessName ke daftar_hadir jika pelaku usaha sudah tercatat di daftar hadir
    get(ref(database, `daftar_hadir/${actorData.id}`))
      .then((snap) => {
        if (snap.exists()) {
          update(ref(database, `daftar_hadir/${actorData.id}`), {
            fullName: serialized.fullName,
            nik: serialized.nik,
            businessName: serialized.businessName || '',
          }).catch(() => {});
        }
      })
      .catch(() => {});

    invalidateAllActorCaches();
  } catch (err) {
    console.error('Error syncing actor to search index:', err);
  }
}

/**
 * Sinkronisasi otomatis tanggal lahir agar selalu mengikuti NIK untuk semua pelaku usaha di database.
 * Jika NIK diubah atau ada tanggal lahir yang tidak sinkron dengan NIK, fungsi ini memperbaikinya secara menyeluruh.
 */
export async function healAllActorsNikDob(database: Database): Promise<{ checked: number; healed: number }> {
  try {
    const { ref, get, update } = await import("firebase/database");
    const [searchSnap, reportSnap] = await Promise.all([
      get(ref(database, 'settings/actors_search')).catch(() => null),
      get(ref(database, 'settings/report_index/actors')).catch(() => null),
    ]);

    const searchMap = searchSnap && searchSnap.exists() ? (searchSnap.val() || {}) : {};
    const reportMap = reportSnap && reportSnap.exists() ? (reportSnap.val() || {}) : {};

    const allKeys = Array.from(new Set([...Object.keys(searchMap), ...Object.keys(reportMap)]));
    if (allKeys.length === 0) return { checked: 0, healed: 0 };

    const updates: Record<string, any> = {};
    let healedCount = 0;

    for (const id of allKeys) {
      const a = searchMap[id] || reportMap[id];
      if (!a || !a.nik) continue;

      const expectedDob = extractDobFromNik(a.nik);
      if (!expectedDob) continue;

      const currentDob = (a.dob || '').trim();
      const pob = resolvePob(a);
      const cleanPob = pob !== '-' ? pob : (a.pob || '').toUpperCase().trim();
      const expectedPobDob = cleanPob ? `${cleanPob}, ${expectedDob}` : expectedDob;
      const currentPobDob = (a.pobDob || '').trim();

      if (currentDob !== expectedDob || currentPobDob !== expectedPobDob) {
        healedCount++;
        updates[`businessActors/${id}/dob`] = expectedDob;
        updates[`businessActors/${id}/pobDob`] = expectedPobDob;
        if (cleanPob) {
          updates[`businessActors/${id}/pob`] = cleanPob;
        }

        if (searchMap[id]) {
          updates[`settings/actors_search/${id}/dob`] = expectedDob;
          updates[`settings/actors_search/${id}/pobDob`] = expectedPobDob;
          if (cleanPob) {
            updates[`settings/actors_search/${id}/pob`] = cleanPob;
          }
        }

        if (reportMap[id]) {
          updates[`settings/report_index/actors/${id}/dob`] = expectedDob;
          updates[`settings/report_index/actors/${id}/pobDob`] = expectedPobDob;
          if (cleanPob) {
            updates[`settings/report_index/actors/${id}/pob`] = cleanPob;
          }
        }

        if (a.surveyData) {
          updates[`businessActors/${id}/surveyData/tanggalLahir`] = expectedDob;
          if (cleanPob) {
            updates[`businessActors/${id}/surveyData/tempatLahir`] = cleanPob;
          }
        }
      }
    }

    if (Object.keys(updates).length > 0) {
      const entries = Object.entries(updates);
      const BATCH = 150;
      for (let i = 0; i < entries.length; i += BATCH) {
        const chunk = Object.fromEntries(entries.slice(i, i + BATCH));
        await update(ref(database), chunk);
      }
      invalidateAllActorCaches();
    }

    return { checked: allKeys.length, healed: healedCount };
  } catch (err) {
    console.error('Error healing actors NIK DOB:', err);
    return { checked: 0, healed: 0 };
  }
}

